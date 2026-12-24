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
import { createOssClientError } from '../storage/oss/oss-client.errors';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { findLogFields } from '../test-utils/logs';
import { resetTestStorage } from '../test-utils/storage';
import { UploadsService, type OssAbortRetryResult, type UploadInitResult } from './uploads.service';

const BUCKET = 'arkiv-oss-cancel-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCancelPermanentKeyId1234';
const PERMANENT_ACCESS_KEY_SECRET = 'cancel-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.cancelTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'cancel-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'cancel-temp-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.cancel.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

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

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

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

describe('DELETE /api/uploads/:sessionId 取消 OSS 上传会话', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let uploadsService: UploadsService;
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
    uploadsService = app.get(UploadsService);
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

  async function waitFor(
    condition: () => boolean | Promise<boolean>,
    message = '等待条件超时',
    timeoutMs = 3_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (await condition()) return;
      if (Date.now() >= deadline) {
        throw new Error(message);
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

  function findWarnLog(message: string): Record<string, unknown> | undefined {
    const calls = warnSpy.mock.calls as unknown as Array<[Record<string, unknown>, unknown]>;
    return calls.find(([, msg]) => msg === message)?.[0];
  }

  async function waitForWarnLog(message: string): Promise<Record<string, unknown>> {
    await waitFor(() => findWarnLog(message) !== undefined, `等待告警日志超时：${message}`);
    return findWarnLog(message) as Record<string, unknown>;
  }

  function abortCalls() {
    return ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload');
  }

  async function waitForAbortCallCount(expected: number): Promise<void> {
    await waitFor(
      () => abortCalls().length >= expected,
      `等待 AbortMultipartUpload 调用次数达到 ${expected} 超时`,
    );
  }

  async function waitForOssAbortCompleted(sessionId: string, uploadId: string): Promise<void> {
    await waitFor(async () => {
      const row = await prisma.uploadSession.findUnique({ where: { id: sessionId } });
      return (
        row?.ossUploadId === null &&
        row?.ossObjectKey === null &&
        !ossFake.getMultipartUploads().some((item) => item.uploadId === uploadId)
      );
    }, `等待后台 OSS Abort 完成超时：${sessionId}`);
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

  function metadata(
    fileName: string,
    totalSize: number,
    options: { fileCrc64?: string; fileHash?: string } = {},
  ) {
    const fileHash = options.fileHash ?? sha256(`${fileName}:${totalSize}:cancel`);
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
  ): Promise<UploadInitResult> {
    const res = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    return res.body as UploadInitResult;
  }

  function cancel(sessionId: string, cookie?: string) {
    const req = request(app.getHttpServer()).delete(`/api/uploads/${sessionId}`);
    if (cookie) {
      req.set('Cookie', cookie);
    }
    return req;
  }

  function reportPart(
    cookie: string,
    sessionId: string,
    index: number,
    body: { size: number; checksum: string; etag: string },
  ) {
    return request(app.getHttpServer())
      .put(`/api/uploads/${sessionId}/parts/${index}`)
      .set('Cookie', cookie)
      .send(body);
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      totalSize?: number;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
      /** 传入 null 模拟 0 字节/已清空 uploadId 的会话。 */
      ossUploadId?: string | null;
      /** 传入 null 模拟缺少对象键的异常会话。 */
      ossObjectKey?: string | null;
      registerFakeUpload?: boolean;
    } = {},
  ): Promise<{
    sessionId: string;
    uploadId: string | null;
    objectKey: string | null;
    totalChunks: number;
    chunkSize: number;
  }> {
    const sessionId = randomUUID();
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey =
      options.ossObjectKey === undefined
        ? `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`
        : options.ossObjectKey;
    const requestedUploadId =
      options.ossUploadId === undefined
        ? totalChunks > 0
          ? `cancel-upload-${randomUUID()}`
          : null
        : options.ossUploadId;
    const uploadId =
      requestedUploadId && objectKey && options.registerFakeUpload !== false
        ? ossFake.seedMultipartUpload({
            objectKey,
            uploadId: requestedUploadId,
            initiated: FIXED_NOW.toISOString(),
          })
        : requestedUploadId;
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: `取消测试-${sessionId.slice(0, 8)}.pdf`,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType: 'OSS',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: uploadId && objectKey ? BUCKET : null,
        fileCrc64: '123456789',
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, uploadId, objectKey, totalChunks, chunkSize };
  }

  async function seedChunk(sessionId: string, chunkIndex: number, size = 4): Promise<void> {
    const checksum = md5(`chunk:${sessionId}:${chunkIndex}`);
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize: size,
        checksum,
        etag: checksum,
        storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  it('取消 ACTIVE OSS 会话：立即返回 204，后台 Abort 成功后标记 CANCELED 并清分片与 uploadId/对象键；重复取消幂等；重新上传创建新 key/uploadId', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_active');
    await setStorageMode('OSS');
    const content = Buffer.from('01234567');
    const body = metadata('取消上传测试.pdf', content.length, { fileCrc64: '123456789' });
    const init = await initUpload(cookie, body);
    expect(init.storageType).toBe('OSS');
    expect(init.status).toBe('created');
    expect(init.oss).toBeDefined();
    const uploadId = init.oss?.uploadId ?? '';
    const objectKey = init.oss?.objectKey ?? '';
    expect(uploadId).toMatch(/^fake-upload-/);
    expect(objectKey).toMatch(
      new RegExp(`^${UPLOAD_PREFIX}files/${init.sessionId}/${UUID_PATTERN}\\.pdf$`),
    );

    // 模拟浏览器已直传一个分片并由前端上报成功，产生待清理的分片记录。
    const digest = md5(content);
    ossFake.addUploadPart(uploadId, { partNumber: 1, size: content.length, etag: `"${digest}"` });
    const partRes = await reportPart(cookie, init.sessionId, 0, {
      size: content.length,
      checksum: digest,
      etag: `"${digest}"`,
    });
    expect(partRes.status).toBe(200);
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(1);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    ossFake.resetCalls();
    const res = await cancel(init.sessionId, cookie);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');

    // 响应先返回，后台 Abort 随后完成；等待其结束再断言最终状态（避免竞态）。
    await waitForOssAbortCompleted(init.sessionId, uploadId);
    const calls = abortCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      objectKey,
      uploadId,
      input: { objectKey, uploadId },
    });
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);

    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: init.sessionId },
    });
    expect(session.status).toBe('CANCELED');
    expect(session.storageType).toBe('OSS');
    // 成功 abort 后清空 uploadId 与对象键，作为“无需再中止”的完成标记；bucket 快照保留。
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBeNull();
    expect(session.ossBucket).toBe(BUCKET);
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);

    // 取消后查询返回 CANCELED 空分片；分片上报接口拒绝继续写入。
    const queried = await request(app.getHttpServer())
      .get(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(queried.status).toBe(200);
    expect(queried.body).toMatchObject({
      sessionId: init.sessionId,
      storageType: 'OSS',
      status: 'CANCELED',
      uploadedChunks: [],
      missingChunks: [],
    });
    const rejectedPart = await reportPart(cookie, init.sessionId, 0, {
      size: content.length,
      checksum: digest,
      etag: `"${digest}"`,
    });
    expect(rejectedPart.status).toBe(409);
    expect(rejectedPart.body).toMatchObject({ code: 'CONFLICT' });
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);

    // 重复取消：幂等 204，已清空标记不再调用 Abort。
    ossFake.resetCalls();
    const again = await cancel(init.sessionId, cookie);
    expect(again.status).toBe(204);
    expect(abortCalls()).toHaveLength(0);
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: init.sessionId } })).status,
    ).toBe('CANCELED');

    // 同一文件重新上传：创建新会话与新对象键/uploadId，不复用已取消会话。
    ossFake.resetCalls();
    const reinit = await initUpload(cookie, body);
    expect(reinit.status).toBe('created');
    expect(reinit.storageType).toBe('OSS');
    expect(reinit.sessionId).not.toBe(init.sessionId);
    expect(reinit.oss?.objectKey).not.toBe(objectKey);
    expect(reinit.oss?.uploadId).toBeTruthy();
    expect(reinit.oss?.uploadId).not.toBe(uploadId);
    expect(
      ossFake.calls.filter((call) => call.operation === 'initiateMultipartUpload'),
    ).toHaveLength(1);
    expect(
      ossFake.calls.find((call) => call.operation === 'initiateMultipartUpload')?.objectKey,
    ).toBe(reinit.oss?.objectKey);
    expect(await prisma.uploadSession.count({ where: { userId } })).toBe(2);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: init.sessionId } }),
    ).toMatchObject({ status: 'CANCELED', ossUploadId: null, ossObjectKey: null });
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: reinit.sessionId } }),
    ).toMatchObject({
      status: 'ACTIVE',
      ossUploadId: reinit.oss?.uploadId,
      ossObjectKey: reinit.oss?.objectKey,
    });
    expectNoCredentialLeaks(serializedLogs());
    const cancelLog = findLogFields(
      infoSpy,
      '上传会话取消完成',
      (fields) => fields.sessionId === init.sessionId && fields.outcome === 'canceled',
    );
    expect(cancelLog).toMatchObject({
      storageType: 'OSS',
      sessionId: init.sessionId,
      objectKey,
      operation: 'cancelUpload',
      outcome: 'canceled',
    });
    expect(typeof cancelLog?.durationMs).toBe('number');
    const abortLog = findLogFields(
      infoSpy,
      '已中止 OSS 上传会话的分片上传任务',
      (fields) => fields.sessionId === init.sessionId,
    );
    expect(abortLog).toMatchObject({
      storageType: 'OSS',
      sessionId: init.sessionId,
      objectKey,
      status: 'CANCELED',
      operation: 'abortEndedOssUpload',
      outcome: 'success',
    });
    expect(typeof abortLog?.durationMs).toBe('number');
  });

  it('0 字节 OSS 会话取消（无 uploadId）：不调用 AbortMultipartUpload，标记 CANCELED，重新上传创建新会话与对象键', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_zero');
    await setStorageMode('OSS');
    const body = metadata('空文件取消.txt', 0, {
      fileCrc64: '0',
      fileHash: sha256(''),
    });
    const init = await initUpload(cookie, body);
    expect(init.storageType).toBe('OSS');
    expect(init.oss?.totalChunks).toBe(0);
    expect(init.oss?.uploadId).toBeNull();
    const objectKey = init.oss?.objectKey ?? '';
    expect(objectKey).toMatch(
      new RegExp(`^${UPLOAD_PREFIX}files/${init.sessionId}/${UUID_PATTERN}\\.txt$`),
    );

    ossFake.resetCalls();
    const res = await cancel(init.sessionId, cookie);
    expect(res.status).toBe(204);
    expect(abortCalls()).toHaveLength(0);

    const session = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: init.sessionId },
    });
    expect(session.status).toBe('CANCELED');
    expect(session.storageType).toBe('OSS');
    expect(session.totalChunks).toBe(0);
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBe(objectKey);

    const again = await cancel(init.sessionId, cookie);
    expect(again.status).toBe(204);
    expect(abortCalls()).toHaveLength(0);

    const reinit = await initUpload(cookie, body);
    expect(reinit.status).toBe('created');
    expect(reinit.sessionId).not.toBe(init.sessionId);
    expect(reinit.oss?.uploadId).toBeNull();
    expect(reinit.oss?.objectKey).not.toBe(objectKey);
    expect(await prisma.uploadSession.count({ where: { userId, status: 'CANCELED' } })).toBe(1);
  });

  it('Abort 失败（网络错误）：取消接口快速返回 204，会话保留 uploadId/对象键待清理并记录脱敏日志；重复取消重试成功', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_abort_fail');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    await seedChunk(session.sessionId, 0);
    await seedChunk(session.sessionId, 1);
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;

    const sensitiveMessage =
      `network error AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `x-oss-security-token=${TEMP_SECURITY_TOKEN} Signature=mockCancelSignature ` +
      `Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:mockCancelSignature`;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'network',
      code: 'ECONNRESET',
      message: sensitiveMessage,
      requestId: 'cancel-abort-network-1',
      retryable: true,
    });
    ossFake.resetCalls();

    const startedAt = Date.now();
    const res = await cancel(session.sessionId, cookie);
    const elapsedMs = Date.now() - startedAt;
    expect(res.status).toBe(204);
    expect(elapsedMs).toBeLessThan(1_000);

    // 等待后台 Abort 失败处理完成后再断言，避免竞态与遗漏未处理拒绝。
    await waitForAbortCallCount(1);
    await waitForWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');
    const calls = abortCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      objectKey,
      uploadId,
      input: { objectKey, uploadId },
    });

    // 会话已取消且分片记录清理，但保留可重试信息供清理任务/重复取消继续处理。
    const failedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(failedRow.status).toBe('CANCELED');
    expect(failedRow.ossUploadId).toBe(uploadId);
    expect(failedRow.ossObjectKey).toBe(objectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 分片上传任务中止失败，会话保留待清理信息');
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('mockCancelSignature');
    const failureLogFields = findWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');
    expect(failureLogFields).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey,
      status: 'CANCELED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      ossCode: 'ECONNRESET',
      retryable: true,
    });
    expect(typeof failureLogFields?.err).toBe('string');

    // 重复取消：后台重试 Abort 成功，清空 uploadId/对象键，保持 CANCELED。
    ossFake.resetCalls();
    const retried = await cancel(session.sessionId, cookie);
    expect(retried.status).toBe(204);
    await waitForOssAbortCompleted(session.sessionId, uploadId);
    const retriedCalls = abortCalls();
    expect(retriedCalls).toHaveLength(1);
    expect(retriedCalls[0]).toMatchObject({
      objectKey,
      uploadId,
      input: { objectKey, uploadId },
    });
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);
    const retriedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(retriedRow.status).toBe('CANCELED');
    expect(retriedRow.ossUploadId).toBeNull();
    expect(retriedRow.ossObjectKey).toBeNull();
    expect(serializedLogs()).toContain('已中止 OSS 上传会话的分片上传任务');

    // 再次取消不再调用 OSS，保持幂等。
    ossFake.resetCalls();
    const third = await cancel(session.sessionId, cookie);
    expect(third.status).toBe(204);
    expect(abortCalls()).toHaveLength(0);
  });

  it('Abort 超时（延迟失败）时取消快速返回 204；失败后保留信息且重新上传创建新 key/uploadId', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_abort_timeout');
    await setStorageMode('OSS');
    const body = metadata('超时取消.pdf', 8, { fileCrc64: '777' });
    const init = await initUpload(cookie, body);
    expect(init.storageType).toBe('OSS');
    const uploadId = init.oss?.uploadId ?? '';
    const objectKey = init.oss?.objectKey ?? '';
    expect(uploadId).toBeTruthy();
    expect(objectKey).toBeTruthy();

    let rejectAbort!: (error: Error) => void;
    const pendingAbort = new Promise<void>((_resolve, reject) => {
      rejectAbort = reject;
    });
    const abortSpy = jest
      .spyOn(ossFake, 'abortMultipartUpload')
      .mockImplementationOnce(() => pendingAbort);

    let resStatus: number | undefined;
    try {
      const startedAt = Date.now();
      const res = await cancel(init.sessionId, cookie);
      const elapsedMs = Date.now() - startedAt;
      resStatus = res.status;
      expect(resStatus).toBe(204);
      expect(elapsedMs).toBeLessThan(1_000);

      // 取消响应已返回，但后台 Abort 仍在等待（模拟真实客户端 30s 超时）。
      await waitFor(() => abortSpy.mock.calls.length === 1, '等待后台 Abort 调用超时');
      const pendingRow = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: init.sessionId },
      });
      expect(pendingRow.status).toBe('CANCELED');
      expect(pendingRow.ossUploadId).toBe(uploadId);
      expect(pendingRow.ossObjectKey).toBe(objectKey);
      expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);

      // 模拟真实客户端超时后的 OssClientError（延迟 reject），后台捕获并脱敏记录。
      const timeoutError = createOssClientError(
        'abortMultipartUpload',
        Object.assign(
          new Error(`Request timed out after 30000ms AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`),
          { code: 'RequestTimeout', status: 408, requestId: 'cancel-timeout-1' },
        ),
      );
      rejectAbort(timeoutError);
      await waitForWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');
      const failureLogFields = findWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');
      expect(failureLogFields).toMatchObject({
        storageType: 'OSS',
        sessionId: init.sessionId,
        objectKey,
        status: 'CANCELED',
        operation: 'abortEndedOssUpload',
        outcome: 'failure',
        ossCode: 'RequestTimeout',
        requestId: 'cancel-timeout-1',
        retryable: true,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      abortSpy.mockRestore();
    }

    // 失败后会话保持 CANCELED + 待清理信息，旧 OSS 上传任务仍存在。
    const failedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: init.sessionId },
    });
    expect(failedRow.status).toBe('CANCELED');
    expect(failedRow.ossUploadId).toBe(uploadId);
    expect(failedRow.ossObjectKey).toBe(objectKey);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    // 失败后同一文件重新上传：创建新会话与新对象键/uploadId，不复用已取消会话。
    ossFake.resetCalls();
    const reinit = await initUpload(cookie, body);
    expect(reinit.status).toBe('created');
    expect(reinit.sessionId).not.toBe(init.sessionId);
    expect(reinit.oss?.objectKey).not.toBe(objectKey);
    expect(reinit.oss?.uploadId).toBeTruthy();
    expect(reinit.oss?.uploadId).not.toBe(uploadId);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);
    expect(await prisma.uploadSession.count({ where: { userId } })).toBe(2);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: init.sessionId } }),
    ).toMatchObject({
      status: 'CANCELED',
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: reinit.sessionId } }),
    ).toMatchObject({
      status: 'ACTIVE',
      ossUploadId: reinit.oss?.uploadId,
      ossObjectKey: reinit.oss?.objectKey,
    });
  });

  it('取消后后台中止流程内部异常（如数据库临时错误）：接口仍返回 204，保留待清理信息并记录脱敏日志', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_internal_error');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    await seedChunk(session.sessionId, 0);
    await seedChunk(session.sessionId, 1);
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;

    const spy = jest
      .spyOn(uploadsService, 'retryAbortEndedOssSession')
      .mockRejectedValueOnce(new Error(`模拟中止流程异常 AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`));
    let resStatus: number | undefined;
    try {
      const res = await cancel(session.sessionId, cookie);
      resStatus = res.status;
      await waitForWarnLog('取消上传后异步中止 OSS 分片任务异常，会话保留待清理信息');
    } finally {
      spy.mockRestore();
    }
    expect(resStatus).toBe(204);

    const row = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(row.status).toBe('CANCELED');
    expect(row.ossUploadId).toBe(uploadId);
    expect(row.ossObjectKey).toBe(objectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    const logs = serializedLogs();
    expect(logs).toContain('取消上传后异步中止 OSS 分片任务异常，会话保留待清理信息');
    expectNoCredentialLeaks(logs);
    expect(findWarnLog('取消上传后异步中止 OSS 分片任务异常，会话保留待清理信息')).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
    });

    // 故障恢复后直接重试中止可成功，说明保留信息可被后续清理复用。
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(session.sessionId)).toBe('aborted');
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);
    const clearedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(clearedRow.ossUploadId).toBeNull();
    expect(clearedRow.ossObjectKey).toBeNull();
  });

  it('Abort 持续失败（临时错误）时保留待清理信息；清理重试方法可后续重试成功，NoSuchUpload 视为成功', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_cleanup_retry');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    await seedChunk(session.sessionId, 0);
    await seedChunk(session.sessionId, 1);
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;

    ossFake.setFailure('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'cancel-abort-503',
      retryable: true,
      message: 'ServiceUnavailable during cancel abort',
    });
    ossFake.resetCalls();
    const cancelRes = await cancel(session.sessionId, cookie);
    expect(cancelRes.status).toBe(204);
    await waitForAbortCallCount(1);
    await waitForWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');

    const afterCancel = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(afterCancel.status).toBe('CANCELED');
    expect(afterCancel.ossUploadId).toBe(uploadId);
    expect(afterCancel.ossObjectKey).toBe(objectKey);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    // 模拟 3.13 清理任务直接复用同一重试方法：持续失败时返回 failed 且保留信息。
    ossFake.resetCalls();
    const firstRetry: OssAbortRetryResult = await uploadsService.retryAbortEndedOssSession(
      session.sessionId,
    );
    expect(firstRetry).toBe('failed');
    expect(abortCalls()).toHaveLength(1);
    const afterFirstRetry = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(afterFirstRetry.status).toBe('CANCELED');
    expect(afterFirstRetry.ossUploadId).toBe(uploadId);
    expect(afterFirstRetry.ossObjectKey).toBe(objectKey);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    // 故障恢复后再次重试成功：Abort 调用成功，清空 uploadId/对象键。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const secondRetry = await uploadsService.retryAbortEndedOssSession(session.sessionId);
    expect(secondRetry).toBe('aborted');
    expect(abortCalls()).toHaveLength(1);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);
    const afterSecondRetry = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(afterSecondRetry.status).toBe('CANCELED');
    expect(afterSecondRetry.ossUploadId).toBeNull();
    expect(afterSecondRetry.ossObjectKey).toBeNull();

    // 已清空：后续重试直接 skipped，不调用 OSS。
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(session.sessionId)).toBe('skipped');
    expect(ossFake.calls).toHaveLength(0);

    // 非结束状态（ACTIVE）不会被重试方法误中止。
    const active = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(active.sessionId)).toBe('skipped');
    expect(ossFake.calls).toHaveLength(0);
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: active.sessionId } }))
        .ossUploadId,
    ).toBe(active.uploadId);

    // OSS 返回 NoSuchUpload（分片任务已不存在）按成功处理并清空 uploadId/对象键。
    const noSuchUpload = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'CANCELED',
      registerFakeUpload: false,
    });
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'NoSuchUpload',
      status: 404,
      requestId: 'cancel-abort-nosuch-1',
    });
    expect(await uploadsService.retryAbortEndedOssSession(noSuchUpload.sessionId)).toBe('aborted');
    const clearedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: noSuchUpload.sessionId },
    });
    expect(clearedRow.status).toBe('CANCELED');
    expect(clearedRow.ossUploadId).toBeNull();
    expect(clearedRow.ossObjectKey).toBeNull();
    expectNoCredentialLeaks(serializedLogs());
  });

  it('非 0 字节结束态会话缺少 uploadId/对象键：返回明确原因并记录日志；已清空/0 字节返回 skipped 不误报', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_missing_info');

    // 非 0 字节、有对象键但无 uploadId：返回 missing_upload_id 且告警。
    const missingUploadId = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'CANCELED',
      ossUploadId: null,
    });
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(missingUploadId.sessionId)).toBe(
      'missing_upload_id',
    );
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({
        where: { id: missingUploadId.sessionId },
      }),
    ).toMatchObject({
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: missingUploadId.objectKey,
    });
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toMatchObject({
      storageType: 'OSS',
      sessionId: missingUploadId.sessionId,
      objectKey: missingUploadId.objectKey,
      status: 'CANCELED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      reason: 'missing_upload_id',
    });

    // 取消接口遇到缺 uploadId 的结束态会话：幂等 204、同步记录明确原因、不调用 OSS。
    warnSpy.mockClear();
    ossFake.resetCalls();
    const missingCancel = await cancel(missingUploadId.sessionId, cookie);
    expect(missingCancel.status).toBe(204);
    expect(ossFake.calls).toHaveLength(0);
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toMatchObject({
      storageType: 'OSS',
      sessionId: missingUploadId.sessionId,
      status: 'CANCELED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      reason: 'missing_upload_id',
    });

    // 有 uploadId 但缺对象键：返回 missing_object_key 且告警。
    const missingObjectKey = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'EXPIRED',
      ossObjectKey: null,
    });
    warnSpy.mockClear();
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(missingObjectKey.sessionId)).toBe(
      'missing_object_key',
    );
    expect(ossFake.calls).toHaveLength(0);
    expect(findWarnLog('OSS 上传会话缺少对象键，无法调用 AbortMultipartUpload')).toMatchObject({
      storageType: 'OSS',
      sessionId: missingObjectKey.sessionId,
      status: 'EXPIRED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      reason: 'missing_object_key',
    });

    // 已成功中止（uploadId 与对象键均清空）的非 0 字节会话：skipped，不告警。
    const cleared = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    warnSpy.mockClear();
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(cleared.sessionId)).toBe('skipped');
    expect(ossFake.calls).toHaveLength(0);
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toBeUndefined();
    expect(findWarnLog('OSS 上传会话缺少对象键，无法调用 AbortMultipartUpload')).toBeUndefined();

    // 0 字节会话（无 uploadId、保留对象键）：skipped，不告警。
    const zeroByte = await seedOssSession(userId, {
      totalSize: 0,
      chunkSize: 4,
      status: 'CANCELED',
      ossUploadId: null,
    });
    warnSpy.mockClear();
    ossFake.resetCalls();
    expect(await uploadsService.retryAbortEndedOssSession(zeroByte.sessionId)).toBe('skipped');
    expect(ossFake.calls).toHaveLength(0);
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toBeUndefined();
  });

  it('CANCELED/EXPIRED/FAILED OSS 会话取消幂等：保留原状态、清理残留分片并后台重试中止；已清空/0 字节不调用 OSS', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_ended_idempotent');

    for (const status of ['CANCELED', 'EXPIRED', 'FAILED'] as const) {
      const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4, status });
      await seedChunk(session.sessionId, 0);
      await seedChunk(session.sessionId, 1);
      const uploadId = session.uploadId as string;
      const objectKey = session.objectKey as string;

      ossFake.resetCalls();
      const res = await cancel(session.sessionId, cookie);
      expect({ status, http: res.status }).toEqual({ status, http: 204 });
      await waitForOssAbortCompleted(session.sessionId, uploadId);
      const calls = abortCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        objectKey,
        uploadId,
        input: { objectKey, uploadId },
      });
      expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);

      const row = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: session.sessionId },
      });
      expect(row.status).toBe(status);
      expect(row.ossUploadId).toBeNull();
      expect(row.ossObjectKey).toBeNull();
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

      ossFake.resetCalls();
      const again = await cancel(session.sessionId, cookie);
      expect(again.status).toBe(204);
      expect(abortCalls()).toHaveLength(0);
    }

    // 已成功中止清空（两字段均空）与 0 字节非 0 结束态：幂等 204 且不调用 OSS、不误告警。
    const cleared = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    const zeroByte = await seedOssSession(userId, {
      totalSize: 0,
      chunkSize: 4,
      status: 'EXPIRED',
      ossUploadId: null,
    });
    warnSpy.mockClear();
    ossFake.resetCalls();
    expect((await cancel(cleared.sessionId, cookie)).status).toBe(204);
    expect((await cancel(zeroByte.sessionId, cookie)).status).toBe(204);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: cleared.sessionId } }),
    ).toMatchObject({ status: 'CANCELED', ossUploadId: null, ossObjectKey: null });
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: zeroByte.sessionId } }),
    ).toMatchObject({ status: 'EXPIRED', ossUploadId: null });
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toBeUndefined();
  });

  it('MERGING 返回 409 UPLOAD_IN_PROGRESS、COMPLETED 返回 409 CONFLICT，不调用 Abort 且保留会话/分片/文件', async () => {
    const { userId, cookie } = await setupUser('cancel_oss_reject_states');

    const merging = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'MERGING',
    });
    await seedChunk(merging.sessionId, 0);
    await seedChunk(merging.sessionId, 1);
    const mergingBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: merging.sessionId },
    });
    ossFake.resetCalls();
    const mergingRes = await cancel(merging.sessionId, cookie);
    expect(mergingRes.status).toBe(409);
    expect(mergingRes.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: merging.sessionId } }),
    ).toEqual(mergingBefore);
    expect(await prisma.uploadChunk.count({ where: { sessionId: merging.sessionId } })).toBe(2);

    const completed = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      status: 'COMPLETED',
    });
    await seedChunk(completed.sessionId, 0);
    const file = await prisma.file.create({
      data: {
        originalName: `已完成-${completed.sessionId.slice(0, 8)}.pdf`,
        storageType: 'OSS',
        storageKey: completed.objectKey as string,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: BigInt(8),
        uploaderId: userId,
        uploaderUsername: 'cancel_oss_reject_states',
      },
    });
    await prisma.uploadSession.update({
      where: { id: completed.sessionId },
      data: { completedFileId: file.id },
    });
    const completedBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: completed.sessionId },
    });
    ossFake.resetCalls();
    const completedRes = await cancel(completed.sessionId, cookie);
    expect(completedRes.status).toBe(409);
    expect(completedRes.body).toMatchObject({ code: 'CONFLICT' });
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: completed.sessionId } }),
    ).toEqual(completedBefore);
    expect(await prisma.uploadChunk.count({ where: { sessionId: completed.sessionId } })).toBe(1);
    expect(await prisma.file.findUnique({ where: { id: file.id } })).not.toBeNull();
  });

  it('归属与认证：非本人/不存在 404、匿名 401，不调用 Abort 且会话/分片保持不变', async () => {
    const owner = await setupUser('cancel_oss_owner');
    const other = await setupUser('cancel_oss_other');
    const session = await seedOssSession(owner.userId, { totalSize: 8, chunkSize: 4 });
    await seedChunk(session.sessionId, 0);
    await seedChunk(session.sessionId, 1);
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    ossFake.resetCalls();

    const crossUser = await cancel(session.sessionId, other.cookie);
    expect(crossUser.status).toBe(404);
    expect(crossUser.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const nonexistent = await cancel(randomUUID(), owner.cookie);
    expect(nonexistent.status).toBe(404);
    expect(nonexistent.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const anonymous = await cancel(session.sessionId);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(before);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(2);

    // 会话所有者仍可正常取消；等待后台 Abort 完成后断言最终状态。
    const owned = await cancel(session.sessionId, owner.cookie);
    expect(owned.status).toBe(204);
    await waitForOssAbortCompleted(session.sessionId, uploadId);
    expect(abortCalls()).toHaveLength(1);
    expect(abortCalls()[0]).toMatchObject({
      objectKey,
      uploadId,
      input: { objectKey, uploadId },
    });
    const row = await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } });
    expect(row.status).toBe('CANCELED');
    expect(row.ossUploadId).toBeNull();
    expect(row.ossObjectKey).toBeNull();
  });

  it('本地会话取消行为保持不变，不调用 OSS Abort 且重复取消幂等', async () => {
    const { cookie } = await setupUser('cancel_local_regression');
    await setStorageMode('LOCAL');
    const content = Buffer.from('local-cancel');
    const body = metadata('本地取消回归.bin', content.length);
    const init = await initUpload(cookie, body);
    expect(init.storageType).toBe('LOCAL');
    expect(init.oss).toBeUndefined();

    const digest = md5(content);
    const put = await request(app.getHttpServer())
      .put(`/api/uploads/${init.sessionId}/chunks/0`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', digest)
      .send(content);
    expect(put.status).toBe(200);
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(1);

    ossFake.resetCalls();
    const res = await cancel(init.sessionId, cookie);
    expect(res.status).toBe(204);
    expect(ossFake.calls).toHaveLength(0);

    const row = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: init.sessionId },
    });
    expect(row.status).toBe('CANCELED');
    expect(row.storageType).toBe('LOCAL');
    expect(row.ossUploadId).toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);
    expect(await storage.statChunk(init.sessionId, 0)).toBeNull();

    const again = await cancel(init.sessionId, cookie);
    expect(again.status).toBe(204);
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);
  });
});
