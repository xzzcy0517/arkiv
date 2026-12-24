import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { storageNotConfigured } from '../common/errors/storage-errors';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { StorageService } from '../storage/storage.types';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { CleanupService } from './cleanup.service';

const BUCKET = 'arkiv-orphan-cleanup-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tOrphanCleanupKeyId1234';
const PERMANENT_ACCESS_KEY_SECRET = 'orphan-cleanup-secret-marker';
const TEMP_SECURITY_TOKEN = 'orphan-cleanup-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.orphan-cleanup.example.com';
const UPLOAD_PREFIX = 'dev/';
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** 与会话保留 TTL 一致：测试使用 1 天，便于构造超阈值孤儿与未超阈值任务。 */
const UPLOAD_SESSION_TTL_DAYS = 1;
/** 与实现中的单次孤儿任务中止上限保持一致。 */
const ORPHAN_ABORT_LIMIT = 50;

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
type LogFields = Record<string, unknown>;

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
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

async function createApp(
  ossFake: OssFakeClient,
  appConfig: AppConfigService,
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OSS_CLIENT)
    .useValue(ossFake)
    .overrideProvider(AppConfigService)
    .useValue(appConfig)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return app;
}

describe('清理任务：孤儿 OSS 分片上传任务清理（TODO 3.14）', () => {
  let ossFake: OssFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let cleanupService: CleanupService;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let listObjectsSpy: jest.Mock;
  let listBucketsSpy: jest.Mock;

  jest.setTimeout(30_000);

  beforeAll(async () => {
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined);
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({ bucket: BUCKET });
    listObjectsSpy = jest.fn();
    listBucketsSpy = jest.fn();
    // 断言清理任务绝不依赖 ListObjects / ListBuckets（RAM 策略未授予，OSS 客户端也无此接口）。
    Object.assign(ossFake, {
      listObjects: listObjectsSpy,
      listBuckets: listBucketsSpy,
    });
    app = await createApp(ossFake, createAppConfig());
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    cleanupService = app.get(CleanupService);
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
    listObjectsSpy.mockClear();
    listBucketsSpy.mockClear();
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  afterEach(() => {
    expect(listObjectsSpy).not.toHaveBeenCalled();
    expect(listBucketsSpy).not.toHaveBeenCalled();
    expect(
      ossFake.calls.every(
        (call) =>
          call.operation === 'listMultipartUploads' || call.operation === 'abortMultipartUpload',
      ),
    ).toBe(true);
  });

  async function createUser(username: string): Promise<{ id: bigint; username: string }> {
    return prisma.user.create({
      data: { username, passwordHash: 'hash', role: 'SUB_ADMIN' },
      select: { id: true, username: true },
    });
  }

  async function seedOssSession(options: {
    userId: bigint;
    uploadId: string;
    objectKey: string;
    status: SessionStatus;
    expiresAt?: Date;
  }): Promise<string> {
    const sessionId = randomUUID();
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId: options.userId,
        fingerprint: sha256(`orphan-fingerprint:${sessionId}`),
        originalName: `孤儿清理-${sessionId.slice(0, 8)}.pdf`,
        totalSize: BigInt(8),
        chunkSize: 4,
        totalChunks: 2,
        fileHash: sha256(`orphan-file:${sessionId}`),
        storageType: 'OSS',
        ossUploadId: options.uploadId,
        ossObjectKey: options.objectKey,
        ossBucket: BUCKET,
        fileCrc64: '123456789',
        status: options.status,
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return sessionId;
  }

  function seedUpload(objectKey: string, uploadId: string, initiated: Date | string): string {
    return ossFake.seedMultipartUpload({
      objectKey,
      uploadId,
      initiated: typeof initiated === 'string' ? initiated : initiated.toISOString(),
    });
  }

  function abortCalls() {
    return ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload');
  }

  function listCalls() {
    return ossFake.calls.filter((call) => call.operation === 'listMultipartUploads');
  }

  function findLog(spy: jest.SpyInstance, message: string): LogFields | undefined {
    const calls = spy.mock.calls as unknown as Array<[LogFields, unknown]>;
    return calls.find(([, msg]) => msg === message)?.[0];
  }

  function findLogs(spy: jest.SpyInstance, message: string): LogFields[] {
    const calls = spy.mock.calls as unknown as Array<[LogFields, unknown]>;
    return calls.filter(([, msg]) => msg === message).map(([fields]) => fields);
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
      TEMP_SECURITY_TOKEN,
      'orphanSignatureValue',
      'orphanAuthorizationSignature',
      'orphan-cleanup-secret-marker',
    ]) {
      expect(text).not.toContain(marker);
    }
    expect(text).not.toContain('LTAI');
    expect(text).not.toContain('secret-marker');
  }

  function stepOf(stats: NonNullable<Awaited<ReturnType<CleanupService['runCleanup']>>>) {
    return stats.steps.find((step) => step.step === 'cleanupOrphanOssUploads');
  }

  it('按前缀分页扫描超过 1000 个上传任务：清理超阈值孤儿，保留未超阈值任务', async () => {
    const now = Date.now();
    const freshInitiated = new Date(now - HOUR_MS).toISOString();
    const oldInitiated = new Date(now - 2 * DAY_MS).toISOString();

    for (let index = 0; index < 1000; index += 1) {
      seedUpload(
        `${UPLOAD_PREFIX}fresh/${String(index).padStart(4, '0')}.pdf`,
        `fresh-upload-${index}`,
        freshInitiated,
      );
    }
    seedUpload(`${UPLOAD_PREFIX}old/001.pdf`, 'old-upload-1', oldInitiated);
    seedUpload(`${UPLOAD_PREFIX}old/002.pdf`, 'old-upload-2', oldInitiated);
    ossFake.resetCalls();

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedOrphanOssUploads: 1002,
      orphanOssUploads: 2,
      failedOrphanOssAborts: 0,
      skippedOrphanOssUploads: 1000,
      deferredOrphanOssUploads: 0,
    });
    expect(stepOf(stats!)).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      outcome: 'success',
      stats: {
        scannedOrphanOssUploads: 1002,
        orphanOssUploads: 2,
        skippedOrphanOssUploads: 1000,
      },
    });

    // 分页：第一页 1000 条均为未超阈值；第二页通过 NextKeyMarker/NextUploadIdMarker 继续。
    const pages = listCalls();
    expect(pages).toHaveLength(2);
    expect(pages[0].input).toMatchObject({
      prefix: UPLOAD_PREFIX,
      maxUploads: 1000,
    });
    expect(pages[0].input).not.toHaveProperty('keyMarker');
    expect(pages[1].input).toMatchObject({
      prefix: UPLOAD_PREFIX,
      maxUploads: 1000,
      keyMarker: `${UPLOAD_PREFIX}fresh/0999.pdf`,
      uploadIdMarker: 'fresh-upload-999',
    });

    const abortedIds = abortCalls().map((call) => call.uploadId);
    expect(abortedIds.sort()).toEqual(['old-upload-1', 'old-upload-2']);
    for (const call of abortCalls()) {
      expect(call.input).toEqual({
        objectKey: call.objectKey,
        uploadId: call.uploadId,
      });
    }

    const remaining = ossFake.getMultipartUploads();
    expect(remaining).toHaveLength(1000);
    expect(remaining.every((upload) => upload.key.startsWith(`${UPLOAD_PREFIX}fresh/`))).toBe(true);

    // 扫描汇总日志计数正确，且不泄露凭证。
    const scanSummaryLog = findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成');
    expect(typeof scanSummaryLog?.durationMs).toBe('number');
    expect(scanSummaryLog).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      storageType: 'OSS',
      prefix: UPLOAD_PREFIX,
      pages: 2,
      scanned: 1002,
      skipped: 1000,
      skippedActive: 0,
      skippedRecent: 1000,
      skippedOutsidePrefix: 0,
      skippedInvalid: 0,
      eligible: 2,
      aborted: 2,
      noSuchUpload: 0,
      failed: 0,
      deferred: 0,
      truncated: false,
      outcome: 'success',
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('单次最多中止 50 个孤儿任务，超出限制的部分留待下次清理', async () => {
    const oldInitiated = new Date(Date.now() - 2 * DAY_MS).toISOString();
    for (let index = 0; index < ORPHAN_ABORT_LIMIT + 5; index += 1) {
      seedUpload(
        `${UPLOAD_PREFIX}orphan/${String(index).padStart(3, '0')}.pdf`,
        `orphan-upload-${index}`,
        oldInitiated,
      );
    }
    ossFake.resetCalls();

    const first = await cleanupService.runCleanup('manual');
    expect(first).not.toBeNull();
    expect(first).toMatchObject({
      failedSteps: 0,
      scannedOrphanOssUploads: 55,
      orphanOssUploads: ORPHAN_ABORT_LIMIT,
      failedOrphanOssAborts: 0,
      skippedOrphanOssUploads: 0,
      deferredOrphanOssUploads: 5,
    });
    expect(stepOf(first!)).toMatchObject({
      outcome: 'success',
      stats: {
        scannedOrphanOssUploads: 55,
        orphanOssUploads: ORPHAN_ABORT_LIMIT,
        deferredOrphanOssUploads: 5,
      },
    });
    expect(abortCalls()).toHaveLength(ORPHAN_ABORT_LIMIT);
    expect(ossFake.getMultipartUploads()).toHaveLength(5);
    expect(findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成')).toMatchObject({
      scanned: 55,
      eligible: 55,
      aborted: ORPHAN_ABORT_LIMIT,
      deferred: 5,
      abortLimit: ORPHAN_ABORT_LIMIT,
    });

    const second = await cleanupService.runCleanup('manual');
    expect(second).not.toBeNull();
    expect(second).toMatchObject({
      failedSteps: 0,
      scannedOrphanOssUploads: 5,
      orphanOssUploads: 5,
      failedOrphanOssAborts: 0,
      skippedOrphanOssUploads: 0,
      deferredOrphanOssUploads: 0,
    });
    expect(abortCalls()).toHaveLength(55);
    expect(ossFake.getMultipartUploads()).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('跳过 ACTIVE/MERGING 活动会话对应的上传任务，只清理无活动会话的孤儿并保留前缀外对象', async () => {
    const user = await createUser('orphan_active_user');
    const oldInitiated = new Date(Date.now() - 2 * DAY_MS).toISOString();

    const activeKey = `${UPLOAD_PREFIX}files/active.pdf`;
    const activeUploadId = seedUpload(activeKey, 'active-upload-1', oldInitiated);
    const activeSessionId = await seedOssSession({
      userId: user.id,
      uploadId: activeUploadId,
      objectKey: activeKey,
      status: 'ACTIVE',
    });
    const mergingKey = `${UPLOAD_PREFIX}files/merging.pdf`;
    const mergingUploadId = seedUpload(mergingKey, 'merging-upload-1', oldInitiated);
    const mergingSessionId = await seedOssSession({
      userId: user.id,
      uploadId: mergingUploadId,
      objectKey: mergingKey,
      status: 'MERGING',
    });
    const orphanKey = `${UPLOAD_PREFIX}files/orphan.pdf`;
    const orphanUploadId = seedUpload(orphanKey, 'orphan-upload-1', oldInitiated);
    const outsideKey = 'other-prefix/files/outside.pdf';
    const outsideUploadId = seedUpload(outsideKey, 'outside-upload-1', oldInitiated);
    ossFake.resetCalls();

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedOrphanOssUploads: 3,
      orphanOssUploads: 1,
      failedOrphanOssAborts: 0,
      skippedOrphanOssUploads: 2,
      deferredOrphanOssUploads: 0,
    });
    expect(stepOf(stats!)).toMatchObject({
      outcome: 'success',
      stats: {
        scannedOrphanOssUploads: 3,
        orphanOssUploads: 1,
        skippedOrphanOssUploads: 2,
      },
    });

    // 只扫描配置前缀；仅无活动会话的孤儿被中止。
    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0].input).toMatchObject({ prefix: UPLOAD_PREFIX, maxUploads: 1000 });
    const aborted = abortCalls();
    expect(aborted).toHaveLength(1);
    expect(aborted[0]).toMatchObject({
      objectKey: orphanKey,
      uploadId: orphanUploadId,
      input: { objectKey: orphanKey, uploadId: orphanUploadId },
    });

    const remainingIds = ossFake.getMultipartUploads().map((upload) => upload.uploadId);
    expect(remainingIds).toEqual(
      expect.arrayContaining([activeUploadId, mergingUploadId, outsideUploadId]),
    );
    expect(remainingIds).not.toContain(orphanUploadId);
    expect(remainingIds).toHaveLength(3);

    // 活动会话记录不受影响（ACTIVE/MERGING 状态保持，uploadId 保留）。
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: activeSessionId } })).status,
    ).toBe('ACTIVE');
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: mergingSessionId } })).status,
    ).toBe('MERGING');

    expect(findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成')).toMatchObject({
      pages: 1,
      scanned: 3,
      skipped: 2,
      skippedActive: 2,
      skippedRecent: 0,
      skippedOutsidePrefix: 0,
      eligible: 1,
      aborted: 1,
      failed: 0,
      deferred: 0,
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('防御性校验：即使列表返回前缀外对象也绝不中止', async () => {
    const oldInitiated = new Date(Date.now() - 2 * DAY_MS).toISOString();
    seedUpload(`${UPLOAD_PREFIX}inside.pdf`, 'inside-upload-1', oldInitiated);
    seedUpload('other/outside.pdf', 'outside-upload-1', oldInitiated);
    const listSpy = jest.spyOn(ossFake, 'listMultipartUploads').mockResolvedValueOnce({
      uploads: [
        { key: 'other/outside.pdf', uploadId: 'outside-upload-1', initiated: oldInitiated },
        {
          key: `${UPLOAD_PREFIX}inside.pdf`,
          uploadId: 'inside-upload-1',
          initiated: oldInitiated,
        },
      ],
      isTruncated: false,
      maxUploads: 1000,
    });
    ossFake.resetCalls();

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        scannedOrphanOssUploads: 2,
        orphanOssUploads: 1,
        failedOrphanOssAborts: 0,
        skippedOrphanOssUploads: 1,
      });
      expect(listSpy).toHaveBeenCalledTimes(1);
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ prefix: UPLOAD_PREFIX, maxUploads: 1000 }),
      );
      const aborted = abortCalls();
      expect(aborted).toHaveLength(1);
      expect(aborted[0].uploadId).toBe('inside-upload-1');
      const remainingIds = ossFake.getMultipartUploads().map((upload) => upload.uploadId);
      expect(remainingIds).toContain('outside-upload-1');
      expect(remainingIds).not.toContain('inside-upload-1');
      expect(findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成')).toMatchObject({
        scanned: 2,
        skippedOutsidePrefix: 1,
        aborted: 1,
        failed: 0,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listSpy.mockRestore();
    }
  });

  it('保留未超过阈值任务并跳过 Initiated 非法的任务', async () => {
    const now = Date.now();
    seedUpload(`${UPLOAD_PREFIX}old.pdf`, 'old-upload', new Date(now - 2 * DAY_MS));
    seedUpload(`${UPLOAD_PREFIX}fresh.pdf`, 'fresh-upload', new Date(now - HOUR_MS));
    const listSpy = jest.spyOn(ossFake, 'listMultipartUploads').mockResolvedValueOnce({
      uploads: [
        {
          key: `${UPLOAD_PREFIX}old.pdf`,
          uploadId: 'old-upload',
          initiated: new Date(now - 2 * DAY_MS).toISOString(),
        },
        {
          key: `${UPLOAD_PREFIX}fresh.pdf`,
          uploadId: 'fresh-upload',
          initiated: new Date(now - HOUR_MS).toISOString(),
        },
        {
          key: `${UPLOAD_PREFIX}bad-initiated.pdf`,
          uploadId: 'bad-initiated-upload',
          initiated: 'not-a-valid-date',
        },
        {
          key: `${UPLOAD_PREFIX}missing-initiated.pdf`,
          uploadId: 'missing-initiated-upload',
        },
      ],
      isTruncated: false,
      maxUploads: 1000,
    });
    ossFake.resetCalls();

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        scannedOrphanOssUploads: 4,
        orphanOssUploads: 1,
        failedOrphanOssAborts: 0,
        skippedOrphanOssUploads: 3,
        deferredOrphanOssUploads: 0,
      });
      const aborted = abortCalls();
      expect(aborted).toHaveLength(1);
      expect(aborted[0].uploadId).toBe('old-upload');
      expect(ossFake.getMultipartUploads().map((upload) => upload.uploadId)).toContain(
        'fresh-upload',
      );
      expect(findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成')).toMatchObject({
        scanned: 4,
        skipped: 3,
        skippedRecent: 1,
        skippedInvalid: 2,
        aborted: 1,
        failed: 0,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listSpy.mockRestore();
    }
  });

  it('单个 Abort 失败不影响其他任务、NoSuchUpload 视为成功，失败日志截断脱敏', async () => {
    const oldInitiated = new Date(Date.now() - 2 * DAY_MS).toISOString();
    const normal1 = seedUpload(`${UPLOAD_PREFIX}001.pdf`, 'normal-1', oldInitiated);
    const failing = seedUpload(`${UPLOAD_PREFIX}002.pdf`, 'failing-1', oldInitiated);
    const noSuch = seedUpload(`${UPLOAD_PREFIX}003.pdf`, 'nosuch-1', oldInitiated);
    const normal2 = seedUpload(`${UPLOAD_PREFIX}004.pdf`, 'normal-2', oldInitiated);
    const sensitiveMessage =
      `ServiceUnavailable AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `x-oss-security-token=${TEMP_SECURITY_TOKEN} Signature=orphanSignatureValue ` +
      `Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:orphanAuthorizationSignature ` +
      `payload=${'x'.repeat(600)}`;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      uploadId: failing,
      requestId: 'orphan-abort-503',
      retryable: true,
      message: sensitiveMessage,
    });
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'NoSuchUpload',
      status: 404,
      uploadId: noSuch,
      requestId: 'orphan-abort-nosuch',
      retryable: false,
      message: 'NoSuchUpload: upload already gone',
    });
    ossFake.resetCalls();

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedOrphanOssUploads: 4,
      orphanOssUploads: 3,
      failedOrphanOssAborts: 1,
      skippedOrphanOssUploads: 0,
      deferredOrphanOssUploads: 0,
    });
    expect(stepOf(stats!)).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      outcome: 'success',
      stats: {
        scannedOrphanOssUploads: 4,
        orphanOssUploads: 3,
        failedOrphanOssAborts: 1,
      },
    });

    const aborted = abortCalls();
    expect(aborted).toHaveLength(4);
    expect(aborted.map((call) => call.uploadId).sort()).toEqual(
      [normal1, failing, noSuch, normal2].sort(),
    );
    const remainingIds = ossFake.getMultipartUploads().map((upload) => upload.uploadId);
    expect(remainingIds).toContain(failing);
    expect(remainingIds).not.toContain(normal1);
    expect(remainingIds).not.toContain(normal2);

    // 仅 failing 记录失败日志；NoSuchUpload 计入成功，不记录失败。
    const failureLogs = findLogs(warnSpy, '中止孤儿 OSS 分片上传任务失败');
    expect(failureLogs).toHaveLength(1);
    const failureLog = failureLogs[0];
    expect(failureLog).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      storageType: 'OSS',
      objectKey: `${UPLOAD_PREFIX}002.pdf`,
      uploadId: failing,
      operation: 'abortOrphanOssUpload',
      outcome: 'failure',
      ossCode: 'ServiceUnavailable',
      requestId: 'orphan-abort-503',
      retryable: true,
    });
    expect(typeof failureLog.err).toBe('string');
    expect((failureLog.err as string).length).toBeLessThanOrEqual(512);
    expectNoCredentialLeaks(failureLog.err as string);

    expect(findLog(infoSpy, '孤儿 OSS 分片上传任务扫描完成')).toMatchObject({
      scanned: 4,
      eligible: 4,
      aborted: 3,
      noSuchUpload: 1,
      failed: 1,
      deferred: 0,
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('Abort 抛出原始长错误时失败日志截断脱敏，且不中断其他任务', async () => {
    const oldInitiated = new Date(Date.now() - 2 * DAY_MS).toISOString();
    const failing = seedUpload(`${UPLOAD_PREFIX}fail-raw.pdf`, 'fail-raw-1', oldInitiated);
    const normal = seedUpload(`${UPLOAD_PREFIX}normal.pdf`, 'normal-raw-1', oldInitiated);
    const sensitiveReason =
      `abort raw failure ${'x'.repeat(600)}\n` +
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:orphanAuthorizationSignature ` +
      `Signature=orphanSignatureValue AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`;
    const abortSpy = jest
      .spyOn(ossFake, 'abortMultipartUpload')
      .mockImplementationOnce(() => Promise.reject(new Error(sensitiveReason)));
    ossFake.resetCalls();

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        scannedOrphanOssUploads: 2,
        orphanOssUploads: 1,
        failedOrphanOssAborts: 1,
        skippedOrphanOssUploads: 0,
      });
      expect(abortSpy).toHaveBeenCalledTimes(2);
      const failedCall = abortSpy.mock.calls.find(
        ([input]) => (input as { uploadId?: string }).uploadId === failing,
      );
      expect(failedCall).toBeDefined();

      const failureLog = findLog(warnSpy, '中止孤儿 OSS 分片上传任务失败');
      expect(failureLog).toMatchObject({
        step: 'cleanupOrphanOssUploads',
        storageType: 'OSS',
        objectKey: `${UPLOAD_PREFIX}fail-raw.pdf`,
        uploadId: failing,
        operation: 'abortOrphanOssUpload',
        outcome: 'failure',
      });
      expect(typeof failureLog?.err).toBe('string');
      expect((failureLog!.err as string).length).toBeLessThanOrEqual(512);
      expect((failureLog!.err as string).endsWith('…')).toBe(true);
      expectNoCredentialLeaks(failureLog!.err as string);

      // 另一任务仍正常完成清理（第一次 mock 只影响其中一个调用，另一个调用走真实 fake 实现）。
      const remainingIds = ossFake.getMultipartUploads().map((upload) => upload.uploadId);
      expect(remainingIds).not.toContain(normal);
      expect(remainingIds).toContain(failing);
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      abortSpy.mockRestore();
    }
  });

  it('ListMultipartUploads 失败时本步骤失败隔离、原因截断脱敏，其他清理步骤继续', async () => {
    const user = await createUser('orphan_list_fail_user');
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('orphan-list-fail-auth'),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const sensitiveReason =
      `ListMultipartUploads 失败 ${'x'.repeat(600)}\n` +
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:orphanAuthorizationSignature ` +
      `Signature=orphanSignatureValue&OSSAccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`;
    const listSpy = jest
      .spyOn(ossFake, 'listMultipartUploads')
      .mockRejectedValueOnce(new Error(sensitiveReason));

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 1,
        scannedOrphanOssUploads: 0,
        orphanOssUploads: 0,
        failedOrphanOssAborts: 0,
        expiredAuthSessions: 1,
      });
      const step = stepOf(stats!);
      expect(step).toMatchObject({
        step: 'cleanupOrphanOssUploads',
        outcome: 'failure',
        stats: {},
      });
      expect(typeof step?.err).toBe('string');
      expect(step!.err!.length).toBeLessThanOrEqual(512);
      expect(step!.err!.endsWith('…')).toBe(true);
      expectNoCredentialLeaks(step!.err!);
      expect(abortCalls()).toHaveLength(0);
      expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();

      const failureLog = findLog(errorSpy, '清理步骤失败');
      expect(failureLog).toMatchObject({
        step: 'cleanupOrphanOssUploads',
        outcome: 'failure',
        err: step!.err,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listSpy.mockRestore();
    }
  });

  it('OSS 配置未就绪（STORAGE_NOT_CONFIGURED）时安全跳过，不记失败也不调用 Abort', async () => {
    const listSpy = jest
      .spyOn(ossFake, 'listMultipartUploads')
      .mockRejectedValueOnce(storageNotConfigured());
    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        scannedOrphanOssUploads: 0,
        orphanOssUploads: 0,
        failedOrphanOssAborts: 0,
      });
      expect(stepOf(stats!)).toMatchObject({
        step: 'cleanupOrphanOssUploads',
        outcome: 'success',
        stats: {},
      });
      expect(abortCalls()).toHaveLength(0);
      expect(findLog(infoSpy, 'OSS 配置未就绪，跳过孤儿 OSS 分片上传任务清理')).toMatchObject({
        step: 'cleanupOrphanOssUploads',
        storageType: 'OSS',
        outcome: 'skipped',
        reason: 'storage_not_configured',
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listSpy.mockRestore();
    }
  });
});
