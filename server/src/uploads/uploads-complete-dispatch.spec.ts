import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { File, UploadSession } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { ossCompleteFailed } from '../common/errors/storage-errors';
import {
  calculateTotalChunks,
  categoryForExtension,
  extractExtension,
  mimeTypeForExtension,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { findLogFields } from '../test-utils/logs';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { OssCompleteService } from './oss-complete.service';
import { toUploadCompleteResult, UploadCompleteResult } from './uploads-complete.types';

const BUCKET = 'arkiv-complete-dispatch-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCompleteDispatchPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'complete-dispatch-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.completeDispatchTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'complete-dispatch-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'complete-dispatch-temp-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.complete-dispatch.example.com';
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

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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

type CompleteImpl = (session: UploadSession) => Promise<UploadCompleteResult>;

function createFakeOssComplete() {
  let impl: CompleteImpl | undefined;
  const calls: UploadSession[] = [];
  return {
    calls,
    setImpl(next: CompleteImpl | undefined): void {
      impl = next;
    },
    complete: async (session: UploadSession): Promise<UploadCompleteResult> => {
      calls.push(session);
      if (!impl) {
        throw new Error('测试未设置 OSS 完成实现');
      }
      return impl(session);
    },
  };
}

type FakeOssComplete = ReturnType<typeof createFakeOssComplete>;

async function createApp(options: {
  ossFake: OssFakeClient;
  stsFake: StsFakeClient;
  appConfig: AppConfigService;
  ossComplete?: FakeOssComplete;
}): Promise<NestExpressApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OSS_CLIENT)
    .useValue(options.ossFake)
    .overrideProvider(STS_CLIENT)
    .useValue(options.stsFake)
    .overrideProvider(AppConfigService)
    .useValue(options.appConfig);
  if (options.ossComplete) {
    builder = builder.overrideProvider(OssCompleteService).useValue(options.ossComplete);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return app;
}

