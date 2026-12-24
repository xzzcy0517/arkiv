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
import { calculateTotalChunks, getExpectedChunkSize } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { createOssClientError } from '../storage/oss/oss-client.errors';
import { OSS_CLIENT, type OssCompleteMultipartUploadInput } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakeFailure } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-complete-merge-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCompleteMergePermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'complete-merge-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.completeMergeTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'complete-merge-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'complete-merge-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.complete-merge.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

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
  OSS_STS_DURATION_SECONDS: '1800',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

interface ErrorBody {
  code: string;
  message: string;
  details?: {
    reason?: string;
    storageType?: string;
    retryable?: boolean;
    ossCode?: string;
    requestId?: string;
    missingChunks?: number[];
    unexpectedPartNumbers?: number[];
    [key: string]: unknown;
  };
}

interface SeededOssSession {
  sessionId: string;
  userId: bigint;
  objectKey: string;
  uploadId: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
}

interface SeededPart {
  partNumber: number;
  etag: string;
  size: number;
  content: Buffer;
}

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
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

describe('POST /api/uploads/:sessionId/complete OSS CompleteMultipartUpload 执行与不确定结果处理', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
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
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await app.close();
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

  afterEach(() => {
    // 合并/最终校验/落库全链路不调用 GetObject、不使用浏览器 STS 凭证，所有日志保持脱敏。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function makeObjectKey(sessionId: string): string {
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`;
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
    } = {},
  ): Promise<SeededOssSession> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '合并执行.pdf';
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey = makeObjectKey(sessionId);
    const uploadId = `merge-upload-${randomUUID()}`;
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: fileName,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType: 'OSS',
        fileCrc64: '123456789',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, userId, objectKey, uploadId, totalSize, chunkSize, totalChunks };
  }

  async function seedChunkRecord(
    sessionId: string,
    chunkIndex: number,
    options: { chunkSize: number; checksum: string; etag?: string | null },
  ): Promise<void> {
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize: options.chunkSize,
        checksum: options.checksum,
        etag: options.etag === undefined ? options.checksum : options.etag,
        storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  function expectedSize(session: SeededOssSession, chunkIndex: number): number {
    return getExpectedChunkSize(
      chunkIndex,
      session.totalChunks,
      session.totalSize,
      session.chunkSize,
    );
  }

  async function seedCompleteSession(
    userId: bigint,
    options: { totalSize?: number; chunkSize?: number; fileName?: string } = {},
  ): Promise<{ session: SeededOssSession; parts: SeededPart[] }> {
    const session = await seedOssSession(userId, options);
    const parts: SeededPart[] = [];
    for (let chunkIndex = 0; chunkIndex < session.totalChunks; chunkIndex += 1) {
      const partNumber = chunkIndex + 1;
      const size = expectedSize(session, chunkIndex);
      // DB 中为客户端上报后规范化的 32 位小写 MD5；OSS ListParts 返回带引号的大写原始 ETag。
      const normalized = md5(`merge-part-${session.sessionId}-${chunkIndex}`);
      const rawEtag = `"${normalized.toUpperCase()}"`;
      const content = Buffer.alloc(size, 0x61 + chunkIndex);
      parts.push({ partNumber, etag: rawEtag, size, content });
      await seedChunkRecord(session.sessionId, chunkIndex, {
        chunkSize: size,
        checksum: normalized,
        etag: normalized,
      });
    }
    ossFake.seedMultipartUpload({
      objectKey: session.objectKey,
      uploadId: session.uploadId,
      contentType: 'application/pdf',
      parts,
      hashCrc64Ecma: '123456789',
    });
    return { session, parts };
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  function ossOperations(): string[] {
    return ossFake.calls.map((call) => call.operation);
  }

  function completeCalls() {
    return ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload');
  }

  function headCalls() {
    return ossFake.calls.filter((call) => call.operation === 'headObject');
  }

  async function getSessionRow(sessionId: string) {
    return prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
  }

  async function getChunkIndexes(sessionId: string): Promise<number[]> {
    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    return rows.map((row) => row.chunkIndex);
  }

  function allLogCalls(): unknown[][] {
    return [debugSpy, infoSpy, warnSpy, errorSpy].flatMap((spy) => spy.mock.calls as unknown[][]);
  }

  function logFieldsList(): Array<Record<string, unknown>> {
    return allLogCalls()
      .map((call) => call[0])
      .filter(
        (value): value is Record<string, unknown> =>
          typeof value === 'object' && value !== null && !Array.isArray(value),
      );
  }

  function serializedLogs(): string {
    return allLogCalls()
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
  }

  function expectNoInternalLeak(body: unknown, session: SeededOssSession): void {
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(session.objectKey);
    expect(serialized).not.toContain(session.uploadId);
    expect(serialized).not.toContain(BUCKET);
  }

  it('正常合并：传入服务端 ListParts 升序 Part 列表与原始 ETag，校验通过后落库', async () => {
    const { userId, cookie } = await setupUser('merge_ok');
    // 10 字节 / 4 字节分片 => 3 片（4,4,2）。
    const { session, parts } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });

    // 故意反转 ListParts 返回顺序，验证服务端按 PartNumber 升序整理后再提交 Complete。
    const originalListParts = ossFake.listParts.bind(ossFake);
    const listPartsSpy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
      const listed = await originalListParts(input);
      return { ...listed, parts: [...listed.parts].reverse() };
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body).toMatchObject({
        originalName: '合并执行.pdf',
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: 10,
        storageType: 'OSS',
        uploaderId: userId.toString(),
        uploaderUsername: 'merge_ok',
      });
      expectNoInternalLeak(res.body, session);

      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
      const completeCall = completeCalls()[0];
      expect(completeCall).toMatchObject({
        operation: 'completeMultipartUpload',
        objectKey: session.objectKey,
        uploadId: session.uploadId,
      });
      const completeInput = completeCall?.input as OssCompleteMultipartUploadInput;
      expect(completeInput.parts).toEqual(
        parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })),
      );
      // 来自 ListParts 的原始 ETag（带引号、大写），而非 DB/客户端上报的规范化小写值。
      expect(completeInput.parts.map((part) => part.etag)).toEqual(parts.map((part) => part.etag));
      expect(completeInput.parts.map((part) => part.partNumber)).toEqual([1, 2, 3]);

      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(ossFake.getStoredObjectContent(session.objectKey)?.length).toBe(10);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedFileId).not.toBeNull();
      expect(await prisma.file.count()).toBe(1);
      expect(await getChunkIndexes(session.sessionId)).toEqual([]);
      const fileRow = await prisma.file.findFirstOrThrow();
      expect(fileRow).toMatchObject({
        originalName: '合并执行.pdf',
        storageType: 'OSS',
        storageKey: session.objectKey,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        uploaderId: userId,
        uploaderUsername: 'merge_ok',
        fingerprint: sha256(`fingerprint:${session.sessionId}`),
        fileHash: sha256(`file:${session.sessionId}`),
      });
      expect(fileRow.size).toBe(BigInt(10));
      expect(row.completedFileId).toBe(fileRow.id);
      expect(stsFake.calls).toHaveLength(0);

      const mergedLog = logFieldsList().find(
        (fields) =>
          fields.operation === 'completeOssMultipartUpload' && fields.outcome === 'merged',
      );
      expect(mergedLog).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
      });
      expect(mergedLog?.requestId).toEqual(expect.stringMatching(/^fake-request-/));
      expect(mergedLog).toMatchObject({ partsCount: 3, attempt: 1 });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listPartsSpy.mockRestore();
    }
  });

  it('Complete 超时但对象已存在：经 HeadObject 确认后视为成功，不再重复合并', async () => {
    const { userId, cookie } = await setupUser('merge_timeout_existing');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });

    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    let completeCallCount = 0;
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        completeCallCount += 1;
        const result = await originalComplete(input);
        if (completeCallCount === 1) {
          // 模拟 OSS 已完成合并并生成对象，但响应超时丢失。
          const timeoutError = Object.assign(new Error('Request timed out'), {
            requestId: 'req-complete-timeout-existing',
          });
          throw createOssClientError('completeMultipartUpload', timeoutError, {
            retryable: true,
          });
        }
        return result;
      });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body).toMatchObject({
        originalName: '合并执行.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'merge_timeout_existing',
      });
      expectNoInternalLeak(body, session);
      expect(completeCallCount).toBe(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedFileId).not.toBeNull();
      expect(await prisma.file.count()).toBe(1);
      expect(await getChunkIndexes(session.sessionId)).toEqual([]);

      const fields = logFieldsList();
      const uncertainLog = fields.find(
        (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'uncertain',
      );
      expect(uncertainLog).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        requestId: 'req-complete-timeout-existing',
        retryable: true,
      });
      const objectExistsLog = fields.find(
        (item) =>
          item.operation === 'completeOssMultipartUpload' && item.outcome === 'object_exists',
      );
      expect(objectExistsLog).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
      });
      expect(objectExistsLog?.requestId).toEqual(expect.stringMatching(/^fake-request-/));
      expectNoCredentialLeaks(serializedLogs());

      // 再次 complete：会话已完成，幂等返回同一文件，不再访问 OSS 或重复合并。
      const retry = await completeRequest(cookie, session.sessionId);
      expect(retry.status).toBe(200);
      expect((retry.body as { id: string }).id).toBe((body as { id: string }).id);
      expect(completeCallCount).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(await prisma.file.count()).toBe(1);
      expect(await getChunkIndexes(session.sessionId)).toEqual([]);
    } finally {
      completeSpy.mockRestore();
    }
  });

  it('Complete 超时且对象不存在：HeadObject 确认后重试一次合并成功', async () => {
    const { userId, cookie } = await setupUser('merge_timeout_retry');
    const { session, parts } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'RequestTimeout',
      requestId: 'req-complete-timeout-once',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '合并执行.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'merge_timeout_retry',
    });
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'completeMultipartUpload',
      'headObject',
    ]);
    expect(completeCalls()).toHaveLength(2);
    expect(headCalls()).toHaveLength(2);
    const completeInput = completeCalls()[1]?.input as OssCompleteMultipartUploadInput;
    expect(completeInput.parts).toEqual(
      parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })),
    );
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(await getChunkIndexes(session.sessionId)).toEqual([]);

    const fields = logFieldsList();
    expect(
      fields.find(
        (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'uncertain',
      ),
    ).toMatchObject({ requestId: 'req-complete-timeout-once', retryable: true });
    expect(
      fields.find(
        (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'retry',
      ),
    ).toMatchObject({ requestId: 'req-complete-timeout-once', attempt: 1, nextAttempt: 2 });
    expect(
      fields.find(
        (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'merged',
      ),
    ).toMatchObject({ attempt: 2, maxAttempts: 2, partsCount: 3 });
  });

  it('Complete 返回 NoSuchUpload 但对象已存在：视为成功路径，不重复合并', async () => {
    const { userId, cookie } = await setupUser('merge_nsu_existing');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });

    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    let completeCallCount = 0;
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        completeCallCount += 1;
        // 模拟合并已完成（对象已生成、uploadId 失效）但响应返回 NoSuchUpload。
        await originalComplete(input);
        const noSuchUpload = Object.assign(
          new Error('NoSuchUpload: The specified upload does not exist.'),
          { code: 'NoSuchUpload', requestId: 'req-complete-nsu-existing', status: 404 },
        );
        throw createOssClientError('completeMultipartUpload', noSuchUpload);
      });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body).toMatchObject({
        originalName: '合并执行.pdf',
        size: 8,
        storageType: 'OSS',
        uploaderUsername: 'merge_nsu_existing',
      });
      expectNoInternalLeak(body, session);
      expect(completeCallCount).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedFileId).not.toBeNull();
      expect(await prisma.file.count()).toBe(1);
      expect(await getChunkIndexes(session.sessionId)).toEqual([]);

      const fields = logFieldsList();
      expect(
        fields.find(
          (item) =>
            item.operation === 'completeOssMultipartUpload' &&
            item.outcome === 'no_such_upload_check',
        ),
      ).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        requestId: 'req-complete-nsu-existing',
        ossCode: 'NoSuchUpload',
      });
      expect(
        fields.find(
          (item) =>
            item.operation === 'completeOssMultipartUpload' && item.outcome === 'object_exists',
        ),
      ).toBeDefined();
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      completeSpy.mockRestore();
    }
  });

  it('Complete 返回 NoSuchUpload 且对象不存在：按 4.4.3 约定返回 410 SESSION_EXPIRED 并保留分片记录', async () => {
    const { userId, cookie } = await setupUser('merge_nsu_missing');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'NoSuchUpload',
      requestId: 'req-complete-nsu-missing',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(410);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'SESSION_EXPIRED',
      details: { reason: 'no_such_upload' },
    });
    expectNoInternalLeak(body, session);
    expect(completeCalls()).toHaveLength(1);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(headCalls()).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('ACTIVE');
    expect(row.completedFileId).toBeNull();
    expect(row.ossUploadId).toBe(session.uploadId);
    expect(row.ossObjectKey).toBe(session.objectKey);
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);

    const fields = logFieldsList();
    expect(
      fields.find(
        (item) =>
          item.operation === 'completeOssMultipartUpload' &&
          item.outcome === 'no_such_upload_check',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      requestId: 'req-complete-nsu-missing',
      ossCode: 'NoSuchUpload',
    });
    expect(
      fields.find(
        (item) =>
          item.operation === 'completeOssMultipartUpload' && item.outcome === 'no_such_upload',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      requestId: 'req-complete-nsu-missing',
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('Complete 返回 InvalidPart 且分片已被清理：重新对账返回 UPLOAD_INCOMPLETE 与缺失列表', async () => {
    const { userId, cookie } = await setupUser('merge_invalid_part_missing');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });

    const originalListParts = ossFake.listParts.bind(ossFake);
    let listPartsCallCount = 0;
    const listPartsSpy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
      listPartsCallCount += 1;
      const listed = await originalListParts(input);
      if (listPartsCallCount === 1) {
        return listed;
      }
      // Complete 前分片 2（chunkIndex 1）已被清理，重新对账时只返回剩余分片。
      return {
        ...listed,
        parts: listed.parts.filter((part) => part.partNumber !== 2),
      };
    });
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'InvalidPart',
      requestId: 'req-invalid-part-missing',
    });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(409);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'UPLOAD_INCOMPLETE',
        details: { missingChunks: [1] },
      });
      expectNoInternalLeak(body, session);
      expect(listPartsCallCount).toBe(2);
      expect(completeCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'listParts']);
      expect(ossFake.hasObject(session.objectKey)).toBe(false);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('ACTIVE');
      expect(row.completedFileId).toBeNull();
      expect(await prisma.file.count()).toBe(0);
      // 缺失分片的失效 DB 记录被清理，其余分片记录保留供补传。
      expect(await getChunkIndexes(session.sessionId)).toEqual([0, 2]);

      const invalidPartLog = logFieldsList().find(
        (item) =>
          item.operation === 'completeOssMultipartUpload' && item.outcome === 'invalid_part',
      );
      expect(invalidPartLog).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        requestId: 'req-invalid-part-missing',
        ossCode: 'InvalidPart',
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listPartsSpy.mockRestore();
    }
  });

  it('Complete 返回 InvalidPart 但分片均完整：返回不可重试 OSS_COMPLETE_FAILED 且不自动重试', async () => {
    const { userId, cookie } = await setupUser('merge_invalid_part_complete');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'InvalidPart',
      requestId: 'req-invalid-part-complete',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'complete_invalid_part',
        retryable: false,
        storageType: 'OSS',
        ossCode: 'InvalidPart',
        requestId: 'req-invalid-part-complete',
      },
    });
    expectNoInternalLeak(body, session);
    expect(completeCalls()).toHaveLength(1);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'listParts']);
    expect(headCalls()).toHaveLength(0);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('ACTIVE');
    expect(row.completedFileId).toBeNull();
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);
  });

  it('可重试失败（超时/网络/5xx）：HeadObject 确认不存在后有限重试，仍失败回退 ACTIVE 并返回可重试 OSS_COMPLETE_FAILED', async () => {
    const { userId, cookie } = await setupUser('merge_retryable');
    const scenarios: Array<{
      name: string;
      failure: OssFakeFailure;
      ossCode?: string;
      requestId?: string;
    }> = [
      {
        name: 'client-timeout',
        failure: { kind: 'timeout' },
      },
      {
        name: 'network',
        failure: { kind: 'network', code: 'ECONNRESET' },
      },
      {
        name: 'oss-503',
        failure: {
          kind: 'oss-error',
          code: 'ServiceUnavailable',
          requestId: 'req-merge-503',
        },
        ossCode: 'ServiceUnavailable',
        requestId: 'req-merge-503',
      },
      {
        name: 'oss-request-timeout',
        failure: {
          kind: 'oss-error',
          code: 'RequestTimeout',
          requestId: 'req-merge-timeout',
        },
        ossCode: 'RequestTimeout',
        requestId: 'req-merge-timeout',
      },
    ];

    let lastSession: SeededOssSession | undefined;
    for (const scenario of scenarios) {
      ossFake.reset();
      const { session } = await seedCompleteSession(userId, {
        totalSize: 10,
        chunkSize: 4,
        fileName: `重试-${scenario.name}.pdf`,
      });
      lastSession = session;
      ossFake.setFailure('completeMultipartUpload', scenario.failure);

      const res = await completeRequest(cookie, session.sessionId);
      expect({ scenario: scenario.name, status: res.status }).toEqual({
        scenario: scenario.name,
        status: 502,
      });
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'OSS_COMPLETE_FAILED',
        details: {
          reason: 'complete_failed',
          retryable: true,
          storageType: 'OSS',
        },
      });
      if (scenario.ossCode) {
        expect(body.details?.ossCode).toBe(scenario.ossCode);
      }
      if (scenario.requestId) {
        expect(body.details?.requestId).toBe(scenario.requestId);
      }
      expectNoInternalLeak(body, session);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('ACTIVE');
      expect(row.completedFileId).toBeNull();
      expect(row.ossUploadId).toBe(session.uploadId);
      expect(row.ossObjectKey).toBe(session.objectKey);
      expect(await prisma.file.count()).toBe(0);
      expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1, 2]);

      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'completeMultipartUpload',
        'headObject',
      ]);
      expect(completeCalls()).toHaveLength(2);
      expect(headCalls()).toHaveLength(2);
      expect(ossFake.hasObject(session.objectKey)).toBe(false);

      const failureLog = logFieldsList().find(
        (item) =>
          item.operation === 'completeOssMultipartUpload' &&
          item.outcome === 'failure' &&
          item.sessionId === session.sessionId,
      );
      expect(failureLog).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        retryable: true,
      });
      if (scenario.requestId) {
        expect(failureLog?.requestId).toBe(scenario.requestId);
      }
      expectNoCredentialLeaks(serializedLogs());
    }

    // 故障恢复后使用同一会话重试：分片仍在、uploadId 仍有效，可完成合并、校验并落库。
    const session = lastSession as SeededOssSession;
    ossFake.clearFailures();
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '重试-oss-request-timeout.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'merge_retryable',
    });
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(completeCalls()).toHaveLength(3);
    expect(headCalls()).toHaveLength(3);
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(await getChunkIndexes(session.sessionId)).toEqual([]);
  });

  it('不可重试的 Complete 失败（AccessDenied）：不重试、不调用 HeadObject，回退 ACTIVE', async () => {
    const { userId, cookie } = await setupUser('merge_non_retryable');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'AccessDenied',
      retryable: false,
      requestId: 'req-merge-denied',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'complete_failed',
        retryable: false,
        storageType: 'OSS',
        ossCode: 'AccessDenied',
        requestId: 'req-merge-denied',
      },
    });
    expectNoInternalLeak(body, session);
    expect(completeCalls()).toHaveLength(1);
    expect(headCalls()).toHaveLength(0);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload']);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);
  });

  it('Complete 结果不确定且 HeadObject 检查失败：返回 OSS_COMPLETE_FAILED 并回退 ACTIVE', async () => {
    const { userId, cookie } = await setupUser('merge_head_fail');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    ossFake.failNext('completeMultipartUpload', { kind: 'timeout', times: 2 });
    ossFake.setFailure('headObject', {
      kind: 'oss-error',
      code: 'RequestTimeout',
      requestId: 'req-merge-head-timeout',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'head_object_failed',
        retryable: true,
        storageType: 'OSS',
        ossCode: 'RequestTimeout',
        requestId: 'req-merge-head-timeout',
      },
    });
    expectNoInternalLeak(body, session);
    expect(completeCalls()).toHaveLength(1);
    expect(headCalls()).toHaveLength(1);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);

    const headFailedLog = logFieldsList().find(
      (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'head_failed',
    );
    expect(headFailedLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      requestId: 'req-merge-head-timeout',
      retryable: true,
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('合并日志包含 storageType/sessionId/objectKey/requestId 且凭证与签名脱敏', async () => {
    const { userId, cookie } = await setupUser('merge_log_redaction');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    const sensitiveMessage = [
      `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
      `SecurityToken=${TEMP_SECURITY_TOKEN}`,
      'Signature=signature-leak-marker',
      'Authorization: OSS authorization-leak-marker',
      'x-oss-security-token=security-token-value-leak-marker',
    ].join(' ');
    ossFake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'InternalError',
      message: sensitiveMessage,
      requestId: 'req-merge-log-redact',
      times: 2,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'complete_failed',
        retryable: true,
        storageType: 'OSS',
        ossCode: 'InternalError',
        requestId: 'req-merge-log-redact',
      },
    });

    const mergeFailureLog = logFieldsList().find(
      (item) =>
        item.operation === 'completeOssMultipartUpload' &&
        item.outcome === 'failure' &&
        item.sessionId === session.sessionId,
    );
    expect(mergeFailureLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      requestId: 'req-merge-log-redact',
      retryable: true,
      operation: 'completeOssMultipartUpload',
      outcome: 'failure',
    });

    const logText = serializedLogs();
    expectNoCredentialLeaks(logText);
    for (const marker of [
      'signature-leak-marker',
      'authorization-leak-marker',
      'security-token-value-leak-marker',
      'complete-merge-permanent-secret-marker',
      'complete-merge-temp-secret-marker',
    ]) {
      expect(logText).not.toContain(marker);
      expect(JSON.stringify(body)).not.toContain(marker);
    }
  });

  it('并发 complete：Complete 调用期间其他请求 409 UPLOAD_IN_PROGRESS，完成后幂等且不重复合并', async () => {
    const { userId, cookie } = await setupUser('merge_concurrent');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });

    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    let releaseComplete!: () => void;
    const completeGate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    let signalCompleteStarted!: () => void;
    const completeStarted = new Promise<void>((resolve) => {
      signalCompleteStarted = resolve;
    });
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        signalCompleteStarted();
        await completeGate;
        return originalComplete(input);
      });

    try {
      const firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await completeStarted;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      releaseComplete();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({
        originalName: '合并执行.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'merge_concurrent',
      });
      const completedRow = await getSessionRow(session.sessionId);
      expect(completedRow.status).toBe('COMPLETED');
      expect(completedRow.completedFileId).not.toBeNull();
      expect(await prisma.file.count()).toBe(1);
      expect(await getChunkIndexes(session.sessionId)).toEqual([]);
      expect(completeCalls()).toHaveLength(1);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);

      // 后续重试幂等返回同一文件，不再访问 OSS 或重复合并。
      const retry = await completeRequest(cookie, session.sessionId);
      expect(retry.status).toBe(200);
      expect((retry.body as { id: string }).id).toBe((first.body as { id: string }).id);
      expect(completeCalls()).toHaveLength(1);
      expect(headCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    } finally {
      releaseComplete();
      completeSpy.mockRestore();
    }
  });
});
