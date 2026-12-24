import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, UploadSessionStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { extractExtension } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import {
  OSS_CLIENT,
  type OssHeadObjectResult,
  type OssPutObjectInput,
} from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-complete-zero-byte-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCompleteZeroPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'complete-zero-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.completeZeroTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'complete-zero-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'complete-zero-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.complete-zero.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');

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

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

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

interface SeededZeroSession {
  sessionId: string;
  userId: bigint;
  objectKey: string | null;
  fileName: string;
  uploaderUsername: string;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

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

describe('POST /api/uploads/:sessionId/complete OSS 0 字节文件完成', () => {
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

    ossFake = new OssFakeClient({
      bucket: BUCKET,
      putObjectMetadata: (_input, content) => ({
        hashCrc64Ecma: content.length === 0 ? '0' : 'unexpected-non-empty-crc64',
      }),
    });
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
    expectNoCredentialLeaks(serializedLogs());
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

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  async function setStorageMode(mode: 'LOCAL' | 'OSS'): Promise<void> {
    await prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: { key: STORAGE_MODE_SETTING_KEY, value: mode },
      update: { value: mode },
    });
  }

  function makeObjectKey(sessionId: string, fileName: string): string {
    const extension = extractExtension(fileName);
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension ? `.${extension}` : ''}`;
  }

  async function seedZeroByteSession(
    userId: bigint,
    uploaderUsername: string,
    options: {
      fileName?: string;
      fileCrc64?: string | null;
      objectKey?: string | null;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
    } = {},
  ): Promise<SeededZeroSession> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '空文件.pdf';
    const objectKey =
      options.objectKey === undefined ? makeObjectKey(sessionId, fileName) : options.objectKey;
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: fileName,
        totalSize: BigInt(0),
        chunkSize: options.chunkSize ?? 4,
        totalChunks: 0,
        fileHash: EMPTY_SHA256,
        storageType: 'OSS',
        fileCrc64: options.fileCrc64 === undefined ? '0' : options.fileCrc64,
        ossUploadId: null,
        ossObjectKey: objectKey,
        ossBucket: objectKey ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, userId, objectKey, fileName, uploaderUsername };
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  function initBody(fileName: string, content: Buffer, fileCrc64: string) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
    return { fileName, totalSize: content.length, fingerprint, fileHash, fileCrc64 };
  }

  function ossOperations(): string[] {
    return ossFake.calls.map((call) => call.operation);
  }

  function expectNoMultipartCalls(): void {
    for (const operation of [
      'initiateMultipartUpload',
      'listParts',
      'completeMultipartUpload',
      'abortMultipartUpload',
    ]) {
      expect(ossFake.calls.filter((call) => call.operation === operation)).toHaveLength(0);
    }
  }

  function expectNoInternalLeak(body: unknown, objectKey: string | null): void {
    const serialized = JSON.stringify(body);
    if (objectKey) {
      expect(serialized).not.toContain(objectKey);
    }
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

  async function getSessionRow(sessionId: string) {
    return prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
  }

  async function expectSessionActiveAndClean(sessionId: string): Promise<void> {
    const row = await getSessionRow(sessionId);
    expect(row.status).toBe('ACTIVE');
    expect(row.completedFileId).toBeNull();
    expect(row.ossUploadId).toBeNull();
    expect(await prisma.file.count()).toBe(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  }

  it.each([
    {
      label: '文本',
      fileName: '空文件.txt',
      extension: 'txt',
      category: FileCategory.OTHER,
      mimeType: 'text/plain',
      username: 'zero_mime_txt',
    },
    {
      label: 'PDF（大写扩展名）',
      fileName: '空报告.PDF',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      username: 'zero_mime_pdf',
    },
    {
      label: '图片',
      fileName: '空图片.png',
      extension: 'png',
      category: FileCategory.IMAGE,
      mimeType: 'image/png',
      username: 'zero_mime_png',
    },
    {
      label: '视频',
      fileName: '空视频.MP4',
      extension: 'mp4',
      category: FileCategory.VIDEO,
      mimeType: 'video/mp4',
      username: 'zero_mime_video',
    },
    {
      label: '无扩展名',
      fileName: '无扩展名空文件',
      extension: '',
      category: FileCategory.OTHER,
      mimeType: 'application/octet-stream',
      username: 'zero_mime_none',
    },
  ])(
    '0 字节 OSS 会话（$label）complete：PutObject 写空对象并设置正确 Content-Type，不调用 CompleteMultipartUpload，落库大小/MIME/分类正确',
    async (testCase) => {
      const { userId, cookie } = await setupUser(testCase.username);
      const session = await seedZeroByteSession(userId, testCase.username, {
        fileName: testCase.fileName,
      });

      const originalHead = ossFake.headObject.bind(ossFake);
      let headResult: OssHeadObjectResult | null = null;
      const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
        const result = await originalHead(input);
        headResult = result;
        return result;
      });

      try {
        const res = await completeRequest(cookie, session.sessionId);
        expect(res.status).toBe(200);
        const body = res.body as Record<string, unknown>;
        expect(Object.keys(body).sort()).toEqual(COMPLETE_RESULT_KEYS);
        expect(body).toMatchObject({
          originalName: testCase.fileName,
          extension: testCase.extension,
          category: testCase.category,
          mimeType: testCase.mimeType,
          size: 0,
          storageType: 'OSS',
          uploaderId: userId.toString(),
          uploaderUsername: testCase.username,
        });
        expectNoInternalLeak(body, session.objectKey);

        const fileRow = await prisma.file.findFirstOrThrow();
        expect(fileRow).toMatchObject({
          originalName: testCase.fileName,
          storageType: 'OSS',
          storageKey: session.objectKey,
          extension: testCase.extension,
          category: testCase.category,
          mimeType: testCase.mimeType,
          uploaderId: userId,
          uploaderUsername: testCase.username,
          fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
          fileHash: EMPTY_SHA256,
        });
        expect(fileRow.size).toBe(BigInt(0));

        const sessionRow = await getSessionRow(session.sessionId);
        expect(sessionRow.status).toBe(UploadSessionStatus.COMPLETED);
        expect(sessionRow.completedFileId).toBe(fileRow.id);
        expect(sessionRow.ossUploadId).toBeNull();
        expect(sessionRow.ossObjectKey).toBe(session.objectKey);
        expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

        expect(ossOperations()).toEqual(['putObject', 'headObject']);
        expectNoMultipartCalls();
        const putCall = ossFake.calls[0];
        expect(putCall?.objectKey).toBe(session.objectKey);
        const putInput = putCall?.input as OssPutObjectInput;
        expect(putInput.objectKey).toBe(session.objectKey);
        expect(putInput.contentType).toBe(testCase.mimeType);
        expect(Buffer.from(putInput.body).length).toBe(0);
        expect(headResult).toMatchObject({
          objectKey: session.objectKey,
          contentLength: 0,
          contentType: testCase.mimeType,
        });
        expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
        expect(ossFake.getStoredObjectContent(session.objectKey as string)?.length).toBe(0);
        expect(stsFake.calls).toHaveLength(0);
        expectNoInternalLeak(res.body, session.objectKey);
      } finally {
        headSpy.mockRestore();
      }
    },
  );

  it('初始化创建的 0 字节 OSS 会话：complete 成功落库且重复 complete 幂等同一文件，不再访问 OSS/STS', async () => {
    const { userId, cookie } = await setupUser('zero_e2e_init');
    await setStorageMode('OSS');
    const init = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(initBody('初始化空文件.pdf', Buffer.alloc(0), '0'));
    expect(init.status).toBe(200);
    const initBodyResult = init.body as {
      sessionId: string;
      storageType: string;
      totalChunks: number;
      oss?: { uploadId: string | null; objectKey: string };
    };
    expect(initBodyResult).toMatchObject({
      storageType: 'OSS',
      totalChunks: 0,
    });
    expect(initBodyResult.oss?.uploadId).toBeNull();
    expect(initBodyResult.oss?.objectKey).toMatch(
      new RegExp(`^dev/files/${initBodyResult.sessionId}/[0-9a-f-]{36}\\.pdf$`),
    );
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls.length).toBeGreaterThan(0);

    ossFake.resetCalls();
    stsFake.resetCalls();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();

    const res = await completeRequest(cookie, initBodyResult.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: '初始化空文件.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'zero_e2e_init',
    });
    expectNoInternalLeak(body, initBodyResult.oss?.objectKey ?? null);
    expect(ossOperations()).toEqual(['putObject', 'headObject']);
    expectNoMultipartCalls();
    expect(stsFake.calls).toHaveLength(0);
    const row = await getSessionRow(initBodyResult.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.getStoredObjectContent(initBodyResult.oss?.objectKey ?? '')?.length).toBe(0);

    const callsAfterFirst = ossFake.calls.length;
    const again = await completeRequest(cookie, initBodyResult.sessionId);
    expect(again.status).toBe(200);
    expect((again.body as { id: string }).id).toBe(body.id);
    expect((again.body as { storageType: string }).storageType).toBe('OSS');
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('重复 complete 幂等返回同一文件记录，不重复 PutObject 且不产生重复文件', async () => {
    const { userId, cookie } = await setupUser('zero_idempotent');
    const session = await seedZeroByteSession(userId, 'zero_idempotent', {
      fileName: '幂等空文件.txt',
    });

    const first = await completeRequest(cookie, session.sessionId);
    expect(first.status).toBe(200);
    const firstBody = first.body as Record<string, unknown>;
    expect(firstBody).toMatchObject({
      originalName: '幂等空文件.txt',
      mimeType: 'text/plain',
      category: 'OTHER',
      size: 0,
      storageType: 'OSS',
    });
    expect(ossOperations()).toEqual(['putObject', 'headObject']);
    const callsAfterFirst = ossFake.calls.length;

    const second = await completeRequest(cookie, session.sessionId);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(stsFake.calls).toHaveLength(0);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(BigInt(String(firstBody.id)));
  });

  it('PutObject 失败：返回 502 OSS_COMPLETE_FAILED，无文件记录，清理对象并回退 ACTIVE 可重试成功', async () => {
    const { userId, cookie } = await setupUser('zero_put_fail');
    const session = await seedZeroByteSession(userId, 'zero_put_fail');
    ossFake.failNext('putObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      requestId: 'zero-put-fail-req-1',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'put_object_failed',
        storageType: 'OSS',
        retryable: true,
        ossCode: 'ServiceUnavailable',
        requestId: 'zero-put-fail-req-1',
      },
    });
    expectNoInternalLeak(body, session.objectKey);
    expect(ossOperations()).toEqual(['putObject', 'deleteObject']);
    expectNoMultipartCalls();
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    await expectSessionActiveAndClean(session.sessionId);
    expect((await getSessionRow(session.sessionId)).ossObjectKey).toBe(session.objectKey);
    expect(stsFake.calls).toHaveLength(0);
    expect(serializedLogs()).toContain('"outcome":"put_failed"');

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    const retriedBody = retried.body as Record<string, unknown>;
    expect(retriedBody).toMatchObject({
      originalName: session.fileName,
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
    });
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey as string)?.length).toBe(0);
  });

  it('PutObject 失败且清理删除也失败：仍返回原始错误、无文件记录，后续重试可覆盖重建并成功', async () => {
    const { userId, cookie } = await setupUser('zero_put_cleanup_fail');
    const session = await seedZeroByteSession(userId, 'zero_put_cleanup_fail');
    ossFake.failNext('putObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      requestId: 'zero-put-cleanup-req-1',
    });
    ossFake.failNext('deleteObject', {
      kind: 'network',
      code: 'ECONNRESET',
      requestId: 'zero-cleanup-req-1',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: { reason: 'put_object_failed', storageType: 'OSS' },
    });
    expect(ossOperations()).toEqual(['putObject', 'deleteObject']);
    await expectSessionActiveAndClean(session.sessionId);
    const logs = serializedLogs();
    expect(logs).toContain('"outcome":"cleanup_failed"');
    expectNoCredentialLeaks(logs);

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey as string)?.length).toBe(0);
  });

  it('HeadObject 失败：返回 502、删除已写入空对象、无文件记录并回退 ACTIVE；重试成功', async () => {
    const { userId, cookie } = await setupUser('zero_head_fail');
    const session = await seedZeroByteSession(userId, 'zero_head_fail');
    ossFake.failNext('headObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      requestId: 'zero-head-fail-req-1',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'head_object_failed',
        storageType: 'OSS',
        retryable: true,
        ossCode: 'ServiceUnavailable',
        requestId: 'zero-head-fail-req-1',
      },
    });
    expectNoInternalLeak(body, session.objectKey);
    expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    await expectSessionActiveAndClean(session.sessionId);
    expect(serializedLogs()).toContain('"outcome":"head_failed"');

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect((retried.body as Record<string, unknown>).size).toBe(0);
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.COMPLETED);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
  });

  it('HeadObject 返回对象不存在：返回 502 OSS_COMPLETE_FAILED、清理空对象且无文件记录，重试成功', async () => {
    const { userId, cookie } = await setupUser('zero_head_missing');
    const session = await seedZeroByteSession(userId, 'zero_head_missing');
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      await originalHead(input);
      return null;
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(502);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'OSS_COMPLETE_FAILED',
        details: { reason: 'object_missing', storageType: 'OSS', retryable: true },
      });
      expectNoInternalLeak(body, session.objectKey);
      expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
      expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
      await expectSessionActiveAndClean(session.sessionId);
    } finally {
      headSpy.mockRestore();
    }

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
  });

  it('HeadObject 校验大小非 0：返回 422 FILE_HASH_MISMATCH（reason=size），删除异常对象且无文件记录', async () => {
    const { userId, cookie } = await setupUser('zero_head_size');
    const session = await seedZeroByteSession(userId, 'zero_head_size', { fileName: '空文件.pdf' });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementationOnce(async (input) => {
      const result = await originalHead(input);
      return {
        ...(result ?? { objectKey: input.objectKey }),
        objectKey: input.objectKey,
        contentLength: 1,
        contentType: 'application/pdf',
        etag: '"d41d8cd98f00b204e9800998ecf8427e"',
        requestId: 'zero-head-size-req-1',
      };
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(422);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'FILE_HASH_MISMATCH',
        details: { reason: 'size' },
      });
      expectNoInternalLeak(body, session.objectKey);
      expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
      expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
      await expectSessionActiveAndClean(session.sessionId);
      expect((await getSessionRow(session.sessionId)).ossObjectKey).toBe(session.objectKey);
      expect(serializedLogs()).toContain('"outcome":"size_mismatch"');
    } finally {
      headSpy.mockRestore();
    }

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(await prisma.file.count()).toBe(1);
  });

  it('CRC64 不一致：返回 422 FILE_HASH_MISMATCH（reason=crc64），清理异常对象且不落库', async () => {
    const { userId, cookie } = await setupUser('zero_crc_mismatch');
    const session = await seedZeroByteSession(userId, 'zero_crc_mismatch', {
      fileCrc64: '123456789',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64' },
    });
    expectNoInternalLeak(body, session.objectKey);
    expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    await expectSessionActiveAndClean(session.sessionId);
    expect(serializedLogs()).toContain('"outcome":"crc64_mismatch"');
    expect(stsFake.calls).toHaveLength(0);
  });

  it('会话缺少 fileCrc64：严格策略返回 422 FILE_HASH_MISMATCH（reason=crc64_expected_missing），清理对象且不落库', async () => {
    const { userId, cookie } = await setupUser('zero_crc_expected_missing');
    const session = await seedZeroByteSession(userId, 'zero_crc_expected_missing', {
      fileCrc64: null,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64_expected_missing' },
    });
    expectNoInternalLeak(body, session.objectKey);
    expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    await expectSessionActiveAndClean(session.sessionId);
    expect(serializedLogs()).toContain('"outcome":"crc64_expected_missing"');
    expect(stsFake.calls).toHaveLength(0);
  });

  it('OSS 未返回 x-oss-hash-crc64ecma：严格策略返回 422 FILE_HASH_MISMATCH（reason=crc64_actual_missing），清理对象且不落库', async () => {
    const { userId, cookie } = await setupUser('zero_crc_actual_missing');
    const session = await seedZeroByteSession(userId, 'zero_crc_actual_missing', {
      fileCrc64: '0',
    });
    const originalPut = ossFake.putObject.bind(ossFake);
    const putSpy = jest.spyOn(ossFake, 'putObject').mockImplementation(async (input) => {
      const result = await originalPut(input);
      return { ...result, hashCrc64Ecma: undefined };
    });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      const result = await originalHead(input);
      return result ? { ...result, hashCrc64Ecma: undefined } : result;
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(422);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'FILE_HASH_MISMATCH',
        details: { reason: 'crc64_actual_missing' },
      });
      expectNoInternalLeak(body, session.objectKey);
      expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
      expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
      await expectSessionActiveAndClean(session.sessionId);
      expect(serializedLogs()).toContain('"outcome":"crc64_actual_missing"');
      expect(stsFake.calls).toHaveLength(0);
    } finally {
      putSpy.mockRestore();
      headSpy.mockRestore();
    }
  });

  it('HeadObject Content-Type 与预期不一致：记录告警并继续，文件记录 MIME 以扩展名映射为准', async () => {
    const { userId, cookie } = await setupUser('zero_content_type_warn');
    const session = await seedZeroByteSession(userId, 'zero_content_type_warn', {
      fileName: '空报告.PDF',
    });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      const result = await originalHead(input);
      return result ? { ...result, contentType: 'application/octet-stream' } : result;
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        originalName: '空报告.PDF',
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: 0,
        storageType: 'OSS',
      });
      expect(ossOperations()).toEqual(['putObject', 'headObject']);
      expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
      const fileRow = await prisma.file.findFirstOrThrow();
      expect(fileRow.mimeType).toBe('application/pdf');
      expect(fileRow.size).toBe(BigInt(0));
      const logs = serializedLogs();
      expect(logs).toContain('"outcome":"content_type_mismatch"');
      expectNoCredentialLeaks(logs);
    } finally {
      headSpy.mockRestore();
    }
  });

  it('落库事务失败：返回 502 OSS_COMPLETE_FAILED（persist_failed），清理空对象、无文件记录并回退 ACTIVE；重试成功', async () => {
    const { userId, cookie } = await setupUser('zero_persist_fail');
    const session = await seedZeroByteSession(userId, 'zero_persist_fail');

    const txSpy = jest.spyOn(prisma, '$transaction');
    (txSpy as unknown as jest.Mock).mockRejectedValueOnce(
      new Error('simulated db transaction error'),
    );
    let res;
    try {
      res = await completeRequest(cookie, session.sessionId);
    } finally {
      txSpy.mockRestore();
    }
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: { reason: 'persist_failed', storageType: 'OSS', retryable: true },
    });
    expectNoInternalLeak(body, session.objectKey);
    expect(ossOperations()).toEqual(['putObject', 'headObject', 'deleteObject']);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    await expectSessionActiveAndClean(session.sessionId);
    expect((await getSessionRow(session.sessionId)).ossObjectKey).toBe(session.objectKey);
    expect(serializedLogs()).toContain('"outcome":"persist_failed"');
    expectNoCredentialLeaks(serializedLogs());

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.COMPLETED);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
  });

  it('PutObject 期间会话被取消：返回 409 CONFLICT，清理对象、不产生文件记录且保持 CANCELED', async () => {
    const { userId, cookie } = await setupUser('zero_canceled_during_put');
    const session = await seedZeroByteSession(userId, 'zero_canceled_during_put');
    const putStarted = deferred<void>();
    const putGate = deferred<void>();
    const originalPut = ossFake.putObject.bind(ossFake);
    const putSpy = jest.spyOn(ossFake, 'putObject').mockImplementation(async (input) => {
      putStarted.resolve();
      await putGate.promise;
      return originalPut(input);
    });

    try {
      const pending = completeRequest(cookie, session.sessionId).then((res) => res);
      await putStarted.promise;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
      await prisma.uploadSession.update({
        where: { id: session.sessionId },
        data: { status: 'CANCELED' },
      });
      putGate.resolve();
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'CONFLICT' });
      expectNoInternalLeak(res.body, session.objectKey);
      expect(await prisma.file.count()).toBe(0);
      expect((await getSessionRow(session.sessionId)).status).toBe('CANCELED');
      expect((await getSessionRow(session.sessionId)).completedFileId).toBeNull();
      expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
      expect(ossFake.calls.filter((call) => call.operation === 'deleteObject')).toHaveLength(1);
    } finally {
      putGate.resolve();
      putSpy.mockRestore();
    }
  });

  it('并发 complete 同一 0 字节会话：仅一个进入完成，其余 409 UPLOAD_IN_PROGRESS/幂等返回同一文件', async () => {
    const { userId, cookie } = await setupUser('zero_concurrent');
    const session = await seedZeroByteSession(userId, 'zero_concurrent');
    const putStarted = deferred<void>();
    const putGate = deferred<void>();
    const originalPut = ossFake.putObject.bind(ossFake);
    const putSpy = jest.spyOn(ossFake, 'putObject').mockImplementation(async (input) => {
      putStarted.resolve();
      await putGate.promise;
      return originalPut(input);
    });

    try {
      const firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await putStarted.promise;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect(putSpy).toHaveBeenCalledTimes(1);
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      putGate.resolve();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      const firstBody = first.body as Record<string, unknown>;
      expect(firstBody).toMatchObject({ size: 0, storageType: 'OSS' });

      const third = await completeRequest(cookie, session.sessionId);
      expect(third.status).toBe(200);
      expect((third.body as { id: string }).id).toBe(firstBody.id);
      expect(putSpy).toHaveBeenCalledTimes(1);
      expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(1);
      expect(await prisma.file.count()).toBe(1);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.COMPLETED);
      expect(row.completedFileId).toBe(BigInt(String(firstBody.id)));
      expect(stsFake.calls).toHaveLength(0);
    } finally {
      putGate.resolve();
      putSpy.mockRestore();
    }
  });

  it('同名文件已存在：0 字节 OSS 完成自动重命名为 名称(1).扩展名 且保留正确 MIME/分类', async () => {
    const { userId, cookie } = await setupUser('zero_dedupe');
    await prisma.file.create({
      data: {
        originalName: '同名空文件.pdf',
        storageType: 'LOCAL',
        storageKey: `local-existing-${randomUUID()}`,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: BigInt(10),
        fingerprint: sha256('existing-fingerprint'),
        fileHash: sha256('existing-file'),
        uploaderId: userId,
        uploaderUsername: 'zero_dedupe',
      },
    });
    const session = await seedZeroByteSession(userId, 'zero_dedupe', {
      fileName: '同名空文件.pdf',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '同名空文件(1).pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
    });
    expect(await prisma.file.count()).toBe(2);
    const created = await prisma.file.findUniqueOrThrow({
      where: { originalName: '同名空文件(1).pdf' },
    });
    expect(created).toMatchObject({
      storageType: 'OSS',
      storageKey: session.objectKey,
      size: BigInt(0),
      mimeType: 'application/pdf',
      category: FileCategory.PDF,
    });
  });

  it('两个 0 字节 OSS 会话并发完成同名文件：唯一冲突重试生成 名称.txt 与 名称(1).txt', async () => {
    const { userId, cookie } = await setupUser('zero_concurrent_names');
    const firstSession = await seedZeroByteSession(userId, 'zero_concurrent_names', {
      fileName: '并发空文件.txt',
    });
    const secondSession = await seedZeroByteSession(userId, 'zero_concurrent_names', {
      fileName: '并发空文件.txt',
    });
    expect(firstSession.objectKey).not.toBe(secondSession.objectKey);

    const [first, second] = await Promise.all([
      completeRequest(cookie, firstSession.sessionId),
      completeRequest(cookie, secondSession.sessionId),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(
      [
        (first.body as { originalName: string }).originalName,
        (second.body as { originalName: string }).originalName,
      ].sort(),
    ).toEqual(['并发空文件(1).txt', '并发空文件.txt']);
    const files = await prisma.file.findMany({ orderBy: { originalName: 'asc' } });
    expect(files).toHaveLength(2);
    expect(files.map((file) => file.originalName).sort()).toEqual([
      '并发空文件(1).txt',
      '并发空文件.txt',
    ]);
    for (const file of files) {
      expect(file.storageType).toBe('OSS');
      expect(file.size).toBe(BigInt(0));
      expect(file.mimeType).toBe('text/plain');
      expect(file.category).toBe(FileCategory.OTHER);
      expect(file.storageKey).toMatch(
        new RegExp(
          `^dev/files/(${firstSession.sessionId}|${secondSession.sessionId})/[0-9a-f-]{36}\\.txt$`,
        ),
      );
    }
    const firstRow = await getSessionRow(firstSession.sessionId);
    const secondRow = await getSessionRow(secondSession.sessionId);
    expect(firstRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(secondRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(firstRow.completedFileId).not.toBeNull();
    expect(secondRow.completedFileId).not.toBeNull();
    expect(firstRow.completedFileId).not.toBe(secondRow.completedFileId);
    expect(await prisma.uploadChunk.count()).toBe(0);
  });

  it('会话缺少对象键（元数据异常）：不访问 OSS、不写文件、回退 ACTIVE 并返回明确错误', async () => {
    const { userId, cookie } = await setupUser('zero_metadata_invalid');
    const session = await seedZeroByteSession(userId, 'zero_metadata_invalid', { objectKey: null });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: { reason: 'session_metadata_invalid' },
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    await expectSessionActiveAndClean(session.sessionId);
  });
});
