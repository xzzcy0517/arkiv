import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { findLogFields } from '../test-utils/logs';
import { resetTestStorage } from '../test-utils/storage';
import { UploadInitResult } from './uploads.service';

const BUCKET = 'arkiv-sts-init-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tStsInitPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'sts-init-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.uploadStsInitTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'upload-sts-init-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'upload-sts-init-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.sts-init.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const EXPECTED_EXPIRATION = new Date(
  FIXED_NOW.getTime() + STS_DURATION_SECONDS * 1000,
).toISOString();
const HOUR_MS = 60 * 60 * 1000;
const CHUNK_SIZE = 5 * 1024 * 1024;
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc',
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: UPLOAD_PREFIX,
  OSS_STS_DURATION_SECONDS: String(STS_DURATION_SECONDS),
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function createAppConfig(): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...OSS_ENV,
  };
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

async function createApp(options: {
  ossFake: OssFakeClient;
  stsFake: StsFakeClient;
  appConfig: AppConfigService;
}): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OSS_CLIENT)
    .useValue(options.ossFake)
    .overrideProvider(STS_CLIENT)
    .useValue(options.stsFake)
    .overrideProvider(AppConfigService)
    .useValue(options.appConfig)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return app;
}

interface ParsedPolicy {
  Version?: unknown;
  Statement?: Array<{
    Effect?: unknown;
    Action?: unknown;
    Resource?: unknown;
  }>;
}

function parsePolicy(policy: string): ParsedPolicy {
  return JSON.parse(policy) as ParsedPolicy;
}

function expectSinglePutObjectPolicy(policy: string, objectKey: string): void {
  const parsed = parsePolicy(policy);
  expect(parsed).toEqual({
    Version: '1',
    Statement: [
      {
        Effect: 'Allow',
        Action: ['oss:PutObject'],
        Resource: [`acs:oss:*:*:${BUCKET}/${objectKey}`],
      },
    ],
  });
  expect(parsed.Statement).toHaveLength(1);
  expect(parsed.Statement?.[0]?.Action).toEqual(['oss:PutObject']);
  expect(parsed.Statement?.[0]?.Resource).toEqual([`acs:oss:*:*:${BUCKET}/${objectKey}`]);
  expect(objectKey).not.toContain('*');
  expect(policy).not.toContain('oss:GetObject');
  expect(policy).not.toContain('oss:DeleteObject');
}

