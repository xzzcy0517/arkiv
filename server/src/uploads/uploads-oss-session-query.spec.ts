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
import { OSS_CLIENT, type OssListPartsResult } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakeFailure } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { UploadSessionQueryResult } from './uploads.service';

const BUCKET = 'arkiv-session-query-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tSessionQueryPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'session-query-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.sessionQueryTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'session-query-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'session-query-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.session-query.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CHUNK_SIZE = 5 * 1024 * 1024;

const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: UPLOAD_PREFIX,
  OSS_STS_DURATION_SECONDS: String(STS_DURATION_SECONDS),
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

const SESSION_QUERY_KEYS = [
  'chunkSize',
  'expiresAt',
  'fileHash',
  'missingChunks',
  'originalName',
  'sessionId',
  'status',
  'storageType',
  'totalChunks',
  'totalSize',
  'uploadedChunks',
];

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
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

describe('GET /api/uploads/:sessionId 扩展（storageType 与 OSS ListParts 对账）', () => {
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

  async function setupUser(
    username: string,
    targetApp: NestExpressApplication = app,
  ): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(targetApp, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function metadata(
    fileName: string,
    totalSize: number,
    options: { fileCrc64?: string; fileHash?: string; salt?: string } = {},
  ) {
    const fileHash =
      options.fileHash ?? sha256(`${fileName}:${totalSize}:${options.salt ?? 'query'}`);
    const fingerprint = sha256(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      fileCrc64: options.fileCrc64 ?? '123456789',
    };
  }

  function makeObjectKey(sessionId = randomUUID(), extension = '.pdf'): string {
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension}`;
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fingerprint: string;
      fileName: string;
      totalSize: number;
      chunkSize: number;
      fileHash: string;
      fileCrc64?: string | null;
      ossUploadId?: string | null;
      ossObjectKey?: string | null;
      status?: 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
      expiresAt?: Date;
    },
  ): Promise<{ sessionId: string; totalChunks: number; expiresAt: Date }> {
    const sessionId = randomUUID();
    const totalChunks = calculateTotalChunks(options.totalSize, options.chunkSize);
    const expiresAt = options.expiresAt ?? new Date(Date.now() + HOUR_MS);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: options.fingerprint,
        originalName: options.fileName,
        totalSize: BigInt(options.totalSize),
        chunkSize: options.chunkSize,
        totalChunks,
        fileHash: options.fileHash,
        storageType: 'OSS',
        fileCrc64: options.fileCrc64 === undefined ? '123456789' : options.fileCrc64,
        ossUploadId: options.ossUploadId ?? null,
        ossObjectKey: options.ossObjectKey ?? null,
        ossBucket: options.ossUploadId ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt,
      },
    });
    return { sessionId, totalChunks, expiresAt };
  }

  async function seedOssChunk(
    sessionId: string,
    chunkIndex: number,
    options: { chunkSize: number; checksum: string; etag?: string | null; storageKey?: string },
  ): Promise<void> {
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize: options.chunkSize,
        checksum: options.checksum,
        etag: options.etag === undefined ? options.checksum : options.etag,
        storageKey: options.storageKey ?? `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  function querySession(
    cookie: string,
    sessionId: string,
    targetApp: NestExpressApplication = app,
  ) {
    return request(targetApp.getHttpServer())
      .get(`/api/uploads/${sessionId}`)
      .set('Cookie', cookie);
  }

  function expectSafeSessionResponse(
    body: UploadSessionQueryResult,
    options: { objectKey?: string; uploadId?: string } = {},
  ): void {
    expect(Object.keys(body).sort()).toEqual(SESSION_QUERY_KEYS);
    expect(body).not.toHaveProperty('oss');
    expect(body).not.toHaveProperty('credentials');
    expect(body).not.toHaveProperty('uploadId');
    expect(body).not.toHaveProperty('objectKey');
    expect(body).not.toHaveProperty('ossUploadId');
    expect(body).not.toHaveProperty('ossObjectKey');
    expect(body).not.toHaveProperty('ossBucket');
    expect(body).not.toHaveProperty('bucket');
    expect(body).not.toHaveProperty('fileCrc64');
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('accessKeyId');
    expect(serialized).not.toContain('accessKeySecret');
    expect(serialized).not.toContain('securityToken');
    if (options.objectKey) {
      expect(serialized).not.toContain(options.objectKey);
    }
    if (options.uploadId) {
      expect(serialized).not.toContain(options.uploadId);
    }
    expectNoCredentialLeaks(serialized);
  }

  it('本地会话：返回 storageType=LOCAL 且字段与既有语义兼容，不调用 OSS/STS', async () => {
    const { cookie } = await setupUser('query_local');
    const content = Buffer.from('0123456789');
    const fileHash = sha256(content);
    const init = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({
        fileName: '本地查询.bin',
        totalSize: content.length,
        fingerprint: sha256(`local:${fileHash}`),
        fileHash,
      });
    expect(init.status).toBe(200);
    expect(init.body).toMatchObject({ storageType: 'LOCAL' });
    const sessionId = (init.body as { sessionId: string }).sessionId;

    const put = await request(app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/0`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(content))
      .send(content);
    expect(put.status).toBe(200);

    const res = await querySession(cookie, sessionId);
    expect(res.status).toBe(200);
    const body = res.body as UploadSessionQueryResult;
    expect(body).toEqual({
      sessionId,
      storageType: 'LOCAL',
      status: 'ACTIVE',
      originalName: '本地查询.bin',
      totalSize: content.length,
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      fileHash,
      uploadedChunks: [0],
      missingChunks: [],
      expiresAt: expect.any(String) as string,
    });
    expectSafeSessionResponse(body);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    await storage.deleteChunk(sessionId, 0);
    const missing = await querySession(cookie, sessionId);
    expect(missing.status).toBe(200);
    expect(missing.body).toMatchObject({
      storageType: 'LOCAL',
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(ossFake.calls).toHaveLength(0);
  });

  it('OSS ACTIVE 会话：ListParts 对账返回真实分片，补写 DB 缺失/清理失效记录/规范化 ETag 且重复查询一致', async () => {
    const { userId, cookie } = await setupUser('query_oss_reconcile');
    const body = metadata('OSS 查询.pdf', 16, { fileCrc64: '123456789' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'query-upload-reconcile-1',
      parts: [
        { partNumber: 1, size: 4, etag: `"${md5('query-part-0').toUpperCase()}"` },
        // chunk 1（part 2）大小非法：判为损坏/缺失并清理旧记录
        { partNumber: 2, size: 3, etag: `"${md5('query-part-1')}"` },
        // chunk 3（part 4）OSS 合法但 DB 缺失：对账补写并规范化 ETag
        { partNumber: 4, size: 4, etag: `"${md5('query-part-3')}"` },
      ],
    });
    const { sessionId, expiresAt } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    // chunk 0：DB 已有合法记录，ETag 为带引号大写，应被规范化回写。
    await seedOssChunk(sessionId, 0, {
      chunkSize: 4,
      checksum: md5('query-part-0'),
      etag: `"${md5('query-part-0').toUpperCase()}"`,
    });
    // chunk 1：DB 有旧记录，OSS 分片大小非法，应清除。
    await seedOssChunk(sessionId, 1, { chunkSize: 4, checksum: md5('query-part-1') });
    // chunk 2：DB 有记录但 OSS 无 part 3，应清除。
    await seedOssChunk(sessionId, 2, { chunkSize: 4, checksum: md5('query-part-2') });

    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    const res = await querySession(cookie, sessionId);
    expect(res.status).toBe(200);
    const response = res.body as UploadSessionQueryResult;
    expect(response).toEqual({
      sessionId,
      storageType: 'OSS',
      status: 'ACTIVE',
      originalName: body.fileName,
      totalSize: 16,
      chunkSize: 4,
      totalChunks: 4,
      fileHash: body.fileHash,
      uploadedChunks: [0, 3],
      missingChunks: [1, 2],
      expiresAt: expiresAt.toISOString(),
    });
    expectSafeSessionResponse(response, { objectKey, uploadId });
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
    expect(ossFake.calls[0]?.input).toMatchObject({ objectKey, uploadId });
    expect(stsFake.calls).toHaveLength(0);

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows.map((row) => row.chunkIndex)).toEqual([0, 3]);
    expect(rows[0]).toMatchObject({
      chunkIndex: 0,
      chunkSize: 4,
      checksum: md5('query-part-0'),
      etag: md5('query-part-0'),
      storageKey: `oss-parts/${sessionId}/0`,
    });
    expect(rows[1]).toMatchObject({
      chunkIndex: 3,
      chunkSize: 4,
      checksum: md5('query-part-3'),
      etag: md5('query-part-3'),
      storageKey: `oss-parts/${sessionId}/3`,
    });

    // 查询不刷新会话过期时间、不改 uploadId/对象键/状态。
    const sessionAfter = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionAfter).toEqual(sessionBefore);
    expect(sessionAfter.expiresAt.getTime()).toBe(expiresAt.getTime());
    expect(sessionAfter.status).toBe('ACTIVE');
    expect(sessionAfter.storageType).toBe('OSS');
    expect(sessionAfter.ossUploadId).toBe(uploadId);
    expect(sessionAfter.ossObjectKey).toBe(objectKey);

    // 重复查询结果一致，不产生额外 OSS 操作。
    const repeat = await querySession(cookie, sessionId);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      uploadedChunks: [0, 3],
      missingChunks: [1, 2],
    });
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts', 'listParts']);
    const rowsRepeat = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rowsRepeat).toEqual(rows);

    const logs = serializedLogs();
    expect(logs).toContain('上传会话查询完成');
    expectNoCredentialLeaks(logs);
  });

  it('0 字节 OSS ACTIVE 会话：不调用 ListParts/STS，返回真实空分片与状态', async () => {
    const { userId, cookie } = await setupUser('query_oss_zero');
    const fileHash = sha256('');
    const body = metadata('空文件.txt', 0, { fileHash, fileCrc64: '0' });
    const objectKey = makeObjectKey(undefined, '.txt');
    const { sessionId, expiresAt } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: 0,
      chunkSize: CHUNK_SIZE,
      fileHash: body.fileHash,
      fileCrc64: '0',
      ossUploadId: null,
      ossObjectKey: objectKey,
    });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    const res = await querySession(cookie, sessionId);
    expect(res.status).toBe(200);
    const response = res.body as UploadSessionQueryResult;
    expect(response).toEqual({
      sessionId,
      storageType: 'OSS',
      status: 'ACTIVE',
      originalName: '空文件.txt',
      totalSize: 0,
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
      fileHash: body.fileHash,
      uploadedChunks: [],
      missingChunks: [],
      expiresAt: expiresAt.toISOString(),
    });
    expectSafeSessionResponse(response, { objectKey });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      sessionBefore,
    );
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  });

  it('遗留未准备 OSS 会话（无 uploadId/对象键）：回退数据库分片记录，不调用 ListParts', async () => {
    const { userId, cookie } = await setupUser('query_oss_legacy');
    const body = metadata('遗留会话.bin', 8, { fileCrc64: '321' });
    const { sessionId, expiresAt } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: null,
      ossObjectKey: null,
    });
    await seedOssChunk(sessionId, 0, { chunkSize: 4, checksum: md5('legacy-0') });

    const res = await querySession(cookie, sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      sessionId,
      storageType: 'OSS',
      status: 'ACTIVE',
      originalName: body.fileName,
      totalSize: 8,
      chunkSize: 4,
      totalChunks: 2,
      fileHash: body.fileHash,
      uploadedChunks: [0],
      missingChunks: [1],
      expiresAt: expiresAt.toISOString(),
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('NoSuchUpload：返回 410 SESSION_EXPIRED、不改会话/分片，前端重新 init 可自动重建', async () => {
    const { userId, cookie } = await setupUser('query_oss_no_such_upload');
    const body = metadata('失效任务.pdf', 8, { fileCrc64: '777' });
    const objectKey = makeObjectKey();
    const oldUploadId = 'query-no-such-upload-id';
    const { sessionId: oldSessionId, expiresAt } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: CHUNK_SIZE,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: oldUploadId,
      ossObjectKey: objectKey,
    });
    await seedOssChunk(oldSessionId, 0, {
      chunkSize: 8,
      checksum: md5('old-upload-data'),
    });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    const chunksBefore = await prisma.uploadChunk.findMany({ where: { sessionId: oldSessionId } });

    const res = await querySession(cookie, oldSessionId);
    expect(res.status).toBe(410);
    expect(Object.keys(res.body as Record<string, unknown>).sort()).toEqual(['code', 'message']);
    expect(res.body).toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(res.body).not.toHaveProperty('uploadedChunks');
    expect(res.body).not.toHaveProperty('missingChunks');
    expect(res.body).not.toHaveProperty('sessionId');
    expect(res.body).not.toHaveProperty('oss');
    const errorJson = JSON.stringify(res.body);
    expect(errorJson).not.toContain(objectKey);
    expect(errorJson).not.toContain(oldUploadId);
    expectNoCredentialLeaks(errorJson);

    // 对账失败保守处理：会话与分片记录均保持不变，不触发 STS/Initiate/Abort。
    expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: oldSessionId } })).toEqual(
      sessionBefore,
    );
    expect(
      await prisma.uploadChunk.findMany({
        where: { sessionId: oldSessionId },
        orderBy: { chunkIndex: 'asc' },
      }),
    ).toEqual(chunksBefore);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
    expect(ossFake.calls[0]).toMatchObject({ objectKey, uploadId: oldUploadId });
    expect(stsFake.calls).toHaveLength(0);

    // 前端收到 SESSION_EXPIRED 后重新 init：3.7 自动重建新对象键/uploadId 会话。
    const reinit = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(reinit.status).toBe(200);
    expect(reinit.headers['cache-control']).toBe('no-store');
    const rebuilt = reinit.body as {
      sessionId: string;
      storageType: string;
      status: string;
      uploadedChunks: number[];
      missingChunks: number[];
      expiresAt: string;
      oss: { uploadId: string; objectKey: string };
    };
    expect(rebuilt.sessionId).not.toBe(oldSessionId);
    expect(rebuilt).toMatchObject({
      storageType: 'OSS',
      status: 'created',
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(rebuilt.oss.uploadId).not.toBe(oldUploadId);
    expect(rebuilt.oss.objectKey).not.toBe(objectKey);
    expect(rebuilt.oss.objectKey).toMatch(
      new RegExp(`^${UPLOAD_PREFIX}files/${rebuilt.sessionId}/`),
    );
    expect(rebuilt.expiresAt).not.toBe(expiresAt.toISOString());
    const oldSessionAfter = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldSessionAfter.status).toBe('EXPIRED');
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(0);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传任务已失效，已自动重建上传会话');
    expectNoCredentialLeaks(logs);
  });

  it('ListParts 网络异常/超时/5xx/403：返回 502 OSS_UPLOAD_FAILED，原会话与分片记录保持不变', async () => {
    const { userId, cookie } = await setupUser('query_oss_network');
    const body = metadata('查询网络异常.pdf', 8, { fileCrc64: '888' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'query-upload-network-1',
      parts: [{ partNumber: 1, size: 4, etag: `"${md5('query-net-0')}"` }],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedOssChunk(sessionId, 0, { chunkSize: 4, checksum: md5('query-net-0') });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    const chunksBefore = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });

    const scenarios: Array<{
      name: string;
      failure: OssFakeFailure;
      retryable: boolean;
      expectedOssCode?: string;
    }> = [
      {
        name: 'timeout',
        failure: { kind: 'timeout', message: 'Request timed out' },
        retryable: true,
      },
      {
        name: 'network',
        failure: { kind: 'network', code: 'ECONNRESET' },
        retryable: true,
      },
      {
        name: 'oss-503',
        failure: { kind: 'oss-error', code: 'ServiceUnavailable', requestId: 'query-net-503' },
        retryable: true,
        expectedOssCode: 'ServiceUnavailable',
      },
      {
        name: 'oss-403',
        failure: { kind: 'oss-error', code: 'AccessDenied', requestId: 'query-net-403' },
        retryable: false,
        expectedOssCode: 'AccessDenied',
      },
    ];

    for (const scenario of scenarios) {
      ossFake.clearFailures();
      ossFake.failNext('listParts', scenario.failure);
      const res = await querySession(cookie, sessionId);
      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({
        code: 'OSS_UPLOAD_FAILED',
        details: {
          reason: 'oss_reconcile_failed',
          retryable: scenario.retryable,
          ...(scenario.expectedOssCode ? { ossCode: scenario.expectedOssCode } : {}),
        },
      });
      expect(res.body).not.toHaveProperty('uploadedChunks');
      expect(res.body).not.toHaveProperty('missingChunks');
      expect(res.body).not.toHaveProperty('sessionId');
      expect(res.body).not.toHaveProperty('oss');
      const responseJson = JSON.stringify(res.body);
      expect(responseJson).not.toContain(objectKey);
      expect(responseJson).not.toContain(uploadId);
      expectNoCredentialLeaks(responseJson);

      // 对账失败不改会话与分片记录，也不触发凭证/重建/取消操作。
      expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
        sessionBefore,
      );
      expect(
        await prisma.uploadChunk.findMany({
          where: { sessionId },
          orderBy: { chunkIndex: 'asc' },
        }),
      ).toEqual(chunksBefore);
      expect(await prisma.uploadSession.count()).toBe(1);
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls.every((call) => call.operation === 'listParts')).toBe(true);
    }

    // 故障恢复后重试查询成功，返回真实已完成/缺失分片。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const retried = await querySession(cookie, sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'ACTIVE',
      uploadedChunks: [0],
      missingChunks: [1],
    });
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
    expect(stsFake.calls).toHaveLength(0);
    const logs = serializedLogs();
    expectNoCredentialLeaks(logs);
  });

  it('对账期间会话状态变化（session_changed）：返回 409 CONFLICT，不写回分片', async () => {
    const { userId, cookie } = await setupUser('query_oss_session_changed');
    const body = metadata('查询会话变化.pdf', 8, { fileCrc64: '999' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'query-upload-changed-1',
      parts: [
        { partNumber: 1, size: 4, etag: `"${md5('query-changed-0')}"` },
        { partNumber: 2, size: 4, etag: `"${md5('query-changed-1')}"` },
      ],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedOssChunk(sessionId, 0, { chunkSize: 4, checksum: md5('query-changed-0') });

    const originalListParts = ossFake.listParts.bind(ossFake);
    const spy = jest
      .spyOn(ossFake, 'listParts')
      .mockImplementationOnce(async (input): Promise<OssListPartsResult> => {
        await prisma.uploadSession.update({
          where: { id: sessionId },
          data: { status: 'CANCELED' },
        });
        return originalListParts(input);
      });

    let res;
    try {
      res = await querySession(cookie, sessionId);
    } finally {
      spy.mockRestore();
    }
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'CONFLICT' });
    expect(res.body).not.toHaveProperty('uploadedChunks');
    expect(res.body).not.toHaveProperty('missingChunks');
    expect(res.body).not.toHaveProperty('sessionId');
    expect(res.body).not.toHaveProperty('oss');
    expectNoCredentialLeaks(JSON.stringify(res.body));
    expect(stsFake.calls).toHaveLength(0);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('CANCELED');
    expect(session.ossUploadId).toBe(uploadId);
    expect(session.ossObjectKey).toBe(objectKey);
    expect(
      await prisma.uploadChunk.findMany({
        where: { sessionId },
        orderBy: { chunkIndex: 'asc' },
      }),
    ).toHaveLength(1);

    // 状态已变为 CANCELED 后再次查询：非 ACTIVE 不再调用 ListParts，返回空分片与状态。
    ossFake.resetCalls();
    const after = await querySession(cookie, sessionId);
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'CANCELED',
      uploadedChunks: [],
      missingChunks: [],
    });
    expect(ossFake.calls).toHaveLength(0);
  });

  it('非 ACTIVE OSS 会话（MERGING/COMPLETED/CANCELED/EXPIRED/FAILED）：不调用 ListParts，返回空分片与状态', async () => {
    const { userId, cookie } = await setupUser('query_oss_inactive');
    const statuses = ['MERGING', 'COMPLETED', 'CANCELED', 'EXPIRED', 'FAILED'] as const;
    for (const status of statuses) {
      const body = metadata(`非活跃-${status}.pdf`, 8, { fileCrc64: String(status.length) });
      const objectKey = makeObjectKey();
      const { sessionId, expiresAt } = await seedOssSession(userId, {
        fingerprint: body.fingerprint,
        fileName: body.fileName,
        totalSize: body.totalSize,
        chunkSize: 4,
        fileHash: body.fileHash,
        fileCrc64: body.fileCrc64,
        ossUploadId: `query-inactive-${status}`,
        ossObjectKey: objectKey,
        status,
      });
      await seedOssChunk(sessionId, 0, { chunkSize: 4, checksum: md5(`inactive-${status}`) });

      const res = await querySession(cookie, sessionId);
      expect(res.status).toBe(200);
      const response = res.body as UploadSessionQueryResult;
      expect(response).toMatchObject({
        sessionId,
        storageType: 'OSS',
        status,
        originalName: body.fileName,
        totalSize: 8,
        chunkSize: 4,
        totalChunks: 2,
        fileHash: body.fileHash,
        uploadedChunks: [],
        missingChunks: [],
        expiresAt: expiresAt.toISOString(),
      });
      expectSafeSessionResponse(response, {
        objectKey,
        uploadId: `query-inactive-${status}`,
      });
      expect(ossFake.calls).toHaveLength(0);
      expect(stsFake.calls).toHaveLength(0);
      // 非 ACTIVE 查询不应清理或改动分片记录。
      expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
    }
  });

  it('归属与认证：非本人/不存在 404，未登录 401，且鉴权失败不访问 OSS', async () => {
    const owner = await setupUser('query_owner');
    const other = await setupUser('query_other');
    const body = metadata('归属校验.pdf', 8, { fileCrc64: '111' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'query-upload-owner-1',
      parts: [{ partNumber: 1, size: 4, etag: `"${md5('owner-0')}"` }],
    });
    const { sessionId } = await seedOssSession(owner.userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });

    const cross = await querySession(other.cookie, sessionId);
    expect(cross.status).toBe(404);
    expect(cross.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });
    expect(ossFake.calls).toHaveLength(0);

    const notFoundRes = await querySession(owner.cookie, '00000000-0000-4000-8000-000000000000');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });
    expect(ossFake.calls).toHaveLength(0);

    const anonymous = await request(app.getHttpServer()).get(`/api/uploads/${sessionId}`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(ossFake.calls).toHaveLength(0);

    const owned = await querySession(owner.cookie, sessionId);
    expect(owned.status).toBe(200);
    expect(owned.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'ACTIVE',
      uploadedChunks: [0],
      missingChunks: [1],
    });
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
  });

  it('OSS 配置不可用：查询 ACTIVE 多分片会话返回 503 STORAGE_NOT_CONFIGURED，不调用 ListParts', async () => {
    const { userId, cookie } = await setupUser('query_oss_missing_config', missingConfigApp);
    const body = metadata('配置缺失.pdf', 8, { fileCrc64: '222' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'query-upload-missing-config',
      parts: [{ partNumber: 1, size: 4, etag: `"${md5('missing-config-0')}"` }],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    const res = await querySession(cookie, sessionId, missingConfigApp);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      code: 'STORAGE_NOT_CONFIGURED',
      message: expect.stringContaining('OSS') as string,
    });
    expect(res.body).not.toHaveProperty('uploadedChunks');
    expect(res.body).not.toHaveProperty('missingChunks');
    expect(res.body).not.toHaveProperty('sessionId');
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      sessionBefore,
    );
  });
});
