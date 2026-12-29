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
import { calculateTotalChunks } from '../files/file-utils';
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
import type { UploadCredentialsResult, UploadInitResult } from './uploads.service';

const BUCKET = 'arkiv-renew-sts-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tRenewCredentialsPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'renew-credentials-permanent-secret-marker';
const CUSTOM_DOMAIN = 'https://oss.renew-credentials.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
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

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

function tempAccessKeyId(callIndex: number): string {
  return `STS.renewTempKeyId${callIndex}`;
}

function tempAccessKeySecret(callIndex: number): string {
  return `renew-temp-secret-marker-${callIndex}`;
}

function tempSecurityToken(callIndex: number): string {
  return `renew-temp-token-marker-${callIndex}+/=`;
}

function expectedExpiration(callIndex: number): string {
  return new Date(
    FIXED_NOW.getTime() + STS_DURATION_SECONDS * 1000 + callIndex * 1000,
  ).toISOString();
}

function expectedCredentials(callIndex: number) {
  return {
    accessKeyId: tempAccessKeyId(callIndex),
    accessKeySecret: tempAccessKeySecret(callIndex),
    securityToken: tempSecurityToken(callIndex),
    expiration: expectedExpiration(callIndex),
  };
}

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function createAppConfig(withOss = true): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...(withOss ? OSS_ENV : {}),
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

