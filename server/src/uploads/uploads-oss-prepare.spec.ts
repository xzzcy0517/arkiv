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
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';

const BUCKET = 'arkiv-prepare-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const ACCESS_KEY_ID = 'LTAI5tOssPrepareTestKeyId';
const ACCESS_KEY_SECRET = 'oss-prepare-test-secret-marker';
const HOUR_MS = 60 * 60 * 1000;
const CHUNK_SIZE = 5 * 1024 * 1024;
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
}

function createAppConfig(
  overrides: Record<string, string | undefined> = {},
  options: { withOss?: boolean } = {},
): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...(options.withOss === false ? {} : OSS_ENV),
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete raw[key];
    } else {
      raw[key] = value;
    }
  }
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

describe('OSS 新会话准备：对象键、分片约束与 InitiateMultipartUpload', () => {
  let ossFake: OssFakeClient;
  let prisma: PrismaService;
  let readyApp: NestExpressApplication;
  let limitsApp: NestExpressApplication;
  let missingConfigApp: NestExpressApplication;
  let invalidConfigApp: NestExpressApplication;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({ bucket: BUCKET });
    const stsFake = new StsFakeClient({ roleArn: ROLE_ARN });
    readyApp = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    limitsApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({
        CHUNK_SIZE: '65536',
        MAX_FILE_SIZE: '60000000000',
      }),
    });
    missingConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({}, { withOss: false }),
    });
    invalidConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({ OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc' }),
    });
    prisma = readyApp.get(PrismaService);
  });

  afterAll(async () => {
    await Promise.all([
      readyApp.close(),
      limitsApp.close(),
      missingConfigApp.close(),
      invalidConfigApp.close(),
    ]);
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    ossFake.reset();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  function serializedLogs(): string {
    return [infoSpy, warnSpy, errorSpy]
      .flatMap((spy) => spy.mock.calls as unknown[][])
      .map((call) => JSON.stringify(call))
      .join('\n');
  }

  function expectNoSecretsOrHeaders(text: string): void {
    expect(text).not.toContain(ACCESS_KEY_ID);
    expect(text).not.toContain(ACCESS_KEY_SECRET);
    expect(text).not.toContain('Authorization');
    expect(text).not.toContain('AccessKeyId');
    expect(text).not.toContain('AccessKeySecret');
    expect(text).not.toContain('x-oss-security-token');
    expect(text).not.toContain('headers');
  }

  async function setupUser(app: NestExpressApplication, username: string) {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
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
      options.fileHash ?? sha256(`${fileName}:${totalSize}:${options.salt ?? 'prepare'}`);
    const fingerprint = sha256(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      ...(options.fileCrc64 !== undefined ? { fileCrc64: options.fileCrc64 } : {}),
    };
  }

  function objectKeyPattern(sessionId: string, extensionWithDot = ''): RegExp {
    const suffix = extensionWithDot ? `${extensionWithDot.replace('.', '\\.')}$` : '$';
    return new RegExp(`^dev/files/${sessionId}/${UUID_PATTERN}${suffix}`);
  }

  it('普通多分片 OSS 会话：生成正确对象键/uploadId/Content-Type，不设置 attachment', async () => {
    const { user, cookie } = await setupUser(readyApp, 'oss_prepare_multi');
    await setStorageMode('OSS');
    const totalSize = CHUNK_SIZE * 2 + 3;
    const body = metadata('年度 报告.PDF', totalSize, { fileCrc64: '123456789' });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    const response = res.body as Record<string, unknown>;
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
    const sessionId = response.sessionId as string;
    expect(sessionId).toMatch(new RegExp(`^${UUID_PATTERN}$`));

    expect(ossFake.calls).toHaveLength(1);
    const call = ossFake.calls[0];
    expect(call.operation).toBe('initiateMultipartUpload');
    const input = call.input as { objectKey: string; contentType: string };
    expect(Object.keys(input).sort()).toEqual(['contentType', 'objectKey']);
    expect(input.contentType).toBe('application/pdf');
    expect(input.objectKey).toMatch(objectKeyPattern(sessionId, '.pdf'));
    expect(input.objectKey).not.toContain('年度');
    expect(input.objectKey).not.toContain(' ');
    const serializedInput = JSON.stringify(input).toLowerCase();
    expect(serializedInput).not.toContain('attachment');
    expect(serializedInput).not.toContain('content-disposition');
    expect(serializedInput).not.toContain('contentdisposition');

    const uploads = ossFake.getMultipartUploads();
    expect(uploads).toHaveLength(1);
    expect(uploads[0].key).toBe(input.objectKey);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.userId).toBe(user.id);
    expect(session.storageType).toBe('OSS');
    expect(session.ossUploadId).toBe(uploads[0].uploadId);
    expect(session.ossObjectKey).toBe(input.objectKey);
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.fileCrc64).toBe('123456789');
    expect(session.originalName).toBe('年度 报告.PDF');
    expect(session.fingerprint).toBe(body.fingerprint);
    expect(session.fileHash).toBe(body.fileHash);
    expect(session.totalSize).toBe(BigInt(totalSize));
    expect(session.chunkSize).toBe(CHUNK_SIZE);
    expect(session.totalChunks).toBe(3);
    expect(session.status).toBe('ACTIVE');
    expect(session.expiresAt.toISOString()).toBe(response.expiresAt);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);

    const logs = serializedLogs();
    expect(logs).toContain('上传会话初始化完成');
    expectNoSecretsOrHeaders(logs);
  });

  it('Content-Type 由服务端按扩展名映射（大写扩展名/无扩展名），对象键不拼入原始文件名', async () => {
    const { cookie } = await setupUser(readyApp, 'oss_prepare_content_type');
    await setStorageMode('OSS');
    const cases = [
      { fileName: '视频 文件.MP4', expectedType: 'video/mp4', extensionWithDot: '.mp4' },
      {
        fileName: '无扩展名文件',
        expectedType: 'application/octet-stream',
        extensionWithDot: '',
      },
    ];
    for (const item of cases) {
      const body = metadata(item.fileName, 10, { fileCrc64: '987' });
      const res = await request(readyApp.getHttpServer())
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(res.status).toBe(200);
      const sessionId = (res.body as { sessionId: string }).sessionId;
      const call = ossFake.calls[ossFake.calls.length - 1];
      expect(call.operation).toBe('initiateMultipartUpload');
      const input = call.input as { objectKey: string; contentType: string };
      expect(input.contentType).toBe(item.expectedType);
      expect(input.objectKey).toMatch(objectKeyPattern(sessionId, item.extensionWithDot));
      expect(input.objectKey).not.toContain('视频');
      expect(input.objectKey).not.toContain('无扩展名');
      expect(JSON.stringify(input)).not.toMatch(/attachment|content-disposition/i);
    }
    expect(ossFake.calls).toHaveLength(2);
  });

  it('0 字节 OSS 会话：totalChunks=0，不调用 multipart，仍固化对象键/存储类型/CRC64；续传亦不调用 OSS', async () => {
    const { cookie } = await setupUser(readyApp, 'oss_prepare_empty');
    await setStorageMode('OSS');
    const body = metadata('空文件.txt', 0, { fileCrc64: '0', fileHash: sha256('') });
    const server = readyApp.getHttpServer();
    const first = await request(server).post('/api/uploads/init').set('Cookie', cookie).send(body);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      storageType: 'OSS',
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
      status: 'created',
    });
    const sessionId = (first.body as { sessionId: string }).sessionId;
    expect(ossFake.calls).toHaveLength(0);
    expect(ossFake.getMultipartUploads()).toEqual([]);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe('OSS');
    expect(session.totalChunks).toBe(0);
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toMatch(objectKeyPattern(sessionId, '.txt'));
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.fileCrc64).toBe('0');
    expect(session.status).toBe('ACTIVE');

    const resumed = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
      status: 'resumed',
    });
    expect(ossFake.calls).toHaveLength(0);
    const after = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(after.ossUploadId).toBeNull();
    expect(after.ossObjectKey).toBe(session.ossObjectKey);
  });

  it('分片参数超限：非末尾分片小于 100KB 或超过 10000 片均返回 OSS_PART_LIMIT_EXCEEDED 且不调用 OSS/不落库', async () => {
    const { cookie } = await setupUser(limitsApp, 'oss_prepare_limits');
    await setStorageMode('OSS');
    const server = limitsApp.getHttpServer();

    const tooSmallPart = metadata('分片过小.bin', 200000, { fileCrc64: '42' });
    const smallRes = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(tooSmallPart);
    expect(smallRes.status).toBe(400);
    expect(smallRes.body).toMatchObject({
      code: 'OSS_PART_LIMIT_EXCEEDED',
      details: {
        reason: 'non_last_part_too_small',
        chunkSize: 65536,
        totalChunks: calculateTotalChunks(200000, 65536),
        totalSize: 200000,
      },
    });
    expect((smallRes.body as { message?: string }).message ?? '').toContain('分片');

    const tooManyPartsSize = 65536 * 10000 + 1;
    const tooManyParts = metadata('分片过多.bin', tooManyPartsSize, { fileCrc64: '43' });
    const manyRes = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(tooManyParts);
    expect(manyRes.status).toBe(400);
    expect(manyRes.body).toMatchObject({
      code: 'OSS_PART_LIMIT_EXCEEDED',
      details: {
        reason: 'too_many_parts',
        chunkSize: 65536,
        totalChunks: 10001,
        totalSize: tooManyPartsSize,
      },
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.uploadSession.count()).toBe(0);

    // 单个分片即最后一个分片时允许小于 100KB
    const singleSmall = metadata('小文件.txt', 1024, { fileCrc64: '44' });
    const okRes = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(singleSmall);
    expect(okRes.status).toBe(200);
    expect(okRes.body).toMatchObject({
      storageType: 'OSS',
      chunkSize: 65536,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
      status: 'created',
    });
    expect(ossFake.calls).toHaveLength(1);
    expect(ossFake.calls[0].operation).toBe('initiateMultipartUpload');
    expect(ossFake.calls[0].input).toMatchObject({ contentType: 'text/plain' });
    await prisma.uploadSession.findUniqueOrThrow({
      where: { id: (okRes.body as { sessionId: string }).sessionId },
    });
  });

  it('配置缺失或非法：当前模式为 OSS 时返回 503 STORAGE_NOT_CONFIGURED，不降级本地且不落库', async () => {
    for (const [app, username] of [
      [missingConfigApp, 'oss_prepare_missing_config'],
      [invalidConfigApp, 'oss_prepare_invalid_config'],
    ] as const) {
      await resetTestDatabase(prisma);
      ossFake.reset();
      const { cookie } = await setupUser(app, username);
      await setStorageMode('OSS');
      const body = metadata('配置不可用.pdf', 10, { fileCrc64: '321' });
      const res = await request(app.getHttpServer())
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({
        code: 'STORAGE_NOT_CONFIGURED',
        message: expect.stringContaining('OSS') as string,
      });
      expect(ossFake.calls).toHaveLength(0);
      expect(await prisma.uploadSession.count()).toBe(0);
    }
  });

  it('Initiate 失败：返回脱敏 OSS_UPLOAD_FAILED，不留下有效 ACTIVE 会话，日志不含密钥/请求头', async () => {
    const { cookie } = await setupUser(readyApp, 'oss_prepare_init_fail');
    await setStorageMode('OSS');
    ossFake.failNext('initiateMultipartUpload', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'req-init-fail-1',
      message:
        `AccessKeyId=${ACCESS_KEY_ID} AccessKeySecret=${ACCESS_KEY_SECRET} ` +
        `Authorization: OSS ${ACCESS_KEY_ID}:mockSignature headers: {x-oss-security-token: secret}`,
      retryable: false,
    });
    const body = metadata('初始化失败.pdf', 10, { fileCrc64: '999' });
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      message: expect.stringContaining('OSS') as string,
      details: { ossCode: 'AccessDenied', requestId: 'req-init-fail-1' },
    });
    expectNoSecretsOrHeaders(JSON.stringify(res.body));
    expect(JSON.stringify(res.body)).not.toContain('mockSignature');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['initiateMultipartUpload']);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.uploadSession.count()).toBe(0);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话准备失败');
    expectNoSecretsOrHeaders(logs);
    expect(logs).not.toContain('mockSignature');
  });

  it('遗留未准备 OSS 会话续传：在 init 中补齐对象键/uploadId/bucket/CRC64 并清理旧分片记录', async () => {
    const { user, cookie } = await setupUser(readyApp, 'oss_prepare_legacy');
    await setStorageMode('LOCAL');
    const sessionId = randomUUID();
    const body = metadata('旧 OSS 会话.PDF', 10, { fileCrc64: '555' });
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
        fileCrc64: null,
        ossUploadId: null,
        ossObjectKey: null,
        ossBucket: null,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: 0,
        chunkSize: 10,
        checksum: md5('0123456789'),
        storageKey: `oss-parts/${sessionId}/0`,
      },
    });

    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(ossFake.calls).toHaveLength(1);
    const call = ossFake.calls[0];
    expect(call.operation).toBe('initiateMultipartUpload');
    const input = call.input as { objectKey: string; contentType: string };
    expect(input.contentType).toBe('application/pdf');
    expect(input.objectKey).toMatch(objectKeyPattern(sessionId, '.pdf'));
    const uploads = ossFake.getMultipartUploads();
    expect(uploads).toHaveLength(1);
    expect(uploads[0].key).toBe(input.objectKey);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe('OSS');
    expect(session.status).toBe('ACTIVE');
    expect(session.ossUploadId).toBe(uploads[0].uploadId);
    expect(session.ossObjectKey).toBe(input.objectKey);
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.fileCrc64).toBe('555');
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * HOUR_MS);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expectNoSecretsOrHeaders(serializedLogs());
  });

  it('遗留 0 字节 OSS 会话续传：仅补齐对象键与 bucket 快照，不调用 OSS', async () => {
    const { user, cookie } = await setupUser(readyApp, 'oss_prepare_legacy_empty');
    await setStorageMode('LOCAL');
    const sessionId = randomUUID();
    const body = metadata('旧空文件.txt', 0, { fileCrc64: '0', fileHash: sha256('') });
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        fingerprint: body.fingerprint,
        originalName: body.fileName,
        totalSize: 0n,
        chunkSize: CHUNK_SIZE,
        totalChunks: 0,
        fileHash: body.fileHash,
        storageType: 'OSS',
        fileCrc64: null,
        ossUploadId: null,
        ossObjectKey: null,
        ossBucket: null,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });

    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
    });
    expect(ossFake.calls).toHaveLength(0);
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toMatch(objectKeyPattern(sessionId, '.txt'));
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.fileCrc64).toBe('0');
  });

  it('遗留未准备 OSS 会话 Initiate 失败：原会话标记 FAILED，无 ACTIVE 残留且清理分片记录', async () => {
    const { user, cookie } = await setupUser(readyApp, 'oss_prepare_legacy_fail');
    await setStorageMode('OSS');
    const sessionId = randomUUID();
    const body = metadata('旧会话失败.pdf', 10, { fileCrc64: '77' });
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
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: 0,
        chunkSize: 10,
        checksum: md5('0123456789'),
        storageKey: `oss-parts/${sessionId}/0`,
      },
    });
    ossFake.failNext('initiateMultipartUpload', {
      code: 'InternalError',
      status: 500,
      requestId: 'req-legacy-init-fail',
    });

    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: { ossCode: 'InternalError', requestId: 'req-legacy-init-fail' },
    });
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('FAILED');
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(ossFake.calls).toHaveLength(1);
    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传会话准备失败');
    expectNoSecretsOrHeaders(logs);
  });

  it('并发 init（OSS 模式）只触发一次 Initiate，只保留一个有效会话，其余续传同一会话', async () => {
    const { cookie } = await setupUser(readyApp, 'oss_prepare_concurrent');
    await setStorageMode('OSS');
    const body = metadata('并发 OSS.pdf', 10, { fileCrc64: '123' });
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(readyApp.getHttpServer())
          .post('/api/uploads/init')
          .set('Cookie', cookie)
          .send(body),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ storageType: 'OSS' });
    }
    const sessionIds = new Set(
      responses.map((res) => (res.body as { sessionId: string }).sessionId),
    );
    expect(sessionIds.size).toBe(1);
    const statuses = responses.map((res) => (res.body as { status: string }).status);
    expect(statuses.filter((status) => status === 'created')).toHaveLength(1);
    expect(statuses.filter((status) => status === 'resumed')).toHaveLength(3);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    expect(
      ossFake.calls.filter((call) => call.operation === 'initiateMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.getMultipartUploads()).toHaveLength(1);
  });

  it('本地模式回归：即使 OSS 配置就绪，按 LOCAL 创建会话且完全不调用 OSS', async () => {
    const { user, cookie } = await setupUser(readyApp, 'oss_prepare_local_regression');
    const body = metadata('本地回归.pdf', 10);
    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      storageType: 'LOCAL',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
      status: 'created',
    });
    expect(ossFake.calls).toHaveLength(0);
    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: (res.body as { sessionId: string }).sessionId },
    });
    expect(session.userId).toBe(user.id);
    expect(session.storageType).toBe('LOCAL');
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBeNull();
    expect(session.ossBucket).toBeNull();
    expect(session.fileCrc64).toBeNull();
    expect(session.status).toBe('ACTIVE');
  });
});