describe('OSS 上传 STS 凭证签发与 init 响应字段', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let readyApp: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined);
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    readyApp = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = readyApp.get(PrismaService);
    storage = readyApp.get(StorageService);
  });

  afterAll(async () => {
    await readyApp.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    ossFake.reset();
    stsFake.reset();
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  function serializedLogs(): string {
    return [debugSpy, infoSpy, warnSpy, errorSpy]
      .flatMap((spy) => spy.mock.calls as unknown[][])
      .map((call) => JSON.stringify(call))
      .join('\n');
  }

  function expectNoCredentialLeaks(text: string): void {
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_ID,
      TEMP_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
    ]) {
      expect(text).not.toContain(marker);
    }
    expect(text).not.toContain('LTAI');
    expect(text).not.toContain('STS.');
    expect(text).not.toContain('secret-marker');
  }

  async function setupUser(username: string) {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(readyApp, username, 'TestPass1');
    return { user, cookie };
  }

  async function setStorageMode(mode: 'LOCAL' | 'OSS'): Promise<void> {
    await prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: { key: STORAGE_MODE_SETTING_KEY, value: mode },
      update: { value: mode },
    });
  }

  function metadata(
    fileName: string,
    totalSize: number,
    options: { fileCrc64?: string; fileHash?: string; salt?: string } = {},
  ) {
    const fileHash =
      options.fileHash ?? sha256(`${fileName}:${totalSize}:${options.salt ?? 'sts'}`);
    const fingerprint = sha256(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      ...(options.fileCrc64 !== undefined ? { fileCrc64: options.fileCrc64 } : {}),
    };
  }

  function expectedObjectKeyPattern(sessionId: string, extension = '.pdf'): RegExp {
    return new RegExp(
      `^${UPLOAD_PREFIX}files/${sessionId}/${UUID_PATTERN}${extension.replace('.', '\\.')}$`,
    );
  }

  function expectTempCredentials(credentials: unknown): void {
    expect(credentials).toEqual({
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
      expiration: EXPECTED_EXPIRATION,
    });
    expect(Object.keys(credentials as Record<string, unknown>).sort()).toEqual([
      'accessKeyId',
      'accessKeySecret',
      'expiration',
      'securityToken',
    ]);
    expect((credentials as { accessKeyId: string }).accessKeyId.startsWith('STS.')).toBe(true);
    expect((credentials as { accessKeyId: string }).accessKeyId).not.toBe(PERMANENT_ACCESS_KEY_ID);
    expect((credentials as { accessKeySecret: string }).accessKeySecret).not.toBe(
      PERMANENT_ACCESS_KEY_SECRET,
    );
  }

  it('新建多分片 OSS 会话：返回完整直传字段与短期凭证、Session Policy 仅限当前 objectKey、no-store', async () => {
    const { user, cookie } = await setupUser('sts_init_multi');
    await setStorageMode('OSS');
    const totalSize = CHUNK_SIZE * 2 + 3;
    const body = metadata('年度 报告.PDF', totalSize, { fileCrc64: '123456789' });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadInitResult;
    expect(Object.keys(response).sort()).toEqual([
      'chunkSize',
      'expiresAt',
      'missingChunks',
      'oss',
      'sessionId',
      'status',
      'storageType',
      'totalChunks',
      'uploadedChunks',
    ]);
    expect(response).toMatchObject({
      storageType: 'OSS',
      chunkSize: CHUNK_SIZE,
      totalChunks: 3,
      uploadedChunks: [],
      missingChunks: [0, 1, 2],
      status: 'created',
    });
    expect(response.sessionId).toMatch(new RegExp(`^${UUID_PATTERN}$`));

    const oss = response.oss;
    expect(oss).toBeDefined();
    expect(Object.keys(oss as unknown as Record<string, unknown>).sort()).toEqual([
      'bucket',
      'chunkSize',
      'credentials',
      'customDomain',
      'objectKey',
      'totalChunks',
      'uploadId',
    ]);
    expect(oss?.bucket).toBe(BUCKET);
    expect(oss?.customDomain).toBe(CUSTOM_DOMAIN);
    expect(oss?.customDomain.startsWith('https://')).toBe(true);
    expect(oss?.customDomain.endsWith('/')).toBe(false);
    expect(oss?.chunkSize).toBe(CHUNK_SIZE);
    expect(oss?.totalChunks).toBe(3);
    expect(oss?.objectKey).toMatch(expectedObjectKeyPattern(response.sessionId));
    expect(oss?.objectKey).not.toContain('年度');
    expect(oss?.uploadId).toMatch(/^fake-upload-/);
    expectTempCredentials(oss?.credentials);

    // 响应仅包含临时凭证，绝不包含永久 AccessKey/Secret
    const responseJson = JSON.stringify(res.body);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(responseJson).toContain(TEMP_ACCESS_KEY_ID);
    expect(responseJson).not.toContain('accessKeySecret":"sts-init-permanent');

    // STS 调用入参：角色、按 sessionId 唯一会话名、配置有效期、精确到 objectKey 的 PutObject 策略
    expect(stsFake.calls).toHaveLength(1);
    const stsCall = stsFake.calls[0];
    expect(stsCall?.roleArn).toBe(ROLE_ARN);
    expect(stsCall?.input.roleArn).toBeUndefined();
    expect(stsCall?.input.roleSessionName).toBe(`arkiv-${response.sessionId}`);
    expect(stsCall?.durationSeconds).toBe(STS_DURATION_SECONDS);
    expect(stsCall?.input.durationSeconds).toBe(STS_DURATION_SECONDS);
    expectSinglePutObjectPolicy(stsCall?.input.policy ?? '', oss?.objectKey ?? '');
    expect(stsCall?.input.policy).not.toContain(BUCKET + '/*');

    // OSS 准备仍由服务端 Initiate，使用同一对象键
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['initiateMultipartUpload']);
    expect(ossFake.calls[0]?.input).toMatchObject({
      objectKey: oss?.objectKey,
      contentType: 'application/pdf',
    });

    // 数据库仅保存 uploadId/objectKey/bucket 等元数据，不保存任何凭证
    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: response.sessionId },
    });
    expect(session.userId).toBe(user.id);
    expect(session.storageType).toBe('OSS');
    expect(session.status).toBe('ACTIVE');
    expect(session.ossUploadId).toBe(oss?.uploadId);
    expect(session.ossObjectKey).toBe(oss?.objectKey);
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.fileCrc64).toBe('123456789');
    expect(session.expiresAt.toISOString()).toBe(response.expiresAt);
    const serializedSession = JSON.stringify(session, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(serializedSession).not.toContain('accessKeyId');
    expect(serializedSession).not.toContain('accessKeySecret');
    expect(serializedSession).not.toContain('securityToken');
    expect(serializedSession).not.toContain('credentials');
    expect(serializedSession).not.toContain(TEMP_ACCESS_KEY_ID);
    expect(serializedSession).not.toContain(TEMP_ACCESS_KEY_SECRET);
    expect(serializedSession).not.toContain(TEMP_SECURITY_TOKEN);
    expect(serializedSession).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(serializedSession).not.toContain(PERMANENT_ACCESS_KEY_SECRET);

    // 日志只记录安全元数据（含非密钥 Bucket 快照），不包含临时/永久凭证
    const logs = serializedLogs();
    expect(logs).toContain('上传会话初始化完成');
    expect(logs).toContain('签发 OSS 上传临时凭证成功');
    expect(logs).toContain(BUCKET);
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('accessKeyId');
    expect(logs).not.toContain('accessKeySecret');
    expect(logs).not.toContain('securityToken');
    const initLog = findLogFields(
      infoSpy,
      '上传会话初始化完成',
      (fields) => fields.sessionId === response.sessionId,
    );
    expect(initLog).toMatchObject({
      storageType: 'OSS',
      sessionId: response.sessionId,
      objectKey: oss?.objectKey,
      bucket: BUCKET,
      operation: 'initUpload',
      outcome: 'created',
    });
    expect(typeof initLog?.durationMs).toBe('number');
  });

  it('不同 OSS 会话使用唯一会话名与各自精确的 objectKey Session Policy', async () => {
    const { cookie } = await setupUser('sts_init_unique');
    await setStorageMode('OSS');
    const server = readyApp.getHttpServer();
    const firstBody = metadata('第一份.pdf', 10, { fileCrc64: '11', salt: 'a' });
    const secondBody = metadata('第二份.pdf', 10, { fileCrc64: '22', salt: 'b' });

    const first = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(firstBody);
    const second = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(secondBody);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const firstResponse = first.body as UploadInitResult;
    const secondResponse = second.body as UploadInitResult;
    expect(firstResponse.sessionId).not.toBe(secondResponse.sessionId);
    expect(firstResponse.oss?.objectKey).not.toBe(secondResponse.oss?.objectKey);
    expect(firstResponse.oss?.uploadId).not.toBe(secondResponse.oss?.uploadId);

    expect(stsFake.calls).toHaveLength(2);
    const firstCall = stsFake.calls[0];
    const secondCall = stsFake.calls[1];
    expect(firstCall?.input.roleSessionName).toBe(`arkiv-${firstResponse.sessionId}`);
    expect(secondCall?.input.roleSessionName).toBe(`arkiv-${secondResponse.sessionId}`);
    expect(firstCall?.input.roleSessionName).not.toBe(secondCall?.input.roleSessionName);
    expectSinglePutObjectPolicy(firstCall?.input.policy ?? '', firstResponse.oss?.objectKey ?? '');
    expectSinglePutObjectPolicy(
      secondCall?.input.policy ?? '',
      secondResponse.oss?.objectKey ?? '',
    );
    expect(firstCall?.input.policy).not.toContain(secondResponse.oss?.objectKey ?? '');
    expect(secondCall?.input.policy).not.toContain(firstResponse.oss?.objectKey ?? '');
    expectTempCredentials(firstResponse.oss?.credentials);
    expectTempCredentials(secondResponse.oss?.credentials);
  });

  it('0 字节 OSS 会话：oss.uploadId 为 null 且结构完整，不调用 multipart，仍签发当前对象键凭证', async () => {
    const { cookie } = await setupUser('sts_init_empty');
    await setStorageMode('OSS');
    const body = metadata('空文件.txt', 0, { fileCrc64: '0', fileHash: sha256('') });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadInitResult;
    expect(response).toMatchObject({
      storageType: 'OSS',
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
      status: 'created',
    });
    expect(response.oss).toEqual({
      uploadId: null,
      objectKey: expect.stringMatching(
        expectedObjectKeyPattern(response.sessionId, '.txt'),
      ) as string,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
      credentials: {
        accessKeyId: TEMP_ACCESS_KEY_ID,
        accessKeySecret: TEMP_ACCESS_KEY_SECRET,
        securityToken: TEMP_SECURITY_TOKEN,
        expiration: EXPECTED_EXPIRATION,
      },
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(1);
    expectSinglePutObjectPolicy(
      stsFake.calls[0]?.input.policy ?? '',
      response.oss?.objectKey ?? '',
    );

    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: response.sessionId },
    });
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBe(response.oss?.objectKey);
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.totalChunks).toBe(0);
  });

  it('STS 失败（新建会话）：返回脱敏 OSS_STS_FAILED，无半残响应/无 ACTIVE 残留并 abort OSS 任务', async () => {
    const { cookie } = await setupUser('sts_init_failed_new');
    await setStorageMode('OSS');
    const sensitiveMessage =
      `AccessKeyId=${PERMANENT_ACCESS_KEY_ID} AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `SecurityToken=${TEMP_SECURITY_TOKEN} Signature=mockSignature Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:mockSignature ` +
      'headers: {x-oss-security-token: raw-token-marker}';
    stsFake.failNext(
      Object.assign(new Error(sensitiveMessage), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'sts-init-fail-1',
      }),
    );
    const body = metadata('凭证失败.pdf', CHUNK_SIZE * 2 + 1, { fileCrc64: '31415' });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);

    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body as Record<string, unknown>).sort()).toEqual([
      'code',
      'details',
      'message',
    ]);
    expect(res.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      message: expect.stringContaining('临时凭证') as string,
      details: { ossCode: 'AccessDenied', requestId: 'sts-init-fail-1' },
    });
    const errorJson = JSON.stringify(res.body);
    expectNoCredentialLeaks(errorJson);
    expect(errorJson).not.toContain('mockSignature');
    expect(errorJson).not.toContain('raw-token-marker');
    expect(errorJson).not.toContain('accessKeyId');

    // 不自动降级本地：无本地/OSS 会话残留，OSS 刚创建的分片任务被尽力 abort
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.uploadSession.count()).toBe(0);
    expect(stsFake.calls).toHaveLength(1);
    const initiated = ossFake.calls.find((call) => call.operation === 'initiateMultipartUpload');
    expect(initiated).toBeDefined();
    expectSinglePutObjectPolicy(
      stsFake.calls[0]?.input.policy ?? '',
      (initiated?.input as { objectKey: string }).objectKey,
    );
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'initiateMultipartUpload',
      'abortMultipartUpload',
    ]);
    expect(ossFake.getMultipartUploads()).toEqual([]);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话签发临时凭证失败');
    expect(logs).toContain('临时凭证签发失败，已回滚新建 OSS 上传会话');
    expect(logs).toContain(BUCKET);
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('mockSignature');
    expect(logs).not.toContain('raw-token-marker');

    // 失败后可重试：重新 init 创建新的 OSS 会话并成功签发凭证
    const retried = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(retried.status).toBe(200);
    const retriedResponse = retried.body as UploadInitResult;
    expect(retriedResponse).toMatchObject({
      storageType: 'OSS',
      status: 'created',
      uploadedChunks: [],
      missingChunks: [0, 1, 2],
    });
    expect(retriedResponse.oss?.uploadId).toMatch(/^fake-upload-/);
    expect(retriedResponse.oss?.objectKey).toMatch(
      expectedObjectKeyPattern(retriedResponse.sessionId),
    );
    expectTempCredentials(retriedResponse.oss?.credentials);
    expect(stsFake.calls).toHaveLength(2);
    expect(ossFake.getMultipartUploads()).toHaveLength(1);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('STS 失败（0 字节新建会话）：回滚删除会话且无 ACTIVE 残留，不调用 multipart/abort', async () => {
    const { cookie } = await setupUser('sts_init_failed_empty');
    await setStorageMode('OSS');
    stsFake.failNext(
      Object.assign(new Error(`AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'sts-init-fail-empty-1',
      }),
    );
    const body = metadata('空文件失败.txt', 0, { fileCrc64: '0', fileHash: sha256('') });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);

    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: { ossCode: 'AccessDenied', requestId: 'sts-init-fail-empty-1' },
    });
    expectNoCredentialLeaks(JSON.stringify(res.body));
    expect(await prisma.uploadSession.count()).toBe(0);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(1);
    const parsed = parsePolicy(stsFake.calls[0]?.input.policy ?? '');
    expect(parsed.Statement?.[0]?.Action).toEqual(['oss:PutObject']);
    const resource = (parsed.Statement?.[0]?.Resource as string[])[0] ?? '';
    expect(resource).toMatch(
      new RegExp(`^acs:oss:\\*:\\*:${BUCKET}/dev/files/${UUID_PATTERN}/${UUID_PATTERN}\\.txt$`),
    );
    const logs = serializedLogs();
    expect(logs).toContain('临时凭证签发失败，已回滚新建 OSS 上传会话');
    expectNoCredentialLeaks(logs);
  });

  it('STS 失败（续传既有 OSS 会话）：保留原 ACTIVE 会话，重试 init 可重新签发凭证', async () => {
    const { cookie } = await setupUser('sts_init_failed_resume');
    await setStorageMode('OSS');
    const server = readyApp.getHttpServer();
    const body = metadata('续传凭证.pdf', 10, { fileCrc64: '271828' });

    const first = await request(server).post('/api/uploads/init').set('Cookie', cookie).send(body);
    expect(first.status).toBe(200);
    const firstResponse = first.body as UploadInitResult;
    const sessionId = firstResponse.sessionId;
    const uploadId = firstResponse.oss?.uploadId;
    const objectKey = firstResponse.oss?.objectKey;

    const sensitiveMessage = `AccessKeyId=${PERMANENT_ACCESS_KEY_ID} AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} Signature=mockSignature`;
    stsFake.failNext(
      Object.assign(new Error(sensitiveMessage), {
        code: 'InternalError',
        status: 503,
        requestId: 'sts-init-fail-resume-1',
      }),
    );
    const failed = await request(server).post('/api/uploads/init').set('Cookie', cookie).send(body);
    expect(failed.status).toBe(502);
    expect(failed.headers['cache-control']).toBe('no-store');
    expect(failed.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: { ossCode: 'InternalError', requestId: 'sts-init-fail-resume-1' },
    });
    expect((failed.body as { oss?: unknown }).oss).toBeUndefined();
    expect((failed.body as { sessionId?: unknown }).sessionId).toBeUndefined();
    const failedJson = JSON.stringify(failed.body);
    expectNoCredentialLeaks(failedJson);
    expect(failedJson).not.toContain('mockSignature');

    // 既有会话保持 ACTIVE 且未销毁 OSS 上传任务，便于用户重试续传
    expect(stsFake.calls).toHaveLength(2);
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'initiateMultipartUpload',
      'listParts',
    ]);
    const retained = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(retained.status).toBe('ACTIVE');
    expect(retained.storageType).toBe('OSS');
    expect(retained.ossUploadId).toBe(uploadId);
    expect(retained.ossObjectKey).toBe(objectKey);
    expect(ossFake.getMultipartUploads()).toHaveLength(1);
    const retainedJson = JSON.stringify(retained, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expectNoCredentialLeaks(retainedJson);

    // 重试 init：复用同一会话/uploadId/对象键并重新签发凭证
    const retried = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(retried.status).toBe(200);
    expect(retried.headers['cache-control']).toBe('no-store');
    const retriedResponse = retried.body as UploadInitResult;
    expect(retriedResponse).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(retriedResponse.oss).toMatchObject({
      uploadId,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
    });
    expectTempCredentials(retriedResponse.oss?.credentials);
    expect(stsFake.calls).toHaveLength(3);
    expectSinglePutObjectPolicy(stsFake.calls[2]?.input.policy ?? '', objectKey ?? '');
    expect(
      ossFake.calls.filter((call) => call.operation === 'initiateMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.calls.some((call) => call.operation === 'abortMultipartUpload')).toBe(false);
    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话签发临时凭证失败');
    expectNoCredentialLeaks(logs);
  });

  it('STS 失败（遗留未准备 OSS 会话）：补齐准备后失败标记 FAILED、abort 上传且无 ACTIVE 残留', async () => {
    const { user, cookie } = await setupUser('sts_init_failed_legacy');
    await setStorageMode('OSS');
    const sessionId = randomUUID();
    const body = metadata('遗留凭证失败.pdf', 10, { fileCrc64: '77' });
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        fingerprint: body.fingerprint,
        originalName: body.fileName,
        totalSize: 10n,
        chunkSize: CHUNK_SIZE,
        totalChunks: 1,
        fileHash: body.fileHash,
        storageType: 'OSS',
        fileCrc64: '77',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    stsFake.failNext(
      Object.assign(new Error(`AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'sts-init-fail-legacy-1',
      }),
    );

    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: { ossCode: 'AccessDenied', requestId: 'sts-init-fail-legacy-1' },
    });
    expectNoCredentialLeaks(JSON.stringify(res.body));
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('FAILED');
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'initiateMultipartUpload',
      'abortMultipartUpload',
    ]);
    expect(ossFake.getMultipartUploads()).toEqual([]);
  });

  it('本地模式回归：不返回 oss 字段、不调用 STS/OSS，响应仍为 no-store', async () => {
    const { cookie } = await setupUser('sts_init_local_regression');
    await setStorageMode('LOCAL');
    const body = metadata('本地回归.pdf', 10, { fileCrc64: '99' });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadInitResult;
    expect(Object.keys(response).sort()).toEqual([
      'chunkSize',
      'expiresAt',
      'missingChunks',
      'sessionId',
      'status',
      'storageType',
      'totalChunks',
      'uploadedChunks',
    ]);
    expect(response).toMatchObject({
      storageType: 'LOCAL',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
      status: 'created',
    });
    expect(response.oss).toBeUndefined();
    expect(response).not.toHaveProperty('oss');
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    const responseJson = JSON.stringify(res.body);
    expect(responseJson).not.toContain('accessKeyId');
    expect(responseJson).not.toContain('securityToken');
    expect(responseJson).not.toContain('credentials');
    expectNoCredentialLeaks(responseJson);
  });
});