function expectSinglePutObjectPolicy(policy: string, objectKey: string): void {
  const parsed = JSON.parse(policy) as ParsedPolicy;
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

const CREDENTIAL_KEYS = ['accessKeyId', 'accessKeySecret', 'expiration', 'securityToken'];

describe('POST /api/uploads/:sessionId/credentials 临时凭证续期接口', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let missingConfigApp: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  jest.setTimeout(30_000);

  beforeAll(async () => {
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined);
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      accessKeyId: tempAccessKeyId,
      accessKeySecret: tempAccessKeySecret,
      securityToken: tempSecurityToken,
      expiration: ({ callIndex, durationSeconds, now }) =>
        new Date(now.getTime() + durationSeconds * 1000 + callIndex * 1000).toISOString(),
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig(true) });
    missingConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig(false),
    });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await Promise.all([app.close(), missingConfigApp.close()]);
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
      tempAccessKeyId(1),
      tempAccessKeySecret(1),
      tempSecurityToken(1),
      tempAccessKeyId(2),
      tempAccessKeySecret(2),
      tempSecurityToken(2),
      tempAccessKeyId(3),
      tempAccessKeySecret(3),
      tempSecurityToken(3),
    ]) {
      expect(text).not.toContain(marker);
    }
    expect(text).not.toContain('LTAI');
    expect(text).not.toContain('STS.');
    expect(text).not.toContain('renew-temp-secret-marker');
    expect(text).not.toContain('renew-temp-token-marker');
  }

  async function setupUser(
    username: string,
    targetApp: NestExpressApplication = app,
  ): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(targetApp, username, 'TestPass1');
    return { userId: user.id, cookie };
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
      options.fileHash ?? sha256(`${fileName}:${totalSize}:${options.salt ?? 'renew'}`);
    const fingerprint = sha256(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      ...(options.fileCrc64 !== undefined ? { fileCrc64: options.fileCrc64 } : {}),
    };
  }

  async function initUpload(
    cookie: string,
    body: ReturnType<typeof metadata>,
    targetApp: NestExpressApplication = app,
  ): Promise<UploadInitResult> {
    const res = await request(targetApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    return res.body as UploadInitResult;
  }

  function renewCredentials(
    sessionId: string,
    cookie?: string,
    targetApp: NestExpressApplication = app,
  ) {
    const req = request(targetApp.getHttpServer()).post(`/api/uploads/${sessionId}/credentials`);
    if (cookie) {
      req.set('Cookie', cookie);
    }
    return req;
  }

  function serializeRow(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint' ? item.toString() : item,
    );
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      totalSize?: number;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
      ossUploadId?: string | null;
      ossObjectKey?: string | null;
    } = {},
  ): Promise<{
    sessionId: string;
    totalSize: number;
    chunkSize: number;
    totalChunks: number;
    expiresAt: Date;
    uploadId: string | null;
    objectKey: string | null;
  }> {
    const sessionId = randomUUID();
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey =
      options.ossObjectKey === undefined
        ? `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`
        : options.ossObjectKey;
    const uploadId =
      options.ossUploadId === undefined
        ? totalChunks > 0
          ? `renew-upload-${randomUUID()}`
          : null
        : options.ossUploadId;
    const expiresAt = options.expiresAt ?? new Date(Date.now() + HOUR_MS);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: `续期测试-${sessionId.slice(0, 8)}.pdf`,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType: 'OSS',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        fileCrc64: '123456789',
        status: options.status ?? 'ACTIVE',
        expiresAt,
      },
    });
    return { sessionId, totalSize, chunkSize, totalChunks, expiresAt, uploadId, objectKey };
  }

  it('续期成功：返回新 mock 凭证，uploadId/对象键/会话 expiresAt 不变，策略仅限同一对象键且 no-store', async () => {
    const { cookie } = await setupUser('renew_success');
    await setStorageMode('OSS');
    const body = metadata('年度续期报告.PDF', CHUNK_SIZE * 2 + 1, { fileCrc64: '123456789' });
    const init = await initUpload(cookie, body);
    const sessionId = init.sessionId;
    const oss = init.oss;
    expect(oss).toBeDefined();
    expect(oss?.bucket).toBe(BUCKET);
    const uploadId = oss?.uploadId;
    const objectKey = oss?.objectKey ?? '';
    expect(uploadId).toMatch(/^fake-upload-/);
    expect(objectKey).toMatch(
      new RegExp(`^${UPLOAD_PREFIX}files/${sessionId}/${UUID_PATTERN}\\.pdf$`),
    );
    expect(init.status).toBe('created');
    expect(init.expiresAt).toBeTruthy();

    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionBefore.expiresAt.toISOString()).toBe(init.expiresAt);

    const res = await renewCredentials(sessionId, cookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadCredentialsResult;
    expect(Object.keys(response).sort()).toEqual([
      'bucket',
      'credentials',
      'customDomain',
      'expiresAt',
      'objectKey',
      'storageType',
      'uploadId',
    ]);
    expect(response).toEqual({
      storageType: 'OSS',
      uploadId,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      credentials: expectedCredentials(2),
      expiresAt: init.expiresAt,
    });
    expect(Object.keys(response.credentials).sort()).toEqual(CREDENTIAL_KEYS);
    expect(response.uploadId).toBe(uploadId);
    expect(response.objectKey).toBe(objectKey);
    expect(response.bucket).toBe(BUCKET);
    expect(response.expiresAt).toBe(sessionBefore.expiresAt.toISOString());
    // 续期返回的是重新 AssumeRole 的新凭证，而非 init 时的旧凭证
    expect(response.credentials.accessKeyId).not.toBe(oss?.credentials.accessKeyId);
    expect(response.credentials.accessKeySecret).not.toBe(oss?.credentials.accessKeySecret);
    expect(response.credentials.securityToken).not.toBe(oss?.credentials.securityToken);
    expect(response.credentials).not.toEqual(oss?.credentials);
    expect(response.credentials.accessKeyId.startsWith('STS.')).toBe(true);

    // 响应绝不含永久 AccessKey/Secret
    const responseJson = JSON.stringify(res.body);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(responseJson).toContain(tempAccessKeyId(2));

    // 第二次 STS 调用：同一会话名、有效期与精确到同一 objectKey 的只含 PutObject 策略
    expect(stsFake.calls).toHaveLength(2);
    const initCall = stsFake.calls[0];
    const renewCall = stsFake.calls[1];
    expect(renewCall?.roleArn).toBe(ROLE_ARN);
    expect(renewCall?.input.roleSessionName).toBe(`arkiv-${sessionId}`);
    expect(renewCall?.durationSeconds).toBe(STS_DURATION_SECONDS);
    expect(renewCall?.input.durationSeconds).toBe(STS_DURATION_SECONDS);
    expect(renewCall?.input.policy).toBe(initCall?.input.policy);
    expectSinglePutObjectPolicy(renewCall?.input.policy ?? '', objectKey);
    expect(renewCall?.input.policy).not.toContain(BUCKET + '/*');
    expect(renewCall?.input.policy).not.toContain(uploadId ?? 'never-match');

    // 续期不触碰 OSS（不重新 Initiate/ListParts/Abort），也不改数据库会话与分片
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['initiateMultipartUpload']);
    const sessionAfter = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionAfter).toEqual(sessionBefore);
    expect(sessionAfter.expiresAt.getTime()).toBe(sessionBefore.expiresAt.getTime());
    expect(sessionAfter.ossUploadId).toBe(uploadId);
    expect(sessionAfter.ossObjectKey).toBe(objectKey);
    expect(sessionAfter.status).toBe('ACTIVE');
    expect(sessionAfter.storageType).toBe('OSS');

    // 凭证不落库
    const sessionJson = serializeRow(sessionAfter);
    expect(sessionJson).not.toContain('accessKeyId');
    expect(sessionJson).not.toContain('accessKeySecret');
    expect(sessionJson).not.toContain('securityToken');
    expect(sessionJson).not.toContain('credentials');
    expectNoCredentialLeaks(sessionJson);

    // 日志仅含安全元数据（含非密钥 Bucket 快照），不含临时/永久凭证
    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话临时凭证续期成功');
    expect(logs).toContain('签发 OSS 上传临时凭证成功');
    expect(logs).toContain(BUCKET);
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('accessKeyId');
    expect(logs).not.toContain('accessKeySecret');
    expect(logs).not.toContain('securityToken');
    const renewLog = findLogFields(
      infoSpy,
      'OSS 上传会话临时凭证续期成功',
      (fields) => fields.sessionId === sessionId,
    );
    expect(renewLog).toMatchObject({
      storageType: 'OSS',
      sessionId,
      objectKey,
      bucket: BUCKET,
      operation: 'renewUploadCredentials',
      outcome: 'success',
    });
    expect(typeof renewLog?.durationMs).toBe('number');
  });

  it('0 字节 OSS 会话（无 uploadId）：仍按配置签发新凭证并返回 uploadId=null，字段一致', async () => {
    const { cookie } = await setupUser('renew_zero_byte');
    await setStorageMode('OSS');
    const body = metadata('空文件续期.txt', 0, {
      fileCrc64: '0',
      fileHash: sha256(''),
    });
    const init = await initUpload(cookie, body);
    expect(init.storageType).toBe('OSS');
    expect(init.oss?.uploadId).toBeNull();
    expect(init.oss?.bucket).toBe(BUCKET);
    expect(init.oss?.totalChunks).toBe(0);
    const sessionId = init.sessionId;
    const objectKey = init.oss?.objectKey ?? '';
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    const res = await renewCredentials(sessionId, cookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadCredentialsResult;
    expect(response).toEqual({
      storageType: 'OSS',
      uploadId: null,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      credentials: expectedCredentials(2),
      expiresAt: init.expiresAt,
    });
    expect(stsFake.calls).toHaveLength(2);
    expect(stsFake.calls[1]?.input.roleSessionName).toBe(`arkiv-${sessionId}`);
    expectSinglePutObjectPolicy(stsFake.calls[1]?.input.policy ?? '', objectKey);
    expect(ossFake.calls).toHaveLength(0);
    const sessionAfter = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionAfter).toEqual(sessionBefore);
    expect(sessionAfter.ossUploadId).toBeNull();
    expect(sessionAfter.expiresAt.toISOString()).toBe(init.expiresAt);
  });

  it('两个 OSS 会话分别续期：策略只包含各自对象键，不跨会话授权', async () => {
    const { cookie } = await setupUser('renew_policy_isolation');
    await setStorageMode('OSS');
    const first = await initUpload(
      cookie,
      metadata('会话一.pdf', 10, { fileCrc64: '11', salt: 'a' }),
    );
    const second = await initUpload(
      cookie,
      metadata('会话二.pdf', 10, { fileCrc64: '22', salt: 'b' }),
    );
    const firstKey = first.oss?.objectKey ?? '';
    const secondKey = second.oss?.objectKey ?? '';
    expect(firstKey).not.toBe(secondKey);

    const renewFirst = await renewCredentials(first.sessionId, cookie);
    expect(renewFirst.status).toBe(200);
    // 调用序号：init first=1, init second=2, renew first=3
    const renewCall = stsFake.calls[2];
    expectSinglePutObjectPolicy(renewCall?.input.policy ?? '', firstKey);
    expect(renewCall?.input.policy).not.toContain(secondKey);
    expect(renewCall?.input.policy).not.toContain(second.oss?.uploadId ?? 'never-match');
    expect(renewCall?.input.roleSessionName).toBe(`arkiv-${first.sessionId}`);
    expect((renewFirst.body as UploadCredentialsResult).objectKey).toBe(firstKey);
    expect((renewFirst.body as UploadCredentialsResult).uploadId).toBe(first.oss?.uploadId);
    expect((renewFirst.body as UploadCredentialsResult).bucket).toBe(BUCKET);
    expect((renewFirst.body as UploadCredentialsResult).credentials).toEqual(
      expectedCredentials(3),
    );
  });

  it('过期会话返回 SESSION_EXPIRED（含 ACTIVE 但 expiresAt 已过与状态 EXPIRED），不调用 STS、不写库', async () => {
    const { userId, cookie } = await setupUser('renew_expired');
    const past = new Date(Date.now() - 60_000);
    const activeExpired = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'ACTIVE',
      expiresAt: past,
    });
    const statusExpired = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'EXPIRED',
      expiresAt: new Date(Date.now() + HOUR_MS),
    });
    const activeBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: activeExpired.sessionId },
    });
    const statusBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: statusExpired.sessionId },
    });

    for (const session of [activeExpired, statusExpired]) {
      const res = await renewCredentials(session.sessionId, cookie);
      expect(res.status).toBe(410);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        code: 'SESSION_EXPIRED',
        message: expect.stringContaining('过期') as string,
      });
      expect(res.body).not.toHaveProperty('credentials');
    }
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: activeExpired.sessionId } }),
    ).toEqual(activeBefore);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: statusExpired.sessionId } }),
    ).toEqual(statusBefore);
  });

  it('本地会话调用返回 409 STORAGE_TYPE_MISMATCH，不调用 STS/OSS、不写库', async () => {
    const { cookie } = await setupUser('renew_local_mismatch');
    await setStorageMode('LOCAL');
    const local = await initUpload(cookie, metadata('本地会话.pdf', 10));
    expect(local.storageType).toBe('LOCAL');
    expect(local.oss).toBeUndefined();
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: local.sessionId },
    });

    const res = await renewCredentials(local.sessionId, cookie);
    expect(res.status).toBe(409);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      code: 'STORAGE_TYPE_MISMATCH',
      message: expect.any(String) as string,
    });
    expect(res.body).not.toHaveProperty('credentials');
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: local.sessionId } }),
    ).toEqual(sessionBefore);
  });

  it('MERGING/CANCELED/COMPLETED/FAILED 状态拒绝续期并沿用现有语义（409），不调用 STS/OSS', async () => {
    const { userId, cookie } = await setupUser('renew_states');
    const cases: Array<{ status: SessionStatus; expectedCode: string }> = [
      { status: 'MERGING', expectedCode: 'UPLOAD_IN_PROGRESS' },
      { status: 'CANCELED', expectedCode: 'CONFLICT' },
      { status: 'COMPLETED', expectedCode: 'CONFLICT' },
      { status: 'FAILED', expectedCode: 'CONFLICT' },
    ];
    const seeded: Array<{ sessionId: string; before: unknown }> = [];
    for (const item of cases) {
      const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
      await prisma.uploadSession.update({
        where: { id: session.sessionId },
        data: { status: item.status },
      });
      const before = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: session.sessionId },
      });
      seeded.push({ sessionId: session.sessionId, before });
    }

    for (let index = 0; index < cases.length; index += 1) {
      const item = cases[index];
      const session = seeded[index];
      const res = await renewCredentials(session?.sessionId ?? '', cookie);
      expect(res.status).toBe(409);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({ code: item?.expectedCode });
      expect(res.body).not.toHaveProperty('credentials');
      expect(
        await prisma.uploadSession.findUniqueOrThrow({
          where: { id: session?.sessionId ?? '' },
        }),
      ).toEqual(session?.before);
    }
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
  });

  it('归属与认证：非本人/不存在 404、匿名 401，均不调用 STS；所有者可正常续期', async () => {
    const owner = await setupUser('renew_owner');
    const other = await setupUser('renew_other');
    const session = await seedOssSession(owner.userId, { totalSize: 8, chunkSize: 4 });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    const crossUser = await renewCredentials(session.sessionId, other.cookie);
    expect(crossUser.status).toBe(404);
    expect(crossUser.headers['cache-control']).toBe('no-store');
    expect(crossUser.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });
    expect(crossUser.body).not.toHaveProperty('credentials');

    const nonexistent = await renewCredentials(randomUUID(), owner.cookie);
    expect(nonexistent.status).toBe(404);
    expect(nonexistent.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const anonymous = await renewCredentials(session.sessionId);
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers['cache-control']).toBe('no-store');
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(anonymous.body).not.toHaveProperty('credentials');

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(sessionBefore);

    const owned = await renewCredentials(session.sessionId, owner.cookie);
    expect(owned.status).toBe(200);
    expect(owned.headers['cache-control']).toBe('no-store');
    const response = owned.body as UploadCredentialsResult;
    expect(response).toEqual({
      storageType: 'OSS',
      uploadId: session.uploadId,
      objectKey: session.objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      credentials: expectedCredentials(1),
      expiresAt: session.expiresAt.toISOString(),
    });
    expect(stsFake.calls).toHaveLength(1);
    expectSinglePutObjectPolicy(stsFake.calls[0]?.input.policy ?? '', session.objectKey ?? '');
  });

  it('STS 失败：返回脱敏 502 OSS_STS_FAILED、会话保持 ACTIVE 可重试，响应/日志无凭证与敏感串', async () => {
    const { cookie } = await setupUser('renew_sts_failure');
    await setStorageMode('OSS');
    const init = await initUpload(
      cookie,
      metadata('续期失败.pdf', CHUNK_SIZE + 1, { fileCrc64: '31415' }),
    );
    const sessionId = init.sessionId;
    const uploadId = init.oss?.uploadId;
    const objectKey = init.oss?.objectKey ?? '';
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    const sensitiveMessage =
      `AccessKeyId=${PERMANENT_ACCESS_KEY_ID} AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `SecurityToken=${tempSecurityToken(1)} Signature=mockSignature ` +
      `Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:mockSignature ` +
      'headers: {x-oss-security-token: raw-token-marker}';
    stsFake.failNext(
      Object.assign(new Error(sensitiveMessage), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'renew-sts-fail-1',
      }),
    );

    const failed = await renewCredentials(sessionId, cookie);
    expect(failed.status).toBe(502);
    expect(failed.headers['cache-control']).toBe('no-store');
    expect(Object.keys(failed.body as Record<string, unknown>).sort()).toEqual([
      'code',
      'details',
      'message',
    ]);
    expect(failed.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      message: expect.stringContaining('临时凭证') as string,
      details: { ossCode: 'AccessDenied', requestId: 'renew-sts-fail-1' },
    });
    expect(failed.body).not.toHaveProperty('credentials');
    expect(failed.body).not.toHaveProperty('objectKey');
    expect(failed.body).not.toHaveProperty('uploadId');
    expect(failed.body).not.toHaveProperty('sessionId');
    const errorJson = JSON.stringify(failed.body);
    expectNoCredentialLeaks(errorJson);
    expect(errorJson).not.toContain('mockSignature');
    expect(errorJson).not.toContain('raw-token-marker');
    expect(errorJson).not.toContain('accessKeyId');

    // 失败不销毁会话/OSS 任务，也不延长或修改会话
    const sessionAfterFailure = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionAfterFailure).toEqual(sessionBefore);
    expect(sessionAfterFailure.status).toBe('ACTIVE');
    expect(sessionAfterFailure.expiresAt.getTime()).toBe(sessionBefore.expiresAt.getTime());
    expect(sessionAfterFailure.ossUploadId).toBe(uploadId);
    expect(sessionAfterFailure.ossObjectKey).toBe(objectKey);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['initiateMultipartUpload']);
    expect(stsFake.calls).toHaveLength(2);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话临时凭证续期失败');
    expect(logs).toContain('签发 OSS 上传临时凭证失败');
    expect(logs).toContain(BUCKET);
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('mockSignature');
    expect(logs).not.toContain('raw-token-marker');
    const sessionJson = serializeRow(sessionAfterFailure);
    expectNoCredentialLeaks(sessionJson);
    expect(sessionJson).not.toContain('credentials');
    expect(sessionJson).not.toContain('accessKeyId');

    // 失败后重试续期成功：同一 uploadId/对象键，凭证为新的 mock 凭证
    const retried = await renewCredentials(sessionId, cookie);
    expect(retried.status).toBe(200);
    expect(retried.headers['cache-control']).toBe('no-store');
    const retriedBody = retried.body as UploadCredentialsResult;
    expect(retriedBody).toEqual({
      storageType: 'OSS',
      uploadId,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      credentials: expectedCredentials(3),
      expiresAt: init.expiresAt,
    });
    expect(stsFake.calls).toHaveLength(3);
    expectSinglePutObjectPolicy(stsFake.calls[2]?.input.policy ?? '', objectKey);
    expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      sessionBefore,
    );
  });

  it('OSS 配置不可用：返回 503 STORAGE_NOT_CONFIGURED，不调用 STS、不泄露凭证', async () => {
    const { userId, cookie } = await setupUser('renew_missing_config', missingConfigApp);
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    const res = await renewCredentials(session.sessionId, cookie, missingConfigApp);
    expect(res.status).toBe(503);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      code: 'STORAGE_NOT_CONFIGURED',
      message: expect.stringContaining('OSS') as string,
    });
    expect(res.body).not.toHaveProperty('credentials');
    expect(res.body).not.toHaveProperty('objectKey');
    expectNoCredentialLeaks(JSON.stringify(res.body));
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(sessionBefore);
  });

  it('异常 OSS 会话元数据缺失（多分片无 uploadId 或无对象键）：返回 502 OSS_UPLOAD_FAILED 且不调用 STS', async () => {
    const { userId, cookie } = await setupUser('renew_missing_meta');
    const missingUploadId = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      ossUploadId: null,
    });
    const missingObjectKey = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      ossObjectKey: null,
    });
    const beforeA = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: missingUploadId.sessionId },
    });
    const beforeB = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: missingObjectKey.sessionId },
    });

    for (const session of [missingUploadId, missingObjectKey]) {
      const res = await renewCredentials(session.sessionId, cookie);
      expect(res.status).toBe(502);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        code: 'OSS_UPLOAD_FAILED',
        message: expect.stringContaining('重新上传') as string,
      });
      expect(res.body).not.toHaveProperty('credentials');
    }
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({
        where: { id: missingUploadId.sessionId },
      }),
    ).toEqual(beforeA);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({
        where: { id: missingObjectKey.sessionId },
      }),
    ).toEqual(beforeB);
  });
});