describe('POST /api/uploads/:sessionId/complete 状态机与存储类型分发', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let fakeApp: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let fakeComplete: FakeOssComplete;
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
    fakeComplete = createFakeOssComplete();
    const appConfig = createAppConfig();
    app = await createApp({ ossFake, stsFake, appConfig });
    fakeApp = await createApp({ ossFake, stsFake, appConfig, ossComplete: fakeComplete });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await Promise.all([app.close(), fakeApp.close()]);
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    ossFake.reset();
    stsFake.reset();
    fakeComplete.calls.length = 0;
    fakeComplete.setImpl(undefined);
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  afterEach(() => {
    // 完成分发/状态机全链路不调用 GetObject、不使用浏览器 STS 凭证，所有日志保持脱敏。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function waitFor(condition: () => boolean, timeoutMs = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
      if (Date.now() >= deadline) {
        throw new Error('等待条件超时');
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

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

  function makeObjectKey(sessionId: string, fileName: string): string {
    const extension = extractExtension(fileName);
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension ? `.${extension}` : ''}`;
  }

  function metadata(fileName: string, content: Buffer) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
    return { fileName, totalSize: content.length, fingerprint, fileHash };
  }

  function completeRequest(targetApp: NestExpressApplication, cookie: string, sessionId: string) {
    return request(targetApp.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  async function listTmp(): Promise<string[]> {
    return readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
      fileHash?: string;
      fingerprint?: string;
      fileCrc64?: string | null;
      ossUploadId?: string | null;
      ossObjectKey?: string | null;
      completedFileId?: bigint | null;
    } = {},
  ): Promise<{
    sessionId: string;
    objectKey: string | null;
    uploadId: string | null;
    totalChunks: number;
  }> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? 'dispatch.pdf';
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const fileHash = options.fileHash ?? sha256(`oss:${sessionId}`);
    const fingerprint = options.fingerprint ?? sha256(`fingerprint:${sessionId}`);
    const objectKey =
      options.ossObjectKey === undefined
        ? makeObjectKey(sessionId, fileName)
        : options.ossObjectKey;
    const uploadId =
      options.ossUploadId === undefined ? `dispatch-upload-${randomUUID()}` : options.ossUploadId;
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
        fileCrc64: options.fileCrc64 === undefined ? '123456789' : options.fileCrc64,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: uploadId ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
        completedFileId: options.completedFileId ?? null,
      },
    });
    return { sessionId, objectKey, uploadId, totalChunks };
  }

  async function seedOssChunk(sessionId: string, chunkIndex: number, chunkSize: number) {
    const checksum = md5(`dispatch-chunk-${sessionId}-${chunkIndex}`);
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize,
        checksum,
        etag: checksum,
        storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  async function seedOssFile(
    userId: bigint,
    uploaderUsername: string,
    options: { originalName: string; storageKey: string; size: number },
  ): Promise<File> {
    const extension = extractExtension(options.originalName);
    return prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType: 'OSS',
        storageKey: options.storageKey,
        extension,
        category: categoryForExtension(extension),
        mimeType: mimeTypeForExtension(extension),
        size: BigInt(options.size),
        fingerprint: sha256(`file-fingerprint:${options.originalName}`),
        fileHash: sha256(`file-hash:${options.originalName}`),
        uploaderId: userId,
        uploaderUsername,
      },
    });
  }

  it('LOCAL 会话走现有本地合并逻辑：返回 storageType=LOCAL，不调用 OSS 完成服务', async () => {
    const { userId, cookie } = await setupUser('dispatch_local');
    const content = Buffer.from('local-dispatch-content');
    const init = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(metadata('本地分发.bin', content));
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

    const ossCompleteSpy = jest.spyOn(OssCompleteService.prototype, 'complete');
    try {
      const res = await completeRequest(app, cookie, sessionId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        originalName: '本地分发.bin',
        size: content.length,
        storageType: 'LOCAL',
      });
      expect(ossCompleteSpy).not.toHaveBeenCalled();
    } finally {
      ossCompleteSpy.mockRestore();
    }

    const fileRow = await prisma.file.findFirstOrThrow();
    expect(fileRow.storageType).toBe('LOCAL');
    expect(fileRow.uploaderId).toBe(userId);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('OSS ACTIVE：分发到 OSS 完成服务，核对、合并、最终校验并落库，重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('dispatch_oss_active');
    const seeded = await seedOssSession(userId, {
      fileName: 'OSS 活跃.pdf',
      totalSize: 8,
      chunkSize: 4,
    });
    await seedOssChunk(seeded.sessionId, 0, 4);
    await seedOssChunk(seeded.sessionId, 1, 4);
    ossFake.seedMultipartUpload({
      objectKey: seeded.objectKey as string,
      uploadId: seeded.uploadId as string,
      contentType: 'application/pdf',
      parts: [0, 1].map((chunkIndex) => ({
        partNumber: chunkIndex + 1,
        size: 4,
        etag: `"${md5(`dispatch-chunk-${seeded.sessionId}-${chunkIndex}`)}"`,
      })),
      hashCrc64Ecma: '123456789',
    });

    const res = await completeRequest(app, cookie, seeded.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: 'OSS 活跃.pdf',
      mimeType: 'application/pdf',
      size: 8,
      storageType: 'OSS',
      uploaderUsername: 'dispatch_oss_active',
    });
    const serializedBody = JSON.stringify(res.body);
    expect(serializedBody).not.toContain(seeded.objectKey ?? '');
    expect(serializedBody).not.toContain(seeded.uploadId ?? '');
    expect(serializedBody).not.toContain(BUCKET);

    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(session.status).toBe('COMPLETED');
    expect(session.ossUploadId).toBe(seeded.uploadId);
    expect(session.ossObjectKey).toBe(seeded.objectKey);
    expect(session.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: seeded.sessionId } })).toBe(0);
    expect(await storage.statChunk(seeded.sessionId, 0)).toBeNull();
    expect(await listTmp()).toEqual([]);
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(1);
    expect(ossFake.hasObject(seeded.objectKey as string)).toBe(true);
    expect(stsFake.calls).toHaveLength(0);

    const logs = serializedLogs();
    expect(logs).toContain('上传完成');
    expect(logs).toContain('"outcome":"success"');
    expect(logs).toContain(seeded.sessionId);
    expect(logs).toContain(seeded.objectKey ?? '');
    expect(logs).toContain('"storageType":"OSS"');
    expectNoCredentialLeaks(logs);
    const completeLog = findLogFields(
      infoSpy,
      '上传完成',
      (fields) =>
        fields.sessionId === seeded.sessionId &&
        fields.outcome === 'success' &&
        fields.fileId === (body as { id: string }).id,
    );
    expect(completeLog).toMatchObject({
      storageType: 'OSS',
      sessionId: seeded.sessionId,
      objectKey: seeded.objectKey,
      fileId: (body as { id: string }).id,
      operation: 'completeUpload',
      outcome: 'success',
    });
    expect(typeof completeLog?.durationMs).toBe('number');

    // 完成后重复 complete 幂等返回同一文件，不再访问 OSS 或重复合并。
    const retry = await completeRequest(app, cookie, seeded.sessionId);
    expect(retry.status).toBe(200);
    expect((retry.body as { id: string }).id).toBe((body as { id: string }).id);
    const retried = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(retried.status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(1);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
  });

  it('OSS COMPLETED：幂等返回对应文件记录（含 storageType=OSS）且不暴露内部字段、不访问 OSS', async () => {
    const { userId, cookie } = await setupUser('dispatch_oss_completed');
    const seeded = await seedOssSession(userId, {
      fileName: '已完成 OSS.pdf',
      totalSize: 12,
      chunkSize: 4,
      status: 'COMPLETED',
      ossUploadId: 'dispatch-upload-completed-1',
    });
    const file = await seedOssFile(userId, 'dispatch_oss_completed', {
      originalName: '已完成 OSS.pdf',
      storageKey: seeded.objectKey ?? '',
      size: 12,
    });
    await prisma.uploadSession.update({
      where: { id: seeded.sessionId },
      data: { completedFileId: file.id },
    });

    const res = await completeRequest(app, cookie, seeded.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      id: file.id.toString(),
      originalName: '已完成 OSS.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 12,
      uploaderId: userId.toString(),
      uploaderUsername: 'dispatch_oss_completed',
      storageType: 'OSS',
    });
    expect(Object.keys(body).sort()).toEqual(COMPLETE_RESULT_KEYS);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(seeded.objectKey ?? '');
    expect(serialized).not.toContain(seeded.uploadId ?? '');
    expect(serialized).not.toContain(BUCKET);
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
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expect(await prisma.file.count()).toBe(1);

    const again = await completeRequest(app, cookie, seeded.sessionId);
    expect(again.status).toBe(200);
    expect((again.body as { id: string }).id).toBe(file.id.toString());
    expect((again.body as { storageType: string }).storageType).toBe('OSS');
    expect(await prisma.file.count()).toBe(1);
  });

  it('OSS COMPLETED 缺少 completedFileId：返回 409 CONFLICT 且不访问 OSS', async () => {
    const { userId, cookie } = await setupUser('dispatch_oss_completed_missing');
    const seeded = await seedOssSession(userId, {
      fileName: '完成缺记录.pdf',
      status: 'COMPLETED',
      completedFileId: null,
    });

    const res = await completeRequest(app, cookie, seeded.sessionId);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'CONFLICT',
      message: '上传已完成但未找到文件记录',
    });
    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.calls).toHaveLength(0);
    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(session.status).toBe('COMPLETED');
  });

  it('OSS 状态分支：MERGING/CANCELED/EXPIRED/FAILED 返回对应错误且不修改会话、不访问 OSS', async () => {
    const { userId, cookie } = await setupUser('dispatch_oss_states');
    const cases: Array<{ status: SessionStatus; http: number; code: string; message: string }> = [
      {
        status: 'MERGING',
        http: 409,
        code: 'UPLOAD_IN_PROGRESS',
        message: '文件正在合并中，请稍后再试',
      },
      {
        status: 'CANCELED',
        http: 409,
        code: 'CONFLICT',
        message: '上传会话已取消或已失败，无法合并',
      },
      {
        status: 'EXPIRED',
        http: 410,
        code: 'SESSION_EXPIRED',
        message: '上传会话已过期，请重新上传',
      },
      {
        status: 'FAILED',
        http: 409,
        code: 'CONFLICT',
        message: '上传会话已取消或已失败，无法合并',
      },
    ];

    for (const item of cases) {
      const seeded = await seedOssSession(userId, {
        fileName: `状态-${item.status}.pdf`,
        status: item.status,
      });
      const before = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: seeded.sessionId },
      });
      const res = await completeRequest(app, cookie, seeded.sessionId);
      expect({ status: item.status, http: res.status }).toEqual({
        status: item.status,
        http: item.http,
      });
      expect(res.body).toMatchObject({ code: item.code, message: item.message });
      const after = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: seeded.sessionId },
      });
      expect(after).toEqual(before);
    }

    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expect(await listTmp()).toEqual([]);
  });

  it('OSS ACTIVE 已过期：返回 410 SESSION_EXPIRED 并标记 EXPIRED，不访问 OSS', async () => {
    const { userId, cookie } = await setupUser('dispatch_oss_expired_active');
    const seeded = await seedOssSession(userId, {
      fileName: '过期活跃.pdf',
      expiresAt: new Date(Date.now() - 1_000),
    });
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });

    const res = await completeRequest(app, cookie, seeded.sessionId);
    expect(res.status).toBe(410);
    expect(res.body).toMatchObject({
      code: 'SESSION_EXPIRED',
      message: '上传会话已过期，请重新上传',
    });
    const after = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(after.status).toBe('EXPIRED');
    expect(after.ossUploadId).toBe(before.ossUploadId);
    expect(after.ossObjectKey).toBe(before.ossObjectKey);
    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('OSS 归属与鉴权：非本人 404、匿名 401、不存在 404，均不产生副作用', async () => {
    const owner = await setupUser('dispatch_owner');
    const other = await setupUser('dispatch_other');
    const seeded = await seedOssSession(owner.userId, {
      fileName: '归属校验.pdf',
    });

    const otherRes = await completeRequest(app, other.cookie, seeded.sessionId);
    expect(otherRes.status).toBe(404);
    expect(otherRes.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const anonymousRes = await request(app.getHttpServer()).post(
      `/api/uploads/${seeded.sessionId}/complete`,
    );
    expect(anonymousRes.status).toBe(401);
    expect(anonymousRes.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const missingRes = await completeRequest(
      app,
      owner.cookie,
      '00000000-0000-4000-8000-000000000000',
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(session.status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.calls).toHaveLength(0);
  });

  it('并发 OSS complete：仅一个进入合并，其余 409，完成后重复调用幂等返回同一文件', async () => {
    const { userId, cookie } = await setupUser('dispatch_concurrent', fakeApp);
    const seeded = await seedOssSession(userId, {
      fileName: '并发完成.pdf',
      totalSize: 8,
      chunkSize: 4,
    });
    await seedOssChunk(seeded.sessionId, 0, 4);
    await seedOssChunk(seeded.sessionId, 1, 4);
    const release = deferred<boolean>();
    fakeComplete.setImpl(async (session) => {
      await release.promise;
      const file = await prisma.file.create({
        data: {
          originalName: '并发完成.pdf',
          storageType: 'OSS',
          storageKey: session.ossObjectKey ?? '',
          extension: 'pdf',
          category: 'PDF',
          mimeType: 'application/pdf',
          size: session.totalSize,
          fingerprint: session.fingerprint,
          fileHash: session.fileHash,
          uploaderId: session.userId,
          uploaderUsername: 'dispatch_concurrent',
        },
      });
      await prisma.uploadSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED', completedFileId: file.id },
      });
      await prisma.uploadChunk.deleteMany({ where: { sessionId: session.id } });
      return toUploadCompleteResult(file);
    });

    const firstPromise = completeRequest(fakeApp, cookie, seeded.sessionId).then((res) => res);
    await waitFor(() => fakeComplete.calls.length === 1);
    const merging = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(merging.status).toBe('MERGING');

    const second = await completeRequest(fakeApp, cookie, seeded.sessionId);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
    expect(fakeComplete.calls).toHaveLength(1);
    const stillMerging = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(stillMerging.status).toBe('MERGING');

    release.resolve(true);
    const first = await firstPromise;
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      originalName: '并发完成.pdf',
      storageType: 'OSS',
      size: 8,
    });
    expect(fakeComplete.calls).toHaveLength(1);

    const completed = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(completed.status).toBe('COMPLETED');
    expect(completed.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: seeded.sessionId } })).toBe(0);

    const third = await completeRequest(fakeApp, cookie, seeded.sessionId);
    expect(third.status).toBe(200);
    expect((third.body as { id: string }).id).toBe((first.body as { id: string }).id);
    expect((third.body as { storageType: string }).storageType).toBe('OSS');
    expect(fakeComplete.calls).toHaveLength(1);
    expect(await prisma.file.count()).toBe(1);
  });

  it('并发 OSS complete 失败：回退 ACTIVE、保留分片并允许重试成功', async () => {
    const { userId, cookie } = await setupUser('dispatch_retry', fakeApp);
    const seeded = await seedOssSession(userId, {
      fileName: '失败重试.pdf',
      totalSize: 8,
      chunkSize: 4,
    });
    await seedOssChunk(seeded.sessionId, 0, 4);
    await seedOssChunk(seeded.sessionId, 1, 4);
    const release = deferred<boolean>();
    let attempt = 0;
    fakeComplete.setImpl(async (session) => {
      attempt += 1;
      if (attempt === 1) {
        await release.promise;
        throw ossCompleteFailed(undefined, { message: '模拟 OSS 完成失败' });
      }
      const file = await prisma.file.create({
        data: {
          originalName: '失败重试.pdf',
          storageType: 'OSS',
          storageKey: session.ossObjectKey ?? '',
          extension: 'pdf',
          category: 'PDF',
          mimeType: 'application/pdf',
          size: session.totalSize,
          fingerprint: session.fingerprint,
          fileHash: session.fileHash,
          uploaderId: session.userId,
          uploaderUsername: 'dispatch_retry',
        },
      });
      await prisma.uploadSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED', completedFileId: file.id },
      });
      await prisma.uploadChunk.deleteMany({ where: { sessionId: session.id } });
      return toUploadCompleteResult(file);
    });

    const firstPromise = completeRequest(fakeApp, cookie, seeded.sessionId).then((res) => res);
    await waitFor(() => fakeComplete.calls.length === 1);
    const second = await completeRequest(fakeApp, cookie, seeded.sessionId);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
    expect(fakeComplete.calls).toHaveLength(1);

    release.resolve(true);
    const first = await firstPromise;
    expect(first.status).toBe(502);
    expect(first.body).toMatchObject({ code: 'OSS_COMPLETE_FAILED' });
    const failedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(failedRow.status).toBe('ACTIVE');
    expect(failedRow.completedFileId).toBeNull();
    expect(await prisma.file.count()).toBe(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId: seeded.sessionId } })).toBe(2);
    expect(fakeComplete.calls).toHaveLength(1);

    const retry = await completeRequest(fakeApp, cookie, seeded.sessionId);
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({
      originalName: '失败重试.pdf',
      storageType: 'OSS',
      size: 8,
    });
    expect(fakeComplete.calls).toHaveLength(2);
    const completedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.sessionId },
    });
    expect(completedRow.status).toBe('COMPLETED');
    expect(completedRow.completedFileId).not.toBeNull();
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: seeded.sessionId } })).toBe(0);
  });
});
