import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { UploadsService } from '../uploads/uploads.service';
import { CleanupService } from './cleanup.service';

const BUCKET = 'arkiv-cleanup-oss-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCleanupPermanentKeyId1234';
const PERMANENT_ACCESS_KEY_SECRET = 'cleanup-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.cleanupTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'cleanup-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'cleanup-temp-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.cleanup.example.com';
const UPLOAD_PREFIX = 'dev/';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** 本套件使用较短的会话保留 TTL，便于验证已结束会话记录保留策略。 */
const UPLOAD_SESSION_TTL_DAYS = 1;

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
type StorageKind = 'LOCAL' | 'OSS';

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
    UPLOAD_SESSION_TTL_DAYS: String(UPLOAD_SESSION_TTL_DAYS),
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

describe('清理任务：过期 OSS 会话清理与 Abort 重试（TODO 3.13）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let cleanupService: CleanupService;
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
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    cleanupService = app.get(CleanupService);
    uploadsService = app.get(UploadsService);
  });

  afterAll(async () => {
    await app.close();
    debugSpy.mockRestore();
    infoSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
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

  async function createUser(username: string): Promise<{ id: bigint; username: string }> {
    return prisma.user.create({
      data: { username, passwordHash: 'hash', role: 'SUB_ADMIN' },
      select: { id: true, username: true },
    });
  }

  async function seedSession(
    userId: bigint,
    options: {
      storageType?: StorageKind;
      status?: SessionStatus;
      totalSize?: number;
      chunkSize?: number;
      expiresAt?: Date;
      updatedAt?: Date;
      /** 显式传 null 模拟 0 字节/已清空 uploadId；未传时按 OSS 且非 0 字节自动生成并注册 fake 任务。 */
      ossUploadId?: string | null;
      /** 显式传 null 模拟缺少对象键的异常会话。 */
      ossObjectKey?: string | null;
      registerFakeUpload?: boolean;
      /** 创建的分片记录数量（默认等于 totalChunks，0 字节为 0）。 */
      chunkCount?: number;
    } = {},
  ): Promise<{
    sessionId: string;
    uploadId: string | null;
    objectKey: string | null;
    totalChunks: number;
    chunkSize: number;
  }> {
    const storageType = options.storageType ?? 'OSS';
    const sessionId = randomUUID();
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = totalSize > 0 ? Math.ceil(totalSize / chunkSize) : 0;
    const objectKey =
      storageType === 'OSS'
        ? options.ossObjectKey === undefined
          ? `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`
          : options.ossObjectKey
        : null;
    const requestedUploadId =
      storageType === 'OSS'
        ? options.ossUploadId === undefined
          ? totalChunks > 0
            ? `cleanup-upload-${randomUUID()}`
            : null
          : options.ossUploadId
        : null;
    const uploadId =
      requestedUploadId && objectKey && options.registerFakeUpload !== false
        ? ossFake.seedMultipartUpload({
            objectKey,
            uploadId: requestedUploadId,
            initiated: new Date().toISOString(),
          })
        : requestedUploadId;

    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: `清理测试-${sessionId.slice(0, 8)}.pdf`,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: storageType === 'OSS' ? BUCKET : null,
        ...(storageType === 'OSS' ? { fileCrc64: '123456789' } : {}),
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    if (options.updatedAt) {
      await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${options.updatedAt} WHERE id = ${sessionId}`;
    }
    const chunkCount = options.chunkCount ?? totalChunks;
    for (let index = 0; index < chunkCount; index += 1) {
      const checksum = md5(`chunk:${sessionId}:${index}`);
      await prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex: index,
          chunkSize,
          checksum,
          ...(storageType === 'OSS' ? { etag: checksum } : {}),
          storageKey:
            storageType === 'OSS'
              ? `oss-parts/${sessionId}/${index}`
              : `chunks/${sessionId}/${index}.part`,
        },
      });
    }
    return { sessionId, uploadId, objectKey, totalChunks, chunkSize };
  }

  function abortCalls() {
    return ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload');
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
    expect(text).not.toContain('cleanupAuthorizationSignature');
    expect(text).not.toContain('cleanupSignatureValue');
  }

  function findWarnLog(message: string): Record<string, unknown> | undefined {
    const calls = warnSpy.mock.calls as unknown as Array<[Record<string, unknown>, unknown]>;
    return calls.find(([, msg]) => msg === message)?.[0];
  }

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

  it('过期 ACTIVE OSS 会话被标记 EXPIRED、删除分片记录并调用 Abort；活跃会话与本地清理步骤不受影响', async () => {
    const user = await createUser('cleanup_oss_expire');
    const now = Date.now();
    const ossExpired = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now - 60_000),
      chunkCount: 2,
    });
    const ossFresh = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now + HOUR_MS),
      chunkCount: 1,
    });
    const localContent = Buffer.from('local-expired-chunk');
    const localExpired = await seedSession(user.id, {
      storageType: 'LOCAL',
      status: 'ACTIVE',
      totalSize: localContent.length,
      chunkSize: localContent.length,
      expiresAt: new Date(now - 60_000),
      chunkCount: 1,
    });
    await storage.writeChunk(localExpired.sessionId, 0, Readable.from([localContent]));

    ossFake.resetCalls();
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      expiredSessions: 2,
      expiredOssSessions: 1,
      abortedOssSessions: 1,
      failedOssAborts: 0,
      skippedOssAborts: 0,
    });

    // 过期 OSS 会话：EXPIRED、分片记录删除、Abort 调用成功并清空 uploadId/对象键。
    const expiredRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: ossExpired.sessionId },
    });
    expect(expiredRow).toMatchObject({
      status: 'EXPIRED',
      storageType: 'OSS',
      ossUploadId: null,
      ossObjectKey: null,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: ossExpired.sessionId } })).toBe(0);
    const calls = abortCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      objectKey: ossExpired.objectKey,
      uploadId: ossExpired.uploadId,
      input: { objectKey: ossExpired.objectKey, uploadId: ossExpired.uploadId },
    });
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(
      ossExpired.uploadId,
    );
    // 孤儿分片扫描步骤会调用 ListMultipartUploads，但除 Abort 外不得发起其他 OSS 操作。
    expect(
      ossFake.calls.every(
        (call) =>
          call.operation === 'abortMultipartUpload' || call.operation === 'listMultipartUploads',
      ),
    ).toBe(true);

    // 未过期 OSS 会话不受影响。
    const freshRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: ossFresh.sessionId },
    });
    expect(freshRow).toMatchObject({
      status: 'ACTIVE',
      ossUploadId: ossFresh.uploadId,
      ossObjectKey: ossFresh.objectKey,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: ossFresh.sessionId } })).toBe(1);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(ossFresh.uploadId);

    // 本地过期会话清理步骤保持原有行为（EXPIRED、分片记录与磁盘分片清理）。
    const localRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: localExpired.sessionId },
    });
    expect(localRow.status).toBe('EXPIRED');
    expect(await prisma.uploadChunk.count({ where: { sessionId: localExpired.sessionId } })).toBe(
      0,
    );
    expect(await storage.statChunk(localExpired.sessionId, 0)).toBeNull();
    expect(stats!.steps.find((step) => step.step === 'expireUploadSessions')).toMatchObject({
      outcome: 'success',
      stats: { expiredSessions: 1 },
    });
    expect(stats!.steps.find((step) => step.step === 'cleanupOssUploadSessions')).toMatchObject({
      outcome: 'success',
      stats: {
        expiredSessions: 1,
        expiredOssSessions: 1,
        abortedOssSessions: 1,
      },
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('过期 OSS 会话 Abort 首次失败保留 uploadId/对象键与记录；下次清理重试成功；日志脱敏', async () => {
    const user = await createUser('cleanup_oss_abort_retry');
    const session = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() - 60_000),
      chunkCount: 2,
    });
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;
    const sensitiveMessage =
      `network error AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `x-oss-security-token=${TEMP_SECURITY_TOKEN} Signature=cleanupSignatureValue ` +
      `Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupAuthorizationSignature`;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'network',
      code: 'ECONNRESET',
      message: sensitiveMessage,
      requestId: 'cleanup-abort-network-1',
      retryable: true,
    });
    ossFake.resetCalls();

    const firstStats = await cleanupService.runCleanup('manual');
    expect(firstStats).not.toBeNull();
    expect(firstStats).toMatchObject({
      failedSteps: 0,
      expiredSessions: 1,
      expiredOssSessions: 1,
      abortedOssSessions: 0,
      failedOssAborts: 1,
      skippedOssAborts: 0,
    });
    expect(abortCalls()).toHaveLength(1);
    const failedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(failedRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    const failureLog = findWarnLog('OSS 分片上传任务中止失败，会话保留待清理信息');
    expect(failureLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey,
      status: 'EXPIRED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      ossCode: 'ECONNRESET',
      retryable: true,
    });
    expect(typeof failureLog?.err).toBe('string');
    expectNoCredentialLeaks(serializedLogs());

    // 后续清理重试：同一会话再次调用 Abort 成功，清空 uploadId/对象键；记录仍按保留期保留。
    ossFake.resetCalls();
    const secondStats = await cleanupService.runCleanup('manual');
    expect(secondStats).not.toBeNull();
    expect(secondStats).toMatchObject({
      failedSteps: 0,
      expiredSessions: 0,
      expiredOssSessions: 0,
      abortedOssSessions: 1,
      failedOssAborts: 0,
    });
    const retriedCalls = abortCalls();
    expect(retriedCalls).toHaveLength(1);
    expect(retriedCalls[0]).toMatchObject({
      objectKey,
      uploadId,
      input: { objectKey, uploadId },
    });
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);
    const clearedRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(clearedRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    expect(serializedLogs()).toContain('已中止 OSS 上传会话的分片上传任务');
    expectNoCredentialLeaks(serializedLogs());
  });

  it('已结束 OSS 会话在确认 Abort 成功前不被保留期清理删除；成功后按策略删除', async () => {
    const user = await createUser('cleanup_oss_ended_retain');
    const oldDate = new Date(Date.now() - 2 * DAY_MS);
    const session = await seedSession(user.id, {
      status: 'CANCELED',
      totalSize: 8,
      chunkSize: 4,
      updatedAt: oldDate,
      chunkCount: 2,
    });
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'cleanup-abort-503',
      retryable: true,
      message: 'ServiceUnavailable during cleanup abort',
    });
    ossFake.resetCalls();

    const failedStats = await cleanupService.runCleanup('manual');
    expect(failedStats).not.toBeNull();
    expect(failedStats).toMatchObject({
      failedSteps: 0,
      deletedEndedSessions: 0,
      abortedOssSessions: 0,
      failedOssAborts: 1,
    });
    expect(abortCalls()).toHaveLength(1);
    const retained = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(retained).toMatchObject({
      status: 'CANCELED',
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);

    // 清理成功后清空 uploadId/对象键，保留期从本次更新重新计算，记录此时仍保留。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const successStats = await cleanupService.runCleanup('manual');
    expect(successStats).not.toBeNull();
    expect(successStats).toMatchObject({
      failedSteps: 0,
      deletedEndedSessions: 0,
      abortedOssSessions: 1,
      failedOssAborts: 0,
    });
    expect(abortCalls()).toHaveLength(1);
    const resolved = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(resolved).toMatchObject({
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(uploadId);

    // 保留期过后无待中止信息，记录可被正常删除。
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${oldDate} WHERE id = ${session.sessionId}`;
    ossFake.resetCalls();
    const deleteStats = await cleanupService.runCleanup('manual');
    expect(deleteStats).not.toBeNull();
    expect(deleteStats?.deletedEndedSessions).toBe(1);
    expect(await prisma.uploadSession.findUnique({ where: { id: session.sessionId } })).toBeNull();
    expect(abortCalls()).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('边界：已完成、已取消/已清空、无 uploadId、0 字节会话不误调 Abort，并按保留策略清理', async () => {
    const user = await createUser('cleanup_oss_boundaries');
    const oldDate = new Date(Date.now() - 2 * DAY_MS);
    const now = Date.now();

    // 已完成 OSS 会话（即使残留 uploadId）无需 Abort，超保留期可删除。
    const completed = await seedSession(user.id, {
      status: 'COMPLETED',
      updatedAt: oldDate,
      registerFakeUpload: false,
    });
    const canceledCleared = await seedSession(user.id, {
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: null,
      updatedAt: oldDate,
      chunkCount: 0,
    });
    const canceledNoUploadId = await seedSession(user.id, {
      status: 'CANCELED',
      ossUploadId: null,
      updatedAt: oldDate,
      chunkCount: 1,
    });
    const zeroByteEnded = await seedSession(user.id, {
      status: 'CANCELED',
      totalSize: 0,
      chunkSize: 4,
      ossUploadId: null,
      updatedAt: oldDate,
      chunkCount: 0,
    });
    const failedNoUploadId = await seedSession(user.id, {
      status: 'FAILED',
      ossUploadId: null,
      updatedAt: oldDate,
      chunkCount: 0,
    });
    const localEnded = await seedSession(user.id, {
      storageType: 'LOCAL',
      status: 'CANCELED',
      updatedAt: oldDate,
      chunkCount: 0,
    });
    const recentEndedOss = await seedSession(user.id, {
      status: 'CANCELED',
      ossUploadId: null,
      ossObjectKey: null,
      updatedAt: new Date(now - 60_000),
      chunkCount: 0,
    });

    // 过期 ACTIVE 边界：0 字节（无需 Abort，skipped）与非 0 字节无 uploadId（missing_upload_id）。
    const expiredZeroByte = await seedSession(user.id, {
      status: 'ACTIVE',
      totalSize: 0,
      chunkSize: 4,
      ossUploadId: null,
      expiresAt: new Date(now - 60_000),
      chunkCount: 0,
    });
    const expiredNoUploadId = await seedSession(user.id, {
      status: 'ACTIVE',
      ossUploadId: null,
      expiresAt: new Date(now - 60_000),
      chunkCount: 1,
    });
    const freshActive = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now + HOUR_MS),
      chunkCount: 1,
    });

    ossFake.resetCalls();
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      expiredSessions: 2,
      expiredOssSessions: 2,
      abortedOssSessions: 0,
      failedOssAborts: 1,
      skippedOssAborts: 1,
      deletedEndedSessions: 6,
    });
    // 无待中止任务：仅孤儿分片扫描步骤可调用 ListMultipartUploads，不得调用 Abort 或其他 OSS 操作。
    expect(ossFake.calls.every((call) => call.operation === 'listMultipartUploads')).toBe(true);
    expect(abortCalls()).toHaveLength(0);

    // 超保留期且无需 Abort 的结束会话均被清理；本地结束会话行为不变。
    for (const session of [
      completed,
      canceledCleared,
      canceledNoUploadId,
      zeroByteEnded,
      failedNoUploadId,
      localEnded,
    ]) {
      expect(
        await prisma.uploadSession.findUnique({ where: { id: session.sessionId } }),
      ).toBeNull();
    }
    expect(
      await prisma.uploadSession.findUnique({ where: { id: recentEndedOss.sessionId } }),
    ).not.toBeNull();

    // 过期 0 字节/无 uploadId 边界：状态标记 EXPIRED，不调用 OSS。
    const expiredZeroRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: expiredZeroByte.sessionId },
    });
    expect(expiredZeroRow).toMatchObject({
      status: 'EXPIRED',
      totalChunks: 0,
      ossUploadId: null,
      ossObjectKey: expiredZeroByte.objectKey,
    });
    const expiredNoUploadIdRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: expiredNoUploadId.sessionId },
    });
    expect(expiredNoUploadIdRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: expiredNoUploadId.objectKey,
    });
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: expiredNoUploadId.sessionId } }),
    ).toBe(0);
    expect(findWarnLog('OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload')).toMatchObject({
      storageType: 'OSS',
      sessionId: expiredNoUploadId.sessionId,
      status: 'EXPIRED',
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      reason: 'missing_upload_id',
    });

    // 未过期活跃会话不受影响。
    const freshRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: freshActive.sessionId },
    });
    expect(freshRow).toMatchObject({
      status: 'ACTIVE',
      ossUploadId: freshActive.uploadId,
      ossObjectKey: freshActive.objectKey,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: freshActive.sessionId } })).toBe(1);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('单个会话 Abort 失败不影响其他会话与后续清理步骤；失败项可在后续重试', async () => {
    const user = await createUser('cleanup_oss_isolation');
    const now = Date.now();
    const failing = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now - 60_000),
      chunkCount: 2,
    });
    const succeeding = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now - 60_000),
      chunkCount: 2,
    });
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('cleanup-oss-expired-auth'),
        expiresAt: new Date(now - 60_000),
      },
    });
    const sensitiveMessage =
      `ServiceUnavailable AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `Signature=cleanupSignatureValue`;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      uploadId: failing.uploadId as string,
      requestId: 'cleanup-isolation-503',
      retryable: true,
      message: sensitiveMessage,
    });
    ossFake.resetCalls();

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      expiredSessions: 2,
      expiredOssSessions: 2,
      abortedOssSessions: 1,
      failedOssAborts: 1,
      expiredAuthSessions: 1,
    });
    expect(abortCalls()).toHaveLength(2);

    const failingRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: failing.sessionId },
    });
    expect(failingRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: failing.uploadId,
      ossObjectKey: failing.objectKey,
    });
    const succeedingRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: succeeding.sessionId },
    });
    expect(succeedingRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: failing.sessionId } })).toBe(0);
    expect(await prisma.uploadChunk.count({ where: { sessionId: succeeding.sessionId } })).toBe(0);

    const uploads = ossFake.getMultipartUploads().map((item) => item.uploadId);
    expect(uploads).toContain(failing.uploadId);
    expect(uploads).not.toContain(succeeding.uploadId);
    expect(serializedLogs()).toContain('OSS 分片上传任务中止失败，会话保留待清理信息');
    expectNoCredentialLeaks(serializedLogs());

    // 故障恢复后下次清理可重试失败项成功。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const retryStats = await cleanupService.runCleanup('manual');
    expect(retryStats).not.toBeNull();
    expect(retryStats).toMatchObject({
      failedSteps: 0,
      abortedOssSessions: 1,
      failedOssAborts: 0,
    });
    expect(abortCalls()).toHaveLength(1);
    const recoveredRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: failing.sessionId },
    });
    expect(recoveredRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
  });

  it('清理步骤异常时记录截断脱敏失败原因并保留会话供下次重试', async () => {
    const user = await createUser('cleanup_oss_exception');
    const session = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() - 60_000),
      chunkCount: 1,
    });
    const uploadId = session.uploadId as string;
    const sensitiveReason =
      `清理异常 ${'x'.repeat(600)}\n` +
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupAuthorizationSignature ` +
      `Signature=cleanupSignatureValue&OSSAccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`;
    const retrySpy = jest
      .spyOn(uploadsService, 'retryAbortEndedOssSession')
      .mockRejectedValueOnce(new Error(sensitiveReason));

    let stats: Awaited<ReturnType<CleanupService['runCleanup']>>;
    try {
      stats = await cleanupService.runCleanup('manual');
    } finally {
      retrySpy.mockRestore();
    }
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      expiredOssSessions: 1,
      abortedOssSessions: 0,
      failedOssAborts: 1,
    });
    expect(abortCalls()).toHaveLength(0);
    expect(ossFake.calls.every((call) => call.operation === 'listMultipartUploads')).toBe(true);
    const retained = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(retained).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: uploadId,
      ossObjectKey: session.objectKey,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    const failureLog = findWarnLog('重试中止 OSS 上传会话异常');
    expect(failureLog).toMatchObject({
      step: 'cleanupOssUploadSessions',
      storageType: 'OSS',
      sessionId: session.sessionId,
      outcome: 'failure',
    });
    const reason = failureLog?.err;
    expect(typeof reason).toBe('string');
    expect((reason as string).length).toBeLessThanOrEqual(512);
    expect((reason as string).endsWith('…')).toBe(true);
    expectNoCredentialLeaks(serializedLogs());

    // 异常恢复后下次清理重试成功。
    ossFake.resetCalls();
    const retryStats = await cleanupService.runCleanup('manual');
    expect(retryStats).not.toBeNull();
    expect(retryStats).toMatchObject({
      failedSteps: 0,
      abortedOssSessions: 1,
      failedOssAborts: 0,
    });
    expect(abortCalls()).toHaveLength(1);
    const cleared = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(cleared).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
  });

  it('清理任务单飞：OSS Abort 执行期间再次触发返回 null，完成后记录正确', async () => {
    const user = await createUser('cleanup_oss_singleflight');
    const session = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() - 60_000),
      chunkCount: 1,
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalAbort = ossFake.abortMultipartUpload.bind(ossFake);
    const abortSpy = jest
      .spyOn(ossFake, 'abortMultipartUpload')
      .mockImplementationOnce(async (input) => {
        await gate;
        await originalAbort(input);
      });
    let abortCallCount = 0;

    try {
      const firstPromise = cleanupService.runCleanup('manual');
      await waitFor(() => abortSpy.mock.calls.length === 1, '等待 OSS Abort 调用超时');
      const second = await cleanupService.runCleanup('manual');
      expect(second).toBeNull();
      release();
      const first = await firstPromise;
      abortCallCount = abortSpy.mock.calls.length;
      expect(first).not.toBeNull();
      expect(first).toMatchObject({
        failedSteps: 0,
        expiredOssSessions: 1,
        abortedOssSessions: 1,
        failedOssAborts: 0,
      });
    } finally {
      abortSpy.mockRestore();
    }

    expect(abortCallCount).toBe(1);
    const row = await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } });
    expect(row).toMatchObject({ status: 'EXPIRED', ossUploadId: null, ossObjectKey: null });
  });

  it('单次清理批量上限与有限并发：超过上限的会话留待下次清理', async () => {
    const user = await createUser('cleanup_oss_batch');
    const batchLimit = 50;
    const total = batchLimit + 1;
    const sessions = [];
    for (let index = 0; index < total; index += 1) {
      sessions.push(
        await seedSession(user.id, {
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() - 60_000),
          chunkCount: 1,
        }),
      );
    }

    let activeCalls = 0;
    let maxConcurrentCalls = 0;
    const originalAbort = ossFake.abortMultipartUpload.bind(ossFake);
    const abortSpy = jest
      .spyOn(ossFake, 'abortMultipartUpload')
      .mockImplementation(async (input) => {
        activeCalls += 1;
        maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls);
        try {
          await new Promise((resolve) => setTimeout(resolve, 5));
          await originalAbort(input);
        } finally {
          activeCalls -= 1;
        }
      });

    try {
      ossFake.resetCalls();
      const firstStats = await cleanupService.runCleanup('manual');
      expect(firstStats).not.toBeNull();
      expect(firstStats).toMatchObject({
        failedSteps: 0,
        expiredSessions: batchLimit,
        expiredOssSessions: batchLimit,
        abortedOssSessions: batchLimit,
        failedOssAborts: 0,
      });
      expect(maxConcurrentCalls).toBeLessThanOrEqual(3);
      expect(maxConcurrentCalls).toBeGreaterThanOrEqual(1);
      expect(abortCalls()).toHaveLength(batchLimit);
      expect(
        await prisma.uploadSession.count({
          where: { userId: user.id, status: 'ACTIVE' },
        }),
      ).toBe(1);

      const secondStats = await cleanupService.runCleanup('manual');
      expect(secondStats).not.toBeNull();
      expect(secondStats).toMatchObject({
        failedSteps: 0,
        expiredOssSessions: 1,
        abortedOssSessions: 1,
        failedOssAborts: 0,
      });
      expect(abortCalls()).toHaveLength(total);
      expect(
        await prisma.uploadSession.count({
          where: { userId: user.id, status: 'EXPIRED', ossUploadId: null },
        }),
      ).toBe(total);
      expect(
        await prisma.uploadSession.count({
          where: { userId: user.id, status: 'EXPIRED', ossUploadId: { not: null } },
        }),
      ).toBe(0);
    } finally {
      abortSpy.mockRestore();
    }
    expect(sessions).toHaveLength(total);
  });
});
