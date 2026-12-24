import { createHash, randomUUID } from 'node:crypto';
import { readdir, utimes } from 'node:fs/promises';
import * as path from 'node:path';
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
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { UploadsService } from '../uploads/uploads.service';
import { CleanupService } from './cleanup.service';

const BUCKET = 'arkiv-cleanup-integration-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCleanupIntegrationKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'cleanup-integration-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.cleanupIntegrationTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'cleanup-integration-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'cleanup-integration-temp-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.cleanup-integration.example.com';
const UPLOAD_PREFIX = 'dev/';
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** 本套件使用 1 天会话保留期，便于验证已结束 OSS 会话的保留/删除顺序。 */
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

const SECRET_MARKERS = [
  PERMANENT_ACCESS_KEY_ID,
  PERMANENT_ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_ID,
  TEMP_ACCESS_KEY_SECRET,
  TEMP_SECURITY_TOKEN,
  'cleanupIntegrationSignature',
  'cleanupIntegrationAuthorization',
];

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
type StorageKind = 'LOCAL' | 'OSS';
type LogFields = Record<string, unknown>;
type FailingStep =
  | 'cleanupOssUploadSessions'
  | 'cleanupStorageDeletionTasks'
  | 'cleanupOrphanOssUploads'
  | 'recoverStaleMerging';

const EXPECTED_STEP_ORDER = [
  'cleanupOssUploadSessions',
  'cleanupStorageDeletionTasks',
  'cleanupOrphanOssUploads',
  'recoverStaleMerging',
  'expireUploadSessions',
  'cleanupEndedSessions',
  'cleanupOrphanChunkDirs',
  'cleanupOrphanFiles',
  'cleanupStaleTempFiles',
  'cleanupExpiredAuthSessions',
];

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
}

function createAppConfig(options: { ossConfigured?: boolean } = {}): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    UPLOAD_SESSION_TTL_DAYS: String(UPLOAD_SESSION_TTL_DAYS),
    ...(options.ossConfigured === false ? {} : OSS_ENV),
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

function sensitiveErrorMessage(label: string, requestId: string): string {
  return (
    `requestId=${requestId} ${label} ${'x'.repeat(600)}\n` +
    `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupIntegrationAuthorization ` +
    `Signature=cleanupIntegrationSignature&OSSAccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
    `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
    `x-oss-security-token=${TEMP_SECURITY_TOKEN}`
  );
}

