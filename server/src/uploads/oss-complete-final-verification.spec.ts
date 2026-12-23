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
import { OSS_CLIENT, type OssHeadObjectResult } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-final-verification-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tFinalVerifyPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'final-verify-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.finalVerifyTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'final-verify-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'final-verify-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.final-verify.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
/** 超过 Number.MAX_SAFE_INTEGER 的无符号 64 位 CRC64，验证 BigInt/字符串比较避免精度丢失。 */
const CRC64_HIGH = '18446744073709551614';
const CRC64_OTHER = '18446744073709551615';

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

const COMPLETE_RESULT_KEYS = [
  'category',
  'createdAt',
  'extension',
  'id',
  'mimeType',
  'originalName',
  'size',
  'storageType',
  'uploadedAt',
  'uploaderId',
  'uploaderUsername',
];

interface ErrorBody {
  code: string;
  message: string;
  details?: {
    reason?: string;
    storageType?: string;
    retryable?: boolean;
    ossCode?: string;
    requestId?: string;
    [key: string]: unknown;
  };
}

interface SeededOssSession {
  sessionId: string;
  userId: bigint;
  fileName: string;
  objectKey: string;
  uploadId: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  fingerprint: string;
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

describe('POST /api/uploads/:sessionId/complete OSS 最终对象校验（大小、MIME、CRC64）', () => {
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
    // 最终校验绝不回读对象内容计算 SHA-256，也不使用浏览器 STS 凭证。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function makeObjectKey(sessionId: string, fileName: string): string {
    const extension = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')) : '';
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension.toLowerCase()}`;
  }

  async function seedCompleteSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
      fileCrc64?: string | null;
      hashCrc64Ecma?: string | null;
      contentType?: string;
    } = {},
  ): Promise<{ session: SeededOssSession; parts: SeededPart[] }> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '最终校验.pdf';
    const totalSize = options.totalSize ?? 10;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey = makeObjectKey(sessionId, fileName);
    const uploadId = `final-verify-upload-${randomUUID()}`;
    const fileCrc64 = options.fileCrc64 === undefined ? CRC64_HIGH : options.fileCrc64;
    const fileHash = sha256(`client-only-file-hash:${sessionId}`);
    const fingerprint = sha256(`client-only-fingerprint:${sessionId}`);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint,
        originalName: fileName,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash,
        storageType: 'OSS',
        fileCrc64,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });

    const parts: SeededPart[] = [];
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const partNumber = chunkIndex + 1;
      const size = getExpectedChunkSize(chunkIndex, totalChunks, totalSize, chunkSize);
      const content = Buffer.alloc(size, 0x61 + chunkIndex);
      const normalizedEtag = md5(content);
      const rawEtag = `"${normalizedEtag.toUpperCase()}"`;
      parts.push({ partNumber, etag: rawEtag, size, content });
      await prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex,
          chunkSize: size,
          checksum: normalizedEtag,
          etag: normalizedEtag,
          storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
        },
      });
    }
    const uploadHash =
      options.hashCrc64Ecma === undefined
        ? fileCrc64 === null
          ? CRC64_HIGH
          : fileCrc64
        : options.hashCrc64Ecma;
    ossFake.seedMultipartUpload({
      objectKey,
      uploadId,
      contentType: options.contentType ?? 'application/pdf',
      parts,
      ...(uploadHash !== null ? { hashCrc64Ecma: uploadHash } : {}),
    });

    return {
      session: {
        sessionId,
        userId,
        fileName,
        objectKey,
        uploadId,
        totalSize,
        chunkSize,
        totalChunks,
        fileHash,
        fingerprint,
      },
      parts,
    };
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
    if (typeof body === 'object' && body !== null) {
      for (const forbidden of [
        'storageKey',
        'objectKey',
        'ossObjectKey',
        'ossUploadId',
        'ossBucket',
        'uploadId',
      ]) {
        expect(body).not.toHaveProperty(forbidden);
      }
    }
  }

  it('大小与 CRC64 一致且 Content-Type 正确：校验通过落库，保留客户端 SHA-256 且不调用 GetObject', async () => {
    const { userId, cookie } = await setupUser('final_ok');
    const { session, parts } = await seedCompleteSession(userId, {
      fileName: '最终校验.pdf',
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_HIGH,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(COMPLETE_RESULT_KEYS);
    expect(body).toMatchObject({
      originalName: '最终校验.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 10,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'final_ok',
    });
    expectNoInternalLeak(res.body, session);

    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(completeCalls()).toHaveLength(1);
    expect(headCalls()).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey)).toEqual(
      Buffer.concat(parts.map((part) => part.content)),
    );

    const fileRow = await prisma.file.findFirstOrThrow();
    expect(fileRow).toMatchObject({
      originalName: '最终校验.pdf',
      storageType: 'OSS',
      storageKey: session.objectKey,
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      uploaderId: userId,
      uploaderUsername: 'final_ok',
      // 客户端 SHA-256/指纹原样落库，服务端未回读对象重新计算。
      fingerprint: session.fingerprint,
      fileHash: session.fileHash,
    });
    expect(fileRow.fileHash).not.toBe(sha256(Buffer.concat(parts.map((part) => part.content))));
    expect(fileRow.size).toBe(BigInt(10));

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).toBe(fileRow.id);
    expect(row.ossObjectKey).toBe(session.objectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    const completedLog = logFieldsList().find(
      (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'completed',
    );
    expect(completedLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      fileId: fileRow.id.toString(),
      totalSize: 10,
      totalChunks: 3,
      contentType: 'application/pdf',
    });
    expect(completedLog?.requestId).toEqual(expect.stringMatching(/^fake-request-/));

    // 重复 complete：幂等返回同一文件，不再访问 OSS 或重复合并。
    const callsAfterFirst = ossFake.calls.length;
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect((retry.body as { id: string }).id).toBe(body.id);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(1);
  });

  it('Content-Type 与扩展名映射不一致：记录告警并继续，落库 MIME 以扩展名映射为准', async () => {
    const { userId, cookie } = await setupUser('final_ct_mismatch');
    const { session } = await seedCompleteSession(userId, {
      fileName: '报告.PDF',
      contentType: 'application/octet-stream',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '报告.PDF',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 10,
      storageType: 'OSS',
    });
    expectNoInternalLeak(res.body, session);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(1);
    const fileRow = await prisma.file.findFirstOrThrow();
    expect(fileRow.mimeType).toBe('application/pdf');
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');

    const warnLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'finalizeOssObject' && fields.outcome === 'content_type_mismatch',
    );
    expect(warnLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      expectedContentType: 'application/pdf',
      actualContentType: 'application/octet-stream',
    });
  });

  it('Content-Type 缺失：记录告警并继续，落库 MIME 以扩展名映射为准', async () => {
    const { userId, cookie } = await setupUser('final_ct_missing');
    const { session } = await seedCompleteSession(userId, {
      fileName: '无类型.pdf',
      contentType: '',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '无类型.pdf',
      mimeType: 'application/pdf',
      storageType: 'OSS',
    });
    const fileRow = await prisma.file.findFirstOrThrow();
    expect(fileRow.mimeType).toBe('application/pdf');
    const warnLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'finalizeOssObject' && fields.outcome === 'content_type_missing',
    );
    expect(warnLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      expectedContentType: 'application/pdf',
    });
  });

  it('HeadObject Content-Length 与 totalSize 不一致：422 FILE_HASH_MISMATCH（reason=size），无 files、清理异常对象并标记 FAILED', async () => {
    const { userId, cookie } = await setupUser('final_size_mismatch');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      const head = await originalHead(input);
      return head
        ? { ...head, contentLength: head.contentLength + 1, requestId: 'final-size-req-1' }
        : head;
    });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(422);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'FILE_HASH_MISMATCH',
        details: { reason: 'size' },
      });
      expectNoInternalLeak(body, session);

      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'deleteObject',
      ]);
      expect(ossFake.hasObject(session.objectKey)).toBe(false);
      expect(await prisma.file.count()).toBe(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('FAILED');
      expect(row.completedFileId).toBeNull();

      const log = logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'size_mismatch',
      );
      expect(log).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        expectedSize: 10,
        actualSize: 11,
        requestId: 'final-size-req-1',
      });
    } finally {
      headSpy.mockRestore();
    }
  });

  it('CRC64 不一致：422 FILE_HASH_MISMATCH（reason=crc64），无 files、清理异常对象并标记 FAILED', async () => {
    const { userId, cookie } = await setupUser('final_crc_mismatch');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_OTHER,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64' },
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('FAILED');
    expect(row.completedFileId).toBeNull();
    const warnLog = logFieldsList().find(
      (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'crc64_mismatch',
    );
    expect(warnLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
    });
  });

  it('会话缺少 fileCrc64：严格校验 422 FILE_HASH_MISMATCH（reason=crc64_expected_missing），无 files 并清理对象', async () => {
    const { userId, cookie } = await setupUser('final_crc_expected_missing');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: null,
      hashCrc64Ecma: CRC64_HIGH,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64_expected_missing' },
    });
    expectNoInternalLeak(res.body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('FAILED');
    expect(
      logFieldsList().some(
        (fields) =>
          fields.operation === 'finalizeOssObject' && fields.outcome === 'crc64_expected_missing',
      ),
    ).toBe(true);
  });

  it('OSS 未返回 x-oss-hash-crc64ecma：严格校验 422 FILE_HASH_MISMATCH（reason=crc64_actual_missing），无 files 并清理对象', async () => {
    const { userId, cookie } = await setupUser('final_crc_actual_missing');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: null,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64_actual_missing' },
    });
    expectNoInternalLeak(res.body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('FAILED');
    expect(
      logFieldsList().some(
        (fields) =>
          fields.operation === 'finalizeOssObject' && fields.outcome === 'crc64_actual_missing',
      ),
    ).toBe(true);
  });

  it('CRC64 可取自 CompleteMultipartUpload 响应（HeadObject 未返回时仍通过）', async () => {
    const { userId, cookie } = await setupUser('final_crc_from_complete');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_HIGH,
    });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      const head = await originalHead(input);
      return head ? { ...head, hashCrc64Ecma: undefined } : head;
    });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ size: 10, storageType: 'OSS' });
      expect(await prisma.file.count()).toBe(1);
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    } finally {
      headSpy.mockRestore();
    }
  });

  it('CRC64 可取自 HeadObject（CompleteMultipartUpload 响应未返回时仍通过）', async () => {
    const { userId, cookie } = await setupUser('final_crc_from_head');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_HIGH,
    });
    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        const result = await originalComplete(input);
        return { ...result, hashCrc64Ecma: undefined };
      });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ size: 10, storageType: 'OSS' });
      expect(await prisma.file.count()).toBe(1);
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    } finally {
      completeSpy.mockRestore();
    }
  });

  it('合并后对象缺失：502 OSS_COMPLETE_FAILED（reason=object_missing），无 files、清理并标记 FAILED', async () => {
    const { userId, cookie } = await setupUser('final_object_missing');
    const { session } = await seedCompleteSession(userId);
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest
      .spyOn(ossFake, 'headObject')
      .mockImplementation(async (input): Promise<OssHeadObjectResult | null> => {
        await originalHead(input);
        return null;
      });

    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(502);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'OSS_COMPLETE_FAILED',
        details: {
          reason: 'object_missing',
          storageType: 'OSS',
          retryable: true,
        },
      });
      expectNoInternalLeak(body, session);
      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'deleteObject',
      ]);
      expect(ossFake.hasObject(session.objectKey)).toBe(false);
      expect(await prisma.file.count()).toBe(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('FAILED');
      expect(row.completedFileId).toBeNull();
      expect(
        logFieldsList().some(
          (fields) =>
            fields.operation === 'finalizeOssObject' && fields.outcome === 'object_missing',
        ),
      ).toBe(true);
    } finally {
      headSpy.mockRestore();
    }
  });

  it('最终 HeadObject 瞬时失败：保留对象回退 ACTIVE，重试经对象已存在路径完成且不重复合并', async () => {
    const { userId, cookie } = await setupUser('final_head_fail');
    const { session } = await seedCompleteSession(userId);
    ossFake.failNext('headObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      requestId: 'final-head-fail-req-1',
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
        ossCode: 'ServiceUnavailable',
        requestId: 'final-head-fail-req-1',
      },
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
    expect(
      logFieldsList().some(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'head_failed',
      ),
    ).toBe(true);

    // 重试：ListParts 返回 NoSuchUpload → HeadObject 确认对象已存在 → 复用对象校验落库。
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({
      originalName: '最终校验.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'final_head_fail',
    });
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'listParts',
      'headObject',
    ]);
    expect(completeCalls()).toHaveLength(1);
    expect(headCalls()).toHaveLength(2);
    expect(await prisma.file.count()).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
  });

  it('校验失败且 DeleteObject 清理失败：仍返回原校验错误、会话 FAILED，并记录脱敏清理失败日志', async () => {
    const { userId, cookie } = await setupUser('final_cleanup_fail');
    const { session } = await seedCompleteSession(userId, {
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_OTHER,
    });
    ossFake.failNext('deleteObject', {
      kind: 'network',
      code: 'ECONNRESET',
      requestId: 'final-delete-fail-req-1',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64' },
    });
    expectNoInternalLeak(res.body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    // 清理失败时异常对象保留，日志携带 objectKey/requestId 供后续清理，不泄露凭证。
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('FAILED');
    const logs = logFieldsList();
    expect(
      logs.some(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'cleanup_failed',
      ),
    ).toBe(true);
    expect(
      logs.some(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'crc64_mismatch',
      ),
    ).toBe(true);
  });

  it('落库事务失败：保留已合并对象并回退 ACTIVE，重试经对象已存在路径落库且不重复合并', async () => {
    const { userId, cookie } = await setupUser('final_persist_fail');
    const { session } = await seedCompleteSession(userId);
    // 第一次 $transaction 为 4.2 对账写回分片；第二次为落库事务，仅让落库事务失败。
    const originalTx = prisma.$transaction.bind(prisma) as unknown as (
      ...args: unknown[]
    ) => unknown;
    let txCalls = 0;
    const txSpy = jest.spyOn(prisma, '$transaction').mockImplementation(((...args: unknown[]) => {
      txCalls += 1;
      if (txCalls === 2) {
        return Promise.reject(new Error('simulated db transaction error'));
      }
      return originalTx(...args);
    }) as never);

    let res;
    try {
      res = await completeRequest(cookie, session.sessionId);
    } finally {
      txSpy.mockRestore();
    }
    expect(txCalls).toBe(2);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: { reason: 'persist_failed', storageType: 'OSS', retryable: true },
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
    const persistLog = logFieldsList().find(
      (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'persist_failed',
    );
    expect(persistLog).toMatchObject({ keptObject: true, retryable: true });

    // 重试：对象已存在，不重复调用 Complete，仅 ListParts(NoSuchUpload)+HeadObject 后落库。
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({
      originalName: '最终校验.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'final_persist_fail',
    });
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'listParts',
      'headObject',
    ]);
    expect(completeCalls()).toHaveLength(1);
    expect(ossFake.calls.filter((call) => call.operation === 'deleteObject')).toHaveLength(0);
    expect(await prisma.file.count()).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('最终校验期间并发 complete：仅一个完成，其余 409 UPLOAD_IN_PROGRESS，完成后幂等返回同一文件', async () => {
    const { userId, cookie } = await setupUser('final_concurrent');
    const { session } = await seedCompleteSession(userId);
    let releaseHead!: () => void;
    const headGate = new Promise<void>((resolve) => {
      releaseHead = resolve;
    });
    let signalHeadStarted!: () => void;
    const headStarted = new Promise<void>((resolve) => {
      signalHeadStarted = resolve;
    });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      signalHeadStarted();
      await headGate;
      return originalHead(input);
    });

    try {
      const firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await headStarted;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
      expect(ossFake.hasObject(session.objectKey)).toBe(true);

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect(completeCalls()).toHaveLength(1);
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      releaseHead();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      const firstBody = first.body as { id: string };
      expect(firstBody).toMatchObject({ size: 10, storageType: 'OSS' });
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(await prisma.file.count()).toBe(1);
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

      const callsAfterFirst = ossFake.calls.length;
      const third = await completeRequest(cookie, session.sessionId);
      expect(third.status).toBe(200);
      expect((third.body as { id: string }).id).toBe(firstBody.id);
      expect(ossFake.calls.length).toBe(callsAfterFirst);
      expect(await prisma.file.count()).toBe(1);
    } finally {
      releaseHead();
      headSpy.mockRestore();
    }
  });
});