describe('清理任务整合：OSS 步骤顺序/失败隔离/单飞/批量/退出/未配置（TODO 8.3）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let appConfig: AppConfigService;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let cleanupService: CleanupService;
  let uploadsService: UploadsService;
  let listObjectsSpy: jest.Mock;
  let listBucketsSpy: jest.Mock;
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
    listObjectsSpy = jest.fn();
    listBucketsSpy = jest.fn();
    // 清理任务绝不依赖 ListObjects / ListBuckets（RAM 策略未授予，客户端也无该接口）。
    Object.assign(ossFake, {
      listObjects: listObjectsSpy,
      listBuckets: listBucketsSpy,
    });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    appConfig = createAppConfig();
    app = await createApp({ ossFake, stsFake, appConfig });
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
  });

  function clearLogs(): void {
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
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
    for (const marker of SECRET_MARKERS) {
      expect(text).not.toContain(marker);
    }
    expect(text).not.toContain('LTAI');
    expect(text).not.toContain('STS.');
    expect(text).not.toContain('secret-marker');
  }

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
      ossUploadId?: string | null;
      registerFakeUpload?: boolean;
      initiated?: Date | string;
      chunkCount?: number;
    } = {},
    fake: OssFakeClient = ossFake,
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
      storageType === 'OSS' ? `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf` : null;
    const requestedUploadId =
      storageType === 'OSS'
        ? options.ossUploadId === undefined
          ? totalChunks > 0
            ? `cleanup-int-upload-${randomUUID()}`
            : null
          : options.ossUploadId
        : null;
    const uploadId =
      requestedUploadId && objectKey && options.registerFakeUpload !== false
        ? fake.seedMultipartUpload({
            objectKey,
            uploadId: requestedUploadId,
            initiated:
              typeof options.initiated === 'string'
                ? options.initiated
                : (options.initiated ?? new Date()).toISOString(),
          })
        : requestedUploadId;

    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: `整合清理-${sessionId.slice(0, 8)}.pdf`,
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
    const chunkCount = options.chunkCount ?? 0;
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

  function seedOrphanUpload(
    objectKey: string,
    uploadId: string,
    initiated: Date | string,
    fake: OssFakeClient = ossFake,
  ): string {
    return fake.seedMultipartUpload({
      objectKey,
      uploadId,
      initiated: typeof initiated === 'string' ? initiated : initiated.toISOString(),
    });
  }

  async function seedDeletionTask(
    options: {
      objectKey?: string;
      nextRetryAt?: Date | null;
      seedObject?: boolean;
    } = {},
    fake: OssFakeClient = ossFake,
  ): Promise<{ id: bigint; objectKey: string }> {
    const objectKey =
      options.objectKey ?? `${UPLOAD_PREFIX}files/deleted/${randomUUID()}/${randomUUID()}.pdf`;
    const task = await prisma.storageDeletionTask.create({
      data: {
        storageType: 'OSS',
        storageKey: objectKey,
        nextRetryAt:
          options.nextRetryAt === undefined
            ? new Date(Date.now() - MINUTE_MS)
            : options.nextRetryAt,
      },
    });
    if (options.seedObject ?? true) {
      fake.seedObject({ objectKey, content: Buffer.from(`deleted:${objectKey}`) });
    }
    return { id: task.id, objectKey };
  }

  async function seedOldLocalOrphanFile(targetStorage: StorageService): Promise<string> {
    const temp = await targetStorage.writeTempMerge(
      randomUUID(),
      Readable.from([Buffer.from('local-orphan-final')]),
    );
    const key = await targetStorage.commitTempToFinal(temp.storageKey, 'txt');
    const oldDate = new Date(Date.now() - HOUR_MS);
    await utimes(path.join(getTestDataDir(), ...key.split('/')), oldDate, oldDate);
    return key;
  }

  async function seedStaleTempFile(targetStorage: StorageService): Promise<string> {
    const temp = await targetStorage.writeTempMerge(
      randomUUID(),
      Readable.from([Buffer.from('local-stale-temp')]),
    );
    const tempPath = path.join(getTestDataDir(), 'tmp', path.basename(temp.storageKey));
    const oldDate = new Date(Date.now() - HOUR_MS);
    await utimes(tempPath, oldDate, oldDate);
    return path.basename(temp.storageKey);
  }

  async function tmpFiles(): Promise<string[]> {
    return readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
  }

  function abortCalls(fake: OssFakeClient = ossFake) {
    return fake.calls.filter((call) => call.operation === 'abortMultipartUpload');
  }

  function deleteObjectCalls(fake: OssFakeClient = ossFake) {
    return fake.calls.filter((call) => call.operation === 'deleteObject');
  }

  function stepOf(
    stats: NonNullable<Awaited<ReturnType<CleanupService['runCleanup']>>>,
    step: string,
  ) {
    return stats.steps.find((item) => item.step === step);
  }

  it('按 OSS 步骤 1-4 → 本地步骤顺序执行，覆盖全部 5 类步骤并输出统计/耗时/脱敏日志', async () => {
    const user = await createUser('cleanup_integration_full');
    const now = Date.now();
    const oldDate = new Date(now - 2 * DAY_MS);

    const expiredOss = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now - MINUTE_MS),
      chunkCount: 2,
    });
    const deletionTask = await seedDeletionTask();
    const orphanUploadId = seedOrphanUpload(
      `${UPLOAD_PREFIX}orphan/${randomUUID()}.pdf`,
      `orphan-integration-${randomUUID()}`,
      oldDate,
    );
    const staleMergingOss = await seedSession(user.id, {
      status: 'MERGING',
      updatedAt: new Date(now - 60 * MINUTE_MS),
      chunkCount: 2,
    });
    const localExpired = await seedSession(user.id, {
      storageType: 'LOCAL',
      status: 'ACTIVE',
      totalSize: 12,
      chunkSize: 12,
      expiresAt: new Date(now - MINUTE_MS),
      chunkCount: 1,
    });
    await storage.writeChunk(
      localExpired.sessionId,
      0,
      Readable.from([Buffer.from('local-expired')]),
    );
    const endedLocal = await seedSession(user.id, {
      storageType: 'LOCAL',
      status: 'CANCELED',
      updatedAt: oldDate,
    });
    const orphanChunkSessionId = randomUUID();
    await storage.writeChunk(orphanChunkSessionId, 0, Readable.from([Buffer.from('orphan-chunk')]));
    const orphanKey = await seedOldLocalOrphanFile(storage);
    const staleTempKey = await seedStaleTempFile(storage);
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('cleanup-integration-expired-auth'),
        expiresAt: new Date(now - MINUTE_MS),
      },
    });

    clearLogs();
    ossFake.resetCalls();
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      skippedSteps: 0,
      stoppedEarly: false,
      expiredOssSessions: 1,
      abortedOssSessions: 1,
      completedDeletionTasks: 1,
      orphanOssUploads: 1,
      recoveredMerging: 1,
      expiredSessions: 2,
      deletedEndedSessions: 1,
      expiredAuthSessions: 1,
    });
    expect(stats!.orphanChunkDirs).toBeGreaterThanOrEqual(1);
    expect(stats!.orphanFiles).toBeGreaterThanOrEqual(1);
    expect(stats!.staleTempFiles).toBeGreaterThanOrEqual(1);

    // 步骤顺序与分组：4 个 OSS 步骤在前、6 个本地步骤在后。
    expect(stats!.steps.map((step) => step.step)).toEqual(EXPECTED_STEP_ORDER);
    for (const [index, step] of stats!.steps.entries()) {
      expect(step.outcome).toBe('success');
      expect(step.category).toBe(index < 4 ? 'OSS' : 'LOCAL');
      expect(typeof step.durationMs).toBe('number');
      expect(step.durationMs).toBeGreaterThanOrEqual(0);
    }

    // 每步统计计数与耗时（成功/失败数量由 stats 增量体现）。
    expect(stepOf(stats!, 'cleanupOssUploadSessions')).toMatchObject({
      category: 'OSS',
      outcome: 'success',
      stats: { expiredOssSessions: 1, abortedOssSessions: 1 },
    });
    expect(stepOf(stats!, 'cleanupStorageDeletionTasks')).toMatchObject({
      category: 'OSS',
      outcome: 'success',
      stats: { scannedDeletionTasks: 1, completedDeletionTasks: 1 },
    });
    expect(stepOf(stats!, 'cleanupOrphanOssUploads')).toMatchObject({
      category: 'OSS',
      outcome: 'success',
      stats: { orphanOssUploads: 1 },
    });
    expect(stepOf(stats!, 'cleanupOrphanOssUploads')?.stats.failedOrphanOssAborts).toBeUndefined();
    expect(stepOf(stats!, 'recoverStaleMerging')).toMatchObject({
      category: 'OSS',
      outcome: 'success',
      stats: { recoveredMerging: 1 },
    });
    expect(stepOf(stats!, 'expireUploadSessions')).toMatchObject({
      category: 'LOCAL',
      outcome: 'success',
      stats: { expiredSessions: 1 },
    });
    expect(stepOf(stats!, 'cleanupEndedSessions')).toMatchObject({
      category: 'LOCAL',
      outcome: 'success',
      stats: { deletedEndedSessions: 1 },
    });
    expect(stepOf(stats!, 'cleanupExpiredAuthSessions')).toMatchObject({
      category: 'LOCAL',
      outcome: 'success',
      stats: { expiredAuthSessions: 1 },
    });

    // 实际清理结果：OSS 会话/对象/分片任务与本地磁盘/会话/登录会话均被正确处理。
    const expiredOssRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: expiredOss.sessionId },
    });
    expect(expiredOssRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: expiredOss.sessionId } })).toBe(0);
    expect(
      await prisma.storageDeletionTask.findUnique({ where: { id: deletionTask.id } }),
    ).toBeNull();
    expect(ossFake.hasObject(deletionTask.objectKey)).toBe(false);
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(
      orphanUploadId,
    );
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: staleMergingOss.sessionId } }))
        .status,
    ).toBe('ACTIVE');
    expect(
      (await prisma.uploadSession.findUniqueOrThrow({ where: { id: localExpired.sessionId } }))
        .status,
    ).toBe('EXPIRED');
    expect(await storage.statChunk(localExpired.sessionId, 0)).toBeNull();
    expect(
      await prisma.uploadSession.findUnique({ where: { id: endedLocal.sessionId } }),
    ).toBeNull();
    expect(await storage.statChunk(orphanChunkSessionId, 0)).toBeNull();
    expect(await storage.statFile(orphanKey)).toBeNull();
    expect(await tmpFiles()).not.toContain(staleTempKey);
    expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();

    // 只调用 OSS 步骤所需的 OSS 操作，无对象扫描（ListObjects/ListBuckets）。
    expect(
      ossFake.calls.every((call) =>
        [
          'abortMultipartUpload',
          'deleteObject',
          'listMultipartUploads',
          'headObject',
          'listParts',
        ].includes(call.operation),
      ),
    ).toBe(true);
    expect(deleteObjectCalls().map((call) => call.objectKey)).toEqual([deletionTask.objectKey]);

    // 每步完成日志 + 最终汇总日志包含计数、耗时、分组与脱敏字段。
    const stepCompleteLogs = findLogs(infoSpy, '清理步骤完成');
    expect(stepCompleteLogs).toHaveLength(10);
    for (const log of stepCompleteLogs) {
      expect(log).toMatchObject({ outcome: 'success' });
      expect(typeof log.step).toBe('string');
      expect(
        log.category === 'OSS' ? log.storageType === 'OSS' : log.storageType === undefined,
      ).toBe(true);
      expect(typeof log.durationMs).toBe('number');
      expect(typeof log.stats).toBe('object');
    }
    const finalLog = findLog(infoSpy, '上传清理任务结束');
    expect(finalLog).toMatchObject({
      trigger: 'manual',
      outcome: 'success',
      stats: { failedSteps: 0, skippedSteps: 0, stoppedEarly: false },
    });
    expect((finalLog?.stats as { steps?: unknown[] } | undefined)?.steps).toHaveLength(10);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function seedAllOssStepData(userId: bigint): Promise<{
    expiredOss: Awaited<ReturnType<typeof seedSession>>;
    deletionTask: Awaited<ReturnType<typeof seedDeletionTask>>;
    orphanUploadId: string;
    orphanUploadKey: string;
    staleMergingOss: Awaited<ReturnType<typeof seedSession>>;
    expiredAuthId: bigint;
  }> {
    const now = Date.now();
    const expiredOss = await seedSession(userId, {
      status: 'ACTIVE',
      expiresAt: new Date(now - MINUTE_MS),
      chunkCount: 1,
    });
    const deletionTask = await seedDeletionTask();
    const orphanUploadKey = `${UPLOAD_PREFIX}orphan/${randomUUID()}.pdf`;
    const orphanUploadId = seedOrphanUpload(
      orphanUploadKey,
      `orphan-isolation-${randomUUID()}`,
      new Date(now - 2 * DAY_MS),
    );
    const staleMergingOss = await seedSession(userId, {
      status: 'MERGING',
      updatedAt: new Date(now - 60 * MINUTE_MS),
      chunkCount: 1,
    });
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId,
        tokenHash: sha256(`cleanup-isolation-auth:${randomUUID()}`),
        expiresAt: new Date(now - MINUTE_MS),
      },
    });
    return {
      expiredOss,
      deletionTask,
      orphanUploadId,
      orphanUploadKey,
      staleMergingOss,
      expiredAuthId: expiredAuth.id,
    };
  }

  it.each<FailingStep>([
    'cleanupOssUploadSessions',
    'cleanupStorageDeletionTasks',
    'cleanupOrphanOssUploads',
    'recoverStaleMerging',
  ])('OSS 步骤 %s 失败隔离：其余 OSS 步骤与本地清理继续执行且日志脱敏', async (failingStep) => {
    const user = await createUser(`cleanup_isolation_${failingStep}`);
    const seeded = await seedAllOssStepData(user.id);
    const requestId = `cleanup-integration-${failingStep}`;
    const sensitiveReason = sensitiveErrorMessage(`step failure ${failingStep}`, requestId);

    let scenarioSpy: jest.SpyInstance;
    if (failingStep === 'cleanupOssUploadSessions') {
      scenarioSpy = jest
        .spyOn(prisma.uploadSession, 'findMany')
        .mockRejectedValueOnce(new Error(sensitiveReason));
    } else if (failingStep === 'cleanupStorageDeletionTasks') {
      scenarioSpy = jest
        .spyOn(prisma.storageDeletionTask, 'findMany')
        .mockRejectedValueOnce(new Error(sensitiveReason));
    } else if (failingStep === 'cleanupOrphanOssUploads') {
      scenarioSpy = jest
        .spyOn(ossFake, 'listMultipartUploads')
        .mockRejectedValueOnce(new Error(sensitiveReason));
    } else {
      scenarioSpy = jest
        .spyOn(uploadsService, 'recoverStaleMergingSessions')
        .mockRejectedValueOnce(new Error(sensitiveReason));
    }

    let stats: Awaited<ReturnType<CleanupService['runCleanup']>>;
    try {
      clearLogs();
      ossFake.resetCalls();
      stats = await cleanupService.runCleanup('manual');
    } finally {
      scenarioSpy.mockRestore();
    }

    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 1,
      skippedSteps: 0,
      stoppedEarly: false,
      expiredAuthSessions: 1,
    });
    expect(stats!.steps.map((step) => step.step)).toEqual(EXPECTED_STEP_ORDER);
    expect(stepOf(stats!, failingStep)).toMatchObject({
      step: failingStep,
      category: 'OSS',
      outcome: 'failure',
      stats: {},
    });
    for (const step of stats!.steps) {
      if (step.step === failingStep) continue;
      expect(step.outcome).toBe('success');
    }

    const failedStep = stepOf(stats!, failingStep)!;
    expect(typeof failedStep.err).toBe('string');
    expect(failedStep.err!.length).toBeLessThanOrEqual(512);
    expect(failedStep.err!.endsWith('…')).toBe(true);
    expect(failedStep.err).toContain(`requestId=${requestId}`);
    expectNoCredentialLeaks(failedStep.err!);

    // 其余 OSS 步骤的效果仍然生效，本地清理也继续完成。
    const expiredRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.expiredOss.sessionId },
    });
    if (failingStep === 'cleanupOssUploadSessions') {
      expect(expiredRow).toMatchObject({
        status: 'ACTIVE',
        ossUploadId: seeded.expiredOss.uploadId,
      });
      expect(stats!.abortedOssSessions).toBe(0);
    } else {
      expect(expiredRow).toMatchObject({
        status: 'EXPIRED',
        ossUploadId: null,
        ossObjectKey: null,
      });
      expect(stats!.abortedOssSessions).toBe(1);
    }
    if (failingStep === 'cleanupStorageDeletionTasks') {
      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: seeded.deletionTask.id } }),
      ).not.toBeNull();
      expect(ossFake.hasObject(seeded.deletionTask.objectKey)).toBe(true);
      expect(stats!.completedDeletionTasks).toBe(0);
    } else {
      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: seeded.deletionTask.id } }),
      ).toBeNull();
      expect(ossFake.hasObject(seeded.deletionTask.objectKey)).toBe(false);
      expect(stats!.completedDeletionTasks).toBe(1);
    }
    const remainingUploadIds = ossFake.getMultipartUploads().map((item) => item.uploadId);
    if (failingStep === 'cleanupOrphanOssUploads') {
      expect(remainingUploadIds).toContain(seeded.orphanUploadId);
      expect(stats!.orphanOssUploads).toBe(0);
    } else {
      expect(remainingUploadIds).not.toContain(seeded.orphanUploadId);
      expect(stats!.orphanOssUploads).toBe(1);
    }
    const mergingRow = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: seeded.staleMergingOss.sessionId },
    });
    if (failingStep === 'recoverStaleMerging') {
      expect(mergingRow.status).toBe('MERGING');
      expect(stats!.recoveredMerging).toBe(0);
    } else {
      expect(mergingRow.status).toBe('ACTIVE');
      expect(stats!.recoveredMerging).toBe(1);
    }
    expect(await prisma.authSession.findUnique({ where: { id: seeded.expiredAuthId } })).toBeNull();

    // 失败日志保留安全字段（storageType/requestId）并已脱敏截断，最终汇总标记 partial。
    const failureLog = findLog(errorSpy, '清理步骤失败');
    expect(failureLog).toMatchObject({
      step: failingStep,
      category: 'OSS',
      storageType: 'OSS',
      outcome: 'failure',
      err: failedStep.err,
    });
    expect(typeof failureLog?.durationMs).toBe('number');
    expect(findLog(infoSpy, '上传清理任务结束')).toMatchObject({
      trigger: 'manual',
      outcome: 'partial',
      stats: { failedSteps: 1 },
    });
    expect(serializedLogs()).toContain(`requestId=${requestId}`);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('步骤级 OSS 请求失败：捕获并记录 ossCode/requestId/retryable 安全字段，失败原因截断脱敏', async () => {
    const user = await createUser('cleanup_integration_step_oss_error');
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('cleanup-integration-step-oss-error-auth'),
        expiresAt: new Date(Date.now() - MINUTE_MS),
      },
    });
    ossFake.failNext('listMultipartUploads', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'cleanup-integration-list-503',
      retryable: true,
      message: sensitiveErrorMessage('list failed', 'cleanup-integration-list-503'),
    });

    clearLogs();
    ossFake.resetCalls();
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({ failedSteps: 1, expiredAuthSessions: 1 });
    const failedStep = stepOf(stats!, 'cleanupOrphanOssUploads');
    expect(failedStep).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      category: 'OSS',
      outcome: 'failure',
      ossCode: 'ServiceUnavailable',
      requestId: 'cleanup-integration-list-503',
      retryable: true,
      stats: {},
    });
    expect(typeof failedStep?.err).toBe('string');
    expect(failedStep!.err!.length).toBeLessThanOrEqual(512);
    expectNoCredentialLeaks(failedStep!.err!);
    expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();

    const failureLog = findLog(errorSpy, '清理步骤失败');
    expect(failureLog).toMatchObject({
      step: 'cleanupOrphanOssUploads',
      category: 'OSS',
      storageType: 'OSS',
      outcome: 'failure',
      ossCode: 'ServiceUnavailable',
      requestId: 'cleanup-integration-list-503',
      retryable: true,
      err: failedStep!.err,
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('顺序保证：已结束 OSS 会话在 Abort 确认成功前不删除记录；失败保留待重试，成功后按保留期删除', async () => {
    const user = await createUser('cleanup_integration_order');
    const oldDate = new Date(Date.now() - 2 * DAY_MS);
    const session = await seedSession(user.id, {
      status: 'CANCELED',
      updatedAt: oldDate,
      chunkCount: 2,
    });
    const uploadId = session.uploadId as string;
    const objectKey = session.objectKey as string;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'cleanup-integration-abort-503',
      retryable: true,
      message: sensitiveErrorMessage('abort failed', 'cleanup-integration-abort-503'),
    });

    clearLogs();
    ossFake.resetCalls();
    const first = await cleanupService.runCleanup('manual');
    expect(first).not.toBeNull();
    expect(first).toMatchObject({
      failedSteps: 0,
      abortedOssSessions: 0,
      failedOssAborts: 1,
      deletedEndedSessions: 0,
    });
    expect(first!.steps.map((step) => step.step)).toEqual(EXPECTED_STEP_ORDER);
    expect(first!.steps.findIndex((step) => step.step === 'cleanupOssUploadSessions')).toBeLessThan(
      first!.steps.findIndex((step) => step.step === 'cleanupEndedSessions'),
    );
    expect(stepOf(first!, 'cleanupEndedSessions')).toMatchObject({
      category: 'LOCAL',
      outcome: 'success',
      stats: {},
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
    expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).toContain(uploadId);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    const abortFailureLog = findLog(warnSpy, 'OSS 分片上传任务中止失败，会话保留待清理信息');
    expect(abortFailureLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey,
      operation: 'abortEndedOssUpload',
      outcome: 'failure',
      ossCode: 'ServiceUnavailable',
      requestId: 'cleanup-integration-abort-503',
      retryable: true,
    });
    expect(typeof abortFailureLog?.durationMs).toBe('number');
    expectNoCredentialLeaks(serializedLogs());

    // 故障恢复后下一次清理重试 Abort 成功并清空待中止信息；本次仍不删除记录。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const second = await cleanupService.runCleanup('manual');
    expect(second).not.toBeNull();
    expect(second).toMatchObject({
      failedSteps: 0,
      abortedOssSessions: 1,
      failedOssAborts: 0,
      deletedEndedSessions: 0,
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

    // 待中止信息清空且过保留期后，才允许删除已结束会话记录。
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${oldDate} WHERE id = ${session.sessionId}`;
    ossFake.resetCalls();
    const third = await cleanupService.runCleanup('manual');
    expect(third).not.toBeNull();
    expect(third).toMatchObject({ deletedEndedSessions: 1, failedSteps: 0 });
    expect(await prisma.uploadSession.findUnique({ where: { id: session.sessionId } })).toBeNull();
    expect(abortCalls()).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('批量限制整合：OSS 会话/待删除任务/孤儿任务单次均最多处理 50 个，其余留待下次清理', async () => {
    const user = await createUser('cleanup_integration_batch');
    const now = Date.now();
    const batchLimit = 50;
    const total = batchLimit + 1;

    const sessionRows = Array.from({ length: total }, (_, index) => {
      const sessionId = randomUUID();
      const objectKey = `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`;
      const uploadId = ossFake.seedMultipartUpload({
        objectKey,
        uploadId: `batch-session-upload-${index}-${randomUUID()}`,
        initiated: new Date(now).toISOString(),
      });
      return {
        id: sessionId,
        userId: user.id,
        fingerprint: sha256(`batch-fingerprint:${sessionId}`),
        originalName: `批量清理-${index}.pdf`,
        totalSize: BigInt(4),
        chunkSize: 4,
        totalChunks: 1,
        fileHash: sha256(`batch-file:${sessionId}`),
        storageType: 'OSS' as const,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        fileCrc64: '123456789',
        status: 'ACTIVE' as const,
        expiresAt: new Date(now - MINUTE_MS),
      };
    });
    await prisma.uploadSession.createMany({ data: sessionRows });

    const deletionKeys = Array.from(
      { length: total },
      (_, index) => `${UPLOAD_PREFIX}files/deleted/batch-${index}-${randomUUID()}.pdf`,
    );
    await prisma.storageDeletionTask.createMany({
      data: deletionKeys.map((key) => ({
        storageType: 'OSS' as const,
        storageKey: key,
        nextRetryAt: new Date(now - MINUTE_MS),
      })),
    });
    for (const key of deletionKeys) {
      ossFake.seedObject({ objectKey: key, content: Buffer.from(`batch:${key}`) });
    }

    const orphanUploadIds = Array.from({ length: total }, (_, index) =>
      seedOrphanUpload(
        `${UPLOAD_PREFIX}orphan/batch-${String(index).padStart(3, '0')}.pdf`,
        `batch-orphan-upload-${index}`,
        new Date(now - 2 * DAY_MS),
      ),
    );

    ossFake.resetCalls();
    const first = await cleanupService.runCleanup('manual');
    expect(first).not.toBeNull();
    expect(first).toMatchObject({
      failedSteps: 0,
      expiredOssSessions: batchLimit,
      abortedOssSessions: batchLimit,
      completedDeletionTasks: batchLimit,
      failedDeletionTasks: 0,
      deferredDeletionTasks: 1,
      orphanOssUploads: batchLimit,
      deferredOrphanOssUploads: 1,
      skippedOrphanOssUploads: 1,
    });
    expect(abortCalls()).toHaveLength(batchLimit + batchLimit);
    expect(deleteObjectCalls()).toHaveLength(batchLimit);
    expect(
      await prisma.uploadSession.count({
        where: { userId: user.id, storageType: 'OSS', status: 'ACTIVE' },
      }),
    ).toBe(1);
    expect(await prisma.storageDeletionTask.count()).toBe(1);
    const remainingAfterFirst = ossFake.getMultipartUploads();
    expect(remainingAfterFirst).toHaveLength(2);
    expect(
      remainingAfterFirst.filter((item) => orphanUploadIds.includes(item.uploadId)),
    ).toHaveLength(1);

    const second = await cleanupService.runCleanup('manual');
    expect(second).not.toBeNull();
    expect(second).toMatchObject({
      failedSteps: 0,
      expiredOssSessions: 1,
      abortedOssSessions: 1,
      completedDeletionTasks: 1,
      failedDeletionTasks: 0,
      deferredDeletionTasks: 0,
      orphanOssUploads: 1,
      deferredOrphanOssUploads: 0,
    });
    expect(abortCalls()).toHaveLength(batchLimit * 2 + 2);
    expect(deleteObjectCalls()).toHaveLength(total);
    expect(
      await prisma.uploadSession.count({
        where: { userId: user.id, storageType: 'OSS', status: 'ACTIVE' },
      }),
    ).toBe(0);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(ossFake.getMultipartUploads()).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('OSS 未配置时安全跳过全部 OSS 步骤、不发起任何 OSS 请求，本地清理与本地会话恢复不受影响', async () => {
    const disabledFake = new OssFakeClient({ bucket: 'arkiv-cleanup-unconfigured-bucket' });
    const disabledListObjectsSpy = jest.fn();
    const disabledListBucketsSpy = jest.fn();
    Object.assign(disabledFake, {
      listObjects: disabledListObjectsSpy,
      listBuckets: disabledListBucketsSpy,
    });
    const disabledApp = await createApp({
      ossFake: disabledFake,
      stsFake,
      appConfig: createAppConfig({ ossConfigured: false }),
    });
    try {
      const disabledPrisma = disabledApp.get(PrismaService);
      const disabledStorage = disabledApp.get(StorageService);
      const disabledCleanup = disabledApp.get(CleanupService);

      const user = await disabledPrisma.user.create({
        data: { username: 'cleanup_disabled_oss', passwordHash: 'hash', role: 'SUB_ADMIN' },
        select: { id: true },
      });
      const now = Date.now();
      const oldDate = new Date(now - 2 * DAY_MS);

      // 本地数据（应全部正常清理）
      const localExpiredId = randomUUID();
      await disabledPrisma.uploadSession.create({
        data: {
          id: localExpiredId,
          userId: user.id,
          fingerprint: sha256('disabled-local-expired-fp'),
          originalName: '本地过期.bin',
          totalSize: BigInt(10),
          chunkSize: 10,
          totalChunks: 1,
          fileHash: sha256('disabled-local-expired-file'),
          storageType: 'LOCAL',
          status: 'ACTIVE',
          expiresAt: new Date(now - MINUTE_MS),
        },
      });
      await disabledStorage.writeChunk(localExpiredId, 0, Readable.from([Buffer.from('local')]));
      await disabledPrisma.uploadChunk.create({
        data: {
          sessionId: localExpiredId,
          chunkIndex: 0,
          chunkSize: 5,
          checksum: md5('local'),
          storageKey: `chunks/${localExpiredId}/0.part`,
        },
      });
      const localStaleMergingId = randomUUID();
      await disabledPrisma.uploadSession.create({
        data: {
          id: localStaleMergingId,
          userId: user.id,
          fingerprint: sha256('disabled-local-merging-fp'),
          originalName: '本地卡住合并.bin',
          totalSize: BigInt(8),
          chunkSize: 4,
          totalChunks: 2,
          fileHash: sha256('disabled-local-merging-file'),
          storageType: 'LOCAL',
          status: 'MERGING',
          expiresAt: new Date(now + HOUR_MS),
        },
      });
      await disabledPrisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${new Date(now - 60 * MINUTE_MS)} WHERE id = ${localStaleMergingId}`;
      const localTempKey = await disabledStorage.writeTempMerge(
        localStaleMergingId,
        Readable.from([Buffer.from('local-merging-temp')]),
      );
      const orphanChunkSessionId = randomUUID();
      await disabledStorage.writeChunk(
        orphanChunkSessionId,
        0,
        Readable.from([Buffer.from('local-orphan-chunk')]),
      );
      const orphanFileKey = await seedOldLocalOrphanFile(disabledStorage);
      const staleTempKey = await seedStaleTempFile(disabledStorage);
      const expiredAuth = await disabledPrisma.authSession.create({
        data: {
          userId: user.id,
          tokenHash: sha256('disabled-oss-expired-auth'),
          expiresAt: new Date(now - MINUTE_MS),
        },
      });

      // OSS 数据（OSS 未配置时应保持不动，供配置就绪后的后续清理继续处理）
      const ossExpiredId = randomUUID();
      const ossExpiredUploadId = disabledFake.seedMultipartUpload({
        objectKey: `${UPLOAD_PREFIX}files/${ossExpiredId}/expired.pdf`,
        uploadId: `disabled-oss-expired-${randomUUID()}`,
        initiated: new Date(now).toISOString(),
      });
      const ossExpiredObjectKey = `${UPLOAD_PREFIX}files/${ossExpiredId}/expired.pdf`;
      await disabledPrisma.uploadSession.create({
        data: {
          id: ossExpiredId,
          userId: user.id,
          fingerprint: sha256('disabled-oss-expired-fp'),
          originalName: 'OSS过期.pdf',
          totalSize: BigInt(8),
          chunkSize: 4,
          totalChunks: 2,
          fileHash: sha256('disabled-oss-expired-file'),
          storageType: 'OSS',
          ossUploadId: ossExpiredUploadId,
          ossObjectKey: ossExpiredObjectKey,
          ossBucket: BUCKET,
          fileCrc64: '123456789',
          status: 'ACTIVE',
          expiresAt: new Date(now - MINUTE_MS),
        },
      });
      const ossChunkChecksum = md5('disabled-oss-chunk');
      await disabledPrisma.uploadChunk.create({
        data: {
          sessionId: ossExpiredId,
          chunkIndex: 0,
          chunkSize: 4,
          checksum: ossChunkChecksum,
          etag: ossChunkChecksum,
          storageKey: `oss-parts/${ossExpiredId}/0`,
        },
      });
      const deletionKey = `${UPLOAD_PREFIX}files/deleted/disabled-oss.pdf`;
      const deletionTask = await disabledPrisma.storageDeletionTask.create({
        data: {
          storageType: 'OSS',
          storageKey: deletionKey,
          nextRetryAt: new Date(now - MINUTE_MS),
        },
      });
      disabledFake.seedObject({ objectKey: deletionKey, content: Buffer.from('deleted') });
      const orphanUploadKey = `${UPLOAD_PREFIX}orphan/disabled.pdf`;
      const orphanUploadId = seedOrphanUpload(
        orphanUploadKey,
        `disabled-orphan-${randomUUID()}`,
        oldDate,
        disabledFake,
      );
      const ossMergingId = randomUUID();
      const ossMergingObjectKey = `${UPLOAD_PREFIX}files/${ossMergingId}/merging.pdf`;
      const ossMergingUploadId = disabledFake.seedMultipartUpload({
        objectKey: ossMergingObjectKey,
        uploadId: `disabled-oss-merging-${randomUUID()}`,
        initiated: new Date(now).toISOString(),
      });
      await disabledPrisma.uploadSession.create({
        data: {
          id: ossMergingId,
          userId: user.id,
          fingerprint: sha256('disabled-oss-merging-fp'),
          originalName: 'OSS合并中.pdf',
          totalSize: BigInt(8),
          chunkSize: 4,
          totalChunks: 2,
          fileHash: sha256('disabled-oss-merging-file'),
          storageType: 'OSS',
          ossUploadId: ossMergingUploadId,
          ossObjectKey: ossMergingObjectKey,
          ossBucket: BUCKET,
          fileCrc64: '123456789',
          status: 'MERGING',
          expiresAt: new Date(now + HOUR_MS),
        },
      });
      await disabledPrisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${new Date(now - 60 * MINUTE_MS)} WHERE id = ${ossMergingId}`;
      const ossOldEndedId = randomUUID();
      const ossOldEndedUploadId = disabledFake.seedMultipartUpload({
        objectKey: `${UPLOAD_PREFIX}files/${ossOldEndedId}/ended.pdf`,
        uploadId: `disabled-oss-ended-${randomUUID()}`,
        initiated: new Date(now).toISOString(),
      });
      await disabledPrisma.uploadSession.create({
        data: {
          id: ossOldEndedId,
          userId: user.id,
          fingerprint: sha256('disabled-oss-ended-fp'),
          originalName: 'OSS旧结束.pdf',
          totalSize: BigInt(8),
          chunkSize: 4,
          totalChunks: 2,
          fileHash: sha256('disabled-oss-ended-file'),
          storageType: 'OSS',
          ossUploadId: ossOldEndedUploadId,
          ossObjectKey: `${UPLOAD_PREFIX}files/${ossOldEndedId}/ended.pdf`,
          ossBucket: BUCKET,
          fileCrc64: '123456789',
          status: 'CANCELED',
          expiresAt: new Date(now + HOUR_MS),
        },
      });
      await disabledPrisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${oldDate} WHERE id = ${ossOldEndedId}`;

      clearLogs();
      disabledFake.resetCalls();
      const stats = await disabledCleanup.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        skippedSteps: 3,
        stoppedEarly: false,
        expiredSessions: 1,
        recoveredMerging: 1,
        expiredAuthSessions: 1,
        deletedEndedSessions: 0,
      });
      expect(stats!.orphanChunkDirs).toBeGreaterThanOrEqual(1);
      expect(stats!.orphanFiles).toBeGreaterThanOrEqual(1);
      expect(stats!.staleTempFiles).toBeGreaterThanOrEqual(1);
      expect(stats!.steps.map((step) => step.step)).toEqual(EXPECTED_STEP_ORDER);

      for (const name of [
        'cleanupOssUploadSessions',
        'cleanupStorageDeletionTasks',
        'cleanupOrphanOssUploads',
      ]) {
        expect(stepOf(stats!, name)).toMatchObject({
          step: name,
          category: 'OSS',
          outcome: 'skipped',
          durationMs: 0,
          stats: {},
          reason: 'oss_not_configured',
        });
      }
      expect(stepOf(stats!, 'recoverStaleMerging')).toMatchObject({
        category: 'OSS',
        outcome: 'success',
        stats: { recoveredMerging: 1 },
      });
      expect(stepOf(stats!, 'expireUploadSessions')).toMatchObject({
        outcome: 'success',
        stats: { expiredSessions: 1 },
      });

      // 未发起任何 OSS 请求（含对象扫描）。
      expect(disabledFake.calls).toHaveLength(0);
      expect(disabledListObjectsSpy).not.toHaveBeenCalled();
      expect(disabledListBucketsSpy).not.toHaveBeenCalled();

      // 本地清理与本地卡住合并恢复均正常。
      expect(
        (await disabledPrisma.uploadSession.findUniqueOrThrow({ where: { id: localExpiredId } }))
          .status,
      ).toBe('EXPIRED');
      expect(await disabledStorage.statChunk(localExpiredId, 0)).toBeNull();
      expect(await disabledPrisma.uploadChunk.count({ where: { sessionId: localExpiredId } })).toBe(
        0,
      );
      expect(
        (
          await disabledPrisma.uploadSession.findUniqueOrThrow({
            where: { id: localStaleMergingId },
          })
        ).status,
      ).toBe('ACTIVE');
      expect(await tmpFiles()).not.toContain(path.basename(localTempKey.storageKey));
      expect(await disabledStorage.statChunk(orphanChunkSessionId, 0)).toBeNull();
      expect(await disabledStorage.statFile(orphanFileKey)).toBeNull();
      expect(await tmpFiles()).not.toContain(staleTempKey);
      expect(
        await disabledPrisma.authSession.findUnique({ where: { id: expiredAuth.id } }),
      ).toBeNull();

      // OSS 数据原样保留待后续重试。
      const ossExpiredRow = await disabledPrisma.uploadSession.findUniqueOrThrow({
        where: { id: ossExpiredId },
      });
      expect(ossExpiredRow).toMatchObject({
        status: 'ACTIVE',
        ossUploadId: ossExpiredUploadId,
        ossObjectKey: ossExpiredObjectKey,
      });
      expect(await disabledPrisma.uploadChunk.count({ where: { sessionId: ossExpiredId } })).toBe(
        1,
      );
      expect(
        await disabledPrisma.storageDeletionTask.findUnique({ where: { id: deletionTask.id } }),
      ).not.toBeNull();
      expect(disabledFake.hasObject(deletionKey)).toBe(true);
      expect(disabledFake.getMultipartUploads().map((item) => item.uploadId)).toEqual(
        expect.arrayContaining([
          ossExpiredUploadId,
          orphanUploadId,
          ossMergingUploadId,
          ossOldEndedUploadId,
        ]),
      );
      expect(
        (await disabledPrisma.uploadSession.findUniqueOrThrow({ where: { id: ossMergingId } }))
          .status,
      ).toBe('MERGING');
      expect(
        (await disabledPrisma.uploadSession.findUniqueOrThrow({ where: { id: ossOldEndedId } }))
          .status,
      ).toBe('CANCELED');

      const skipLogs = findLogs(infoSpy, '清理步骤跳过');
      expect(skipLogs).toHaveLength(3);
      for (const log of skipLogs) {
        expect(log).toMatchObject({
          category: 'OSS',
          storageType: 'OSS',
          outcome: 'skipped',
          reason: 'oss_not_configured',
          durationMs: 0,
        });
      }
      expect(findLog(infoSpy, 'OSS 配置未就绪，跳过卡住的 OSS MERGING 会话恢复')).toMatchObject({
        step: 'recoverStaleMerging',
        category: 'OSS',
        storageType: 'OSS',
        outcome: 'skipped',
        reason: 'oss_not_configured',
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      await disabledApp.close();
    }
  });

  it('单飞防重叠：OSS 步骤执行期间再次触发直接跳过，不重复执行 OSS 操作', async () => {
    const user = await createUser('cleanup_integration_singleflight');
    const now = Date.now();
    const orphanUploadKey = `${UPLOAD_PREFIX}orphan/singleflight-${randomUUID()}.pdf`;
    const orphanUploadId = seedOrphanUpload(
      orphanUploadKey,
      `singleflight-orphan-${randomUUID()}`,
      new Date(now - 2 * DAY_MS),
    );
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('cleanup-integration-singleflight-auth'),
        expiresAt: new Date(now - MINUTE_MS),
      },
    });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalList = ossFake.listMultipartUploads.bind(ossFake);
    const listSpy = jest
      .spyOn(ossFake, 'listMultipartUploads')
      .mockImplementationOnce(async (input) => {
        await gate;
        return originalList(input);
      });

    try {
      clearLogs();
      ossFake.resetCalls();
      const firstPromise = cleanupService.runCleanup('manual');
      const deadline = Date.now() + 3_000;
      while (listSpy.mock.calls.length === 0) {
        if (Date.now() >= deadline) throw new Error('等待清理进入孤儿分片扫描步骤超时');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const second = await cleanupService.runCleanup('manual');
      expect(second).toBeNull();
      release();
      const stats = await firstPromise;
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        orphanOssUploads: 1,
        expiredAuthSessions: 1,
      });
      expect(listSpy).toHaveBeenCalledTimes(1);
      expect(ossFake.getMultipartUploads().map((item) => item.uploadId)).not.toContain(
        orphanUploadId,
      );
      expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();
      expect(findLog(warnSpy, '清理任务正在执行，跳过本次触发')).toMatchObject({
        trigger: 'manual',
        outcome: 'skipped',
        durationMs: 0,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      listSpy.mockRestore();
    }
  });

  it('优雅退出：等待当前步骤结束后不再启动新步骤，退出后新触发直接跳过', async () => {
    const user = await createUser('cleanup_integration_shutdown');
    const now = Date.now();
    const expiredOss = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now - MINUTE_MS),
      chunkCount: 1,
    });
    const expiredLocal = await seedSession(user.id, {
      storageType: 'LOCAL',
      status: 'ACTIVE',
      expiresAt: new Date(now - MINUTE_MS),
      chunkCount: 0,
    });
    const deletionTask = await seedDeletionTask();
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256('cleanup-integration-shutdown-auth'),
        expiresAt: new Date(now - MINUTE_MS),
      },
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

    try {
      clearLogs();
      ossFake.resetCalls();
      const firstPromise = cleanupService.runCleanup('manual');
      const deadline = Date.now() + 3_000;
      while (abortSpy.mock.calls.length === 0) {
        if (Date.now() >= deadline) throw new Error('等待清理进入 OSS Abort 步骤超时');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      let destroyResolved = false;
      const destroyPromise = cleanupService.onModuleDestroy().then(() => {
        destroyResolved = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(destroyResolved).toBe(false);

      // 退出过程中：不再接受新的清理触发。
      expect(await cleanupService.runCleanup('manual')).toBeNull();

      release();
      await destroyPromise;
      const stats = await firstPromise;
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        skippedSteps: 0,
        stoppedEarly: true,
        expiredOssSessions: 1,
        abortedOssSessions: 1,
        completedDeletionTasks: 0,
        expiredSessions: 1,
        expiredAuthSessions: 0,
      });
      expect(stats!.steps.map((step) => step.step)).toEqual(['cleanupOssUploadSessions']);
      expect(stepOf(stats!, 'cleanupOssUploadSessions')).toMatchObject({
        category: 'OSS',
        outcome: 'success',
      });

      // 当前步骤结束即停止，后续 OSS/本地步骤均未启动。
      expect(
        (await prisma.uploadSession.findUniqueOrThrow({ where: { id: expiredOss.sessionId } }))
          .status,
      ).toBe('EXPIRED');
      expect(abortCalls()).toHaveLength(1);
      expect(ossFake.calls.some((call) => call.operation === 'listMultipartUploads')).toBe(false);
      expect(ossFake.calls.some((call) => call.operation === 'deleteObject')).toBe(false);
      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: deletionTask.id } }),
      ).not.toBeNull();
      expect(ossFake.hasObject(deletionTask.objectKey)).toBe(true);
      expect(
        (await prisma.uploadSession.findUniqueOrThrow({ where: { id: expiredLocal.sessionId } }))
          .status,
      ).toBe('ACTIVE');
      expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).not.toBeNull();

      expect(findLog(warnSpy, '服务正在退出，停止启动后续清理步骤')).toMatchObject({
        trigger: 'manual',
        outcome: 'stopped',
        reason: 'shutting_down',
        step: 'cleanupStorageDeletionTasks',
        completedSteps: 1,
      });
      expect(findLog(warnSpy, '服务正在退出，跳过本次清理触发')).toMatchObject({
        trigger: 'manual',
        outcome: 'skipped',
        reason: 'shutting_down',
        durationMs: 0,
      });
      expect(findLog(infoSpy, '上传清理任务结束')).toMatchObject({
        trigger: 'manual',
        outcome: 'success',
        stats: { stoppedEarly: true },
      });
      expect(serializedLogs()).not.toContain('LTAI');
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      abortSpy.mockRestore();
    }
  });
});
