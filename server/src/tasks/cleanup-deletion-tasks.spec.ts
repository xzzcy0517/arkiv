import { createHash, randomUUID } from 'node:crypto';
import { utimes } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { ErrorCode } from '../common/errors/error-codes';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import {
  STORAGE_DELETION_RETRY_BASE_DELAY_MS,
  STORAGE_DELETION_RETRY_MAX_DELAY_MS,
} from '../files/storage-deletion-tasks.service';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import {
  CleanupService,
  STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
  STORAGE_DELETION_CLEANUP_CONCURRENCY,
} from './cleanup.service';

const BUCKET = 'arkiv-deletion-cleanup-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tDeletionCleanupKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'cleanup-deletion-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.cleanupDeletionTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'cleanup-deletion-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'cleanup-deletion-temp-token-marker+/=';
const CUSTOM_DOMAIN = 'https://oss.deletion-cleanup.example.com';
const UPLOAD_PREFIX = 'dev/';
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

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
  'cleanupDeletionSignatureValue',
  'cleanupDeletionAuthorizationSignature',
  'cleanupDeletionAuthSignature',
];

type LogFields = Record<string, unknown>;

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

describe('清理任务：待删除 OSS 文件任务重试清理（TODO 8.2）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let appConfig: AppConfigService;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let cleanupService: CleanupService;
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

  async function createUser(username: string): Promise<{ id: bigint; username: string }> {
    return prisma.user.create({
      data: { username, passwordHash: 'hash', role: 'SUB_ADMIN' },
      select: { id: true, username: true },
    });
  }

  async function seedTask(
    options: {
      storageType?: StorageType;
      objectKey?: string;
      storageKey?: string;
      attempts?: number;
      lastError?: string;
      nextRetryAt?: Date | null;
      seedObject?: boolean;
    } = {},
  ): Promise<{ id: bigint; objectKey: string; storageKey: string }> {
    const storageType = options.storageType ?? StorageType.OSS;
    const objectKey =
      options.objectKey ?? `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`;
    const storageKey =
      options.storageKey ??
      (storageType === StorageType.OSS ? objectKey : `local-files/${randomUUID()}.pdf`);
    const nextRetryAt =
      options.nextRetryAt === undefined ? new Date(Date.now() - MINUTE_MS) : options.nextRetryAt;
    const task = await prisma.storageDeletionTask.create({
      data: {
        storageType,
        storageKey,
        attempts: options.attempts ?? 0,
        ...(options.lastError !== undefined ? { lastError: options.lastError } : {}),
        nextRetryAt,
      },
    });
    if (storageType === StorageType.OSS && (options.seedObject ?? true)) {
      ossFake.seedObject({
        objectKey,
        content: Buffer.from(`deletion-cleanup:${objectKey}`),
        contentType: 'application/pdf',
      });
    }
    return { id: task.id, objectKey, storageKey };
  }

  function deleteObjectCalls() {
    return ossFake.calls.filter((call) => call.operation === 'deleteObject');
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

  function stepOf(stats: NonNullable<Awaited<ReturnType<CleanupService['runCleanup']>>>) {
    return stats.steps.find((step) => step.step === 'cleanupStorageDeletionTasks');
  }

  function expectRetryDelay(
    nextRetryAt: Date | null,
    attempts: number,
    before: number,
    after: number,
  ): void {
    expect(nextRetryAt).toBeInstanceOf(Date);
    const expectedDelay = Math.min(
      STORAGE_DELETION_RETRY_MAX_DELAY_MS,
      STORAGE_DELETION_RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1),
    );
    const actual = (nextRetryAt as Date).getTime();
    expect(actual).toBeGreaterThanOrEqual(before + expectedDelay - 1000);
    expect(actual).toBeLessThanOrEqual(after + expectedDelay + 1000);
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

  it('到期任务成功删除对象与任务行；未到期/本地任务不处理，本地孤儿文件清理回归', async () => {
    const now = Date.now();
    const due = await seedTask({ nextRetryAt: new Date(now - MINUTE_MS) });
    const dueNull = await seedTask({ nextRetryAt: null });
    const future = await seedTask({ nextRetryAt: new Date(now + HOUR_MS) });
    const local = await seedTask({
      storageType: StorageType.LOCAL,
      nextRetryAt: new Date(now - MINUTE_MS),
    });
    // 唯一约束 (storage_type, storage_key) 防止同一对象重复入队。
    await expect(
      prisma.storageDeletionTask.create({
        data: { storageType: StorageType.OSS, storageKey: due.objectKey },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    // 本地清理回归：孤儿最终文件仍由现有逻辑清理。
    const orphanTemp = await storage.writeTempMerge(
      randomUUID(),
      Readable.from([Buffer.from('local-orphan')]),
    );
    const orphanKey = await storage.commitTempToFinal(orphanTemp.storageKey, 'txt');
    const oldDate = new Date(now - HOUR_MS);
    await utimes(path.join(getTestDataDir(), ...orphanKey.split('/')), oldDate, oldDate);

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 2,
      completedDeletionTasks: 2,
      failedDeletionTasks: 0,
      skippedDeletionTasks: 0,
      deferredDeletionTasks: 0,
    });
    expect(stats!.orphanFiles).toBeGreaterThanOrEqual(1);
    expect(stepOf(stats!)).toMatchObject({
      step: 'cleanupStorageDeletionTasks',
      outcome: 'success',
      stats: { scannedDeletionTasks: 2, completedDeletionTasks: 2 },
    });

    // 仅到期 OSS 任务被删除且对应对象被删除；未到期 OSS 与本地任务保留。
    expect(await prisma.storageDeletionTask.findUnique({ where: { id: due.id } })).toBeNull();
    expect(await prisma.storageDeletionTask.findUnique({ where: { id: dueNull.id } })).toBeNull();
    expect(
      await prisma.storageDeletionTask.findUnique({ where: { id: future.id } }),
    ).not.toBeNull();
    expect(await prisma.storageDeletionTask.findUnique({ where: { id: local.id } })).not.toBeNull();
    expect(ossFake.hasObject(due.objectKey)).toBe(false);
    expect(ossFake.hasObject(dueNull.objectKey)).toBe(false);
    expect(ossFake.hasObject(future.objectKey)).toBe(true);

    expect(
      deleteObjectCalls()
        .map((call) => call.objectKey)
        .sort(),
    ).toEqual([due.objectKey, dueNull.objectKey].sort());
    expect(await storage.statFile(orphanKey)).toBeNull();

    // 任务日志包含扫描/成功/失败计数与批量/并发参数。
    expect(findLog(infoSpy, '待删除 OSS 文件任务清理步骤完成')).toMatchObject({
      step: 'cleanupStorageDeletionTasks',
      storageType: 'OSS',
      scanned: 2,
      completed: 2,
      failed: 0,
      skipped: 0,
      deferred: 0,
      batchLimit: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
      concurrency: STORAGE_DELETION_CLEANUP_CONCURRENCY,
      hasMore: false,
      outcome: 'success',
    });
    const taskSuccessLogs = findLogs(infoSpy, '待删除 OSS 文件任务清理完成');
    expect(taskSuccessLogs).toHaveLength(2);
    for (const log of taskSuccessLogs) {
      expect(log).toMatchObject({
        storageType: 'OSS',
        operation: 'deleteOssObject',
        trigger: 'cleanup_retry',
        outcome: 'success',
      });
    }
    expectNoCredentialLeaks(serializedLogs());

    // 任务行删除后允许同一对象键重新入队。
    const requeued = await prisma.storageDeletionTask.create({
      data: {
        storageType: StorageType.OSS,
        storageKey: due.objectKey,
        nextRetryAt: null,
      },
    });
    expect(requeued.id).toBeGreaterThan(0n);
  });

  it('DeleteObject 返回 NoSuchKey 或对象已不存在时视为成功并移除任务行', async () => {
    const noSuchKey = await seedTask({ seedObject: false });
    const alreadyMissing = await seedTask({ seedObject: false });
    ossFake.failNext('deleteObject', {
      code: 'NoSuchKey',
      status: 404,
      objectKey: noSuchKey.objectKey,
      requestId: 'cleanup-deletion-nosuch-key',
      retryable: false,
      message: 'NoSuchKey: object already gone',
    });

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 2,
      completedDeletionTasks: 2,
      failedDeletionTasks: 0,
      skippedDeletionTasks: 0,
      deferredDeletionTasks: 0,
    });
    expect(stepOf(stats!)).toMatchObject({
      step: 'cleanupStorageDeletionTasks',
      outcome: 'success',
      stats: { scannedDeletionTasks: 2, completedDeletionTasks: 2 },
    });
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(
      deleteObjectCalls()
        .map((call) => call.objectKey)
        .sort(),
    ).toEqual([noSuchKey.objectKey, alreadyMissing.objectKey].sort());

    const successLogs = findLogs(infoSpy, '待删除 OSS 文件任务清理完成');
    expect(successLogs).toHaveLength(2);
    expect(successLogs.find((log) => log.objectKey === noSuchKey.objectKey)).toMatchObject({
      outcome: 'success',
      ossCode: 'NoSuchKey',
      trigger: 'cleanup_retry',
    });
    expect(successLogs.find((log) => log.objectKey === alreadyMissing.objectKey)).toMatchObject({
      outcome: 'success',
      trigger: 'cleanup_retry',
    });
    expectNoCredentialLeaks(serializedLogs());
  });

  it('失败递增 attempts、脱敏记录 last_error 并按指数退避；未到期不重复处理，恢复后成功', async () => {
    const task = await seedTask({ attempts: 0 });
    const sensitiveMessage = [
      'ServiceUnavailable delete failed',
      `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
      `SecurityToken=${TEMP_SECURITY_TOKEN}`,
      `Signature=cleanupDeletionSignatureValue`,
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupDeletionAuthorizationSignature`,
      `payload=${'x'.repeat(700)}`,
    ].join(' ');
    ossFake.failNext('deleteObject', {
      code: 'ServiceUnavailable',
      status: 503,
      objectKey: task.objectKey,
      requestId: 'cleanup-deletion-503',
      retryable: true,
      message: sensitiveMessage,
    });

    const beforeFirst = Date.now();
    const first = await cleanupService.runCleanup('manual');
    const afterFirst = Date.now();
    expect(first).not.toBeNull();
    expect(first).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 1,
      completedDeletionTasks: 0,
      failedDeletionTasks: 1,
      skippedDeletionTasks: 0,
      deferredDeletionTasks: 0,
    });
    expect(stepOf(first!)).toMatchObject({
      step: 'cleanupStorageDeletionTasks',
      outcome: 'success',
      stats: { scannedDeletionTasks: 1, failedDeletionTasks: 1 },
    });
    expect(ossFake.hasObject(task.objectKey)).toBe(true);

    const failedRow = await prisma.storageDeletionTask.findUniqueOrThrow({
      where: { id: task.id },
    });
    expect(failedRow.attempts).toBe(1);
    expect(failedRow.lastError).toBeTruthy();
    expect(failedRow.lastError!.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
    expect(failedRow.lastError).toContain('ossCode=ServiceUnavailable');
    expect(failedRow.lastError).toContain('requestId=cleanup-deletion-503');
    expect(failedRow.lastError!.length).toBeLessThanOrEqual(512);
    for (const marker of SECRET_MARKERS) {
      expect(failedRow.lastError).not.toContain(marker);
    }
    expectRetryDelay(failedRow.nextRetryAt, 1, beforeFirst, afterFirst);
    const firstNextRetryAt = failedRow.nextRetryAt!.toISOString();

    const failureLog = findLog(warnSpy, '待删除 OSS 文件任务清理失败，将按退避策略重试');
    expect(failureLog).toMatchObject({
      storageType: 'OSS',
      objectKey: task.objectKey,
      taskId: task.id.toString(),
      operation: 'deleteOssObject',
      trigger: 'cleanup_retry',
      outcome: 'failure',
      code: ErrorCode.OSS_DELETE_FAILED,
      attempts: 1,
      nextRetryAt: firstNextRetryAt,
      ossCode: 'ServiceUnavailable',
      requestId: 'cleanup-deletion-503',
      retryable: true,
    });
    expect(typeof failureLog?.err).toBe('string');
    expect((failureLog!.err as string).length).toBeLessThanOrEqual(512);
    expectNoCredentialLeaks(serializedLogs());

    // next_retry_at 仍在未来：立即再次清理不会高频重试。
    ossFake.resetCalls();
    const immediate = await cleanupService.runCleanup('manual');
    expect(immediate).not.toBeNull();
    expect(immediate).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 0,
      completedDeletionTasks: 0,
      failedDeletionTasks: 0,
    });
    expect(deleteObjectCalls()).toHaveLength(0);
    expect(
      (await prisma.storageDeletionTask.findUniqueOrThrow({ where: { id: task.id } })).attempts,
    ).toBe(1);

    // 模拟到期后再次失败：attempts 递增到 3，退避时间按指数增长（base * 4）。
    await prisma.storageDeletionTask.update({
      where: { id: task.id },
      data: { attempts: 2, nextRetryAt: new Date(Date.now() - MINUTE_MS) },
    });
    ossFake.failNext('deleteObject', {
      code: 'ServiceUnavailable',
      status: 503,
      objectKey: task.objectKey,
      requestId: 'cleanup-deletion-503-again',
      retryable: true,
      message: 'ServiceUnavailable retry failed',
    });
    const beforeSecond = Date.now();
    const second = await cleanupService.runCleanup('manual');
    const afterSecond = Date.now();
    expect(second).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 1,
      failedDeletionTasks: 1,
      completedDeletionTasks: 0,
    });
    const failedAgain = await prisma.storageDeletionTask.findUniqueOrThrow({
      where: { id: task.id },
    });
    expect(failedAgain.attempts).toBe(3);
    expect(failedAgain.lastError).toContain('requestId=cleanup-deletion-503-again');
    expectRetryDelay(failedAgain.nextRetryAt, 3, beforeSecond, afterSecond);
    expect(ossFake.hasObject(task.objectKey)).toBe(true);

    // 故障恢复且到期后：成功删除对象并移除任务行。
    ossFake.clearFailures();
    await prisma.storageDeletionTask.update({
      where: { id: task.id },
      data: { nextRetryAt: new Date(Date.now() - MINUTE_MS) },
    });
    ossFake.resetCalls();
    const recovered = await cleanupService.runCleanup('manual');
    expect(recovered).not.toBeNull();
    expect(recovered).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 1,
      completedDeletionTasks: 1,
      failedDeletionTasks: 0,
    });
    expect(deleteObjectCalls()).toHaveLength(1);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(ossFake.hasObject(task.objectKey)).toBe(false);
    expectNoCredentialLeaks(serializedLogs());
  });

  it('单个任务失败不影响其他任务：last_error 与失败日志截断脱敏，成功任务照常清理', async () => {
    const success1 = await seedTask();
    const failing = await seedTask();
    const success2 = await seedTask();
    const sensitiveLong =
      `raw delete failure ${'y'.repeat(700)}\n` +
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupDeletionAuthSignature ` +
      `Signature=cleanupDeletionSignatureValue AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `SecurityToken=${TEMP_SECURITY_TOKEN}`;
    const originalDelete = ossFake.deleteObject.bind(ossFake);
    const deleteSpy = jest.spyOn(ossFake, 'deleteObject').mockImplementation(async (input) => {
      if (input.objectKey === failing.objectKey) {
        throw new Error(sensitiveLong);
      }
      return originalDelete(input);
    });

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 0,
        scannedDeletionTasks: 3,
        completedDeletionTasks: 2,
        failedDeletionTasks: 1,
        skippedDeletionTasks: 0,
        deferredDeletionTasks: 0,
      });
      expect(stepOf(stats!)).toMatchObject({
        step: 'cleanupStorageDeletionTasks',
        outcome: 'success',
        stats: {
          scannedDeletionTasks: 3,
          completedDeletionTasks: 2,
          failedDeletionTasks: 1,
        },
      });

      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: success1.id } }),
      ).toBeNull();
      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: success2.id } }),
      ).toBeNull();
      expect(ossFake.hasObject(success1.objectKey)).toBe(false);
      expect(ossFake.hasObject(success2.objectKey)).toBe(false);

      const failedRow = await prisma.storageDeletionTask.findUniqueOrThrow({
        where: { id: failing.id },
      });
      expect(failedRow.attempts).toBe(1);
      expect(failedRow.lastError).toBeTruthy();
      expect(failedRow.lastError!.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
      expect(failedRow.lastError!.length).toBeLessThanOrEqual(512);
      expect(failedRow.lastError!.endsWith('…')).toBe(true);
      for (const marker of SECRET_MARKERS) {
        expect(failedRow.lastError).not.toContain(marker);
      }
      expect(ossFake.hasObject(failing.objectKey)).toBe(true);

      const failureLog = findLog(warnSpy, '待删除 OSS 文件任务清理失败，将按退避策略重试');
      expect(failureLog).toMatchObject({
        storageType: 'OSS',
        objectKey: failing.objectKey,
        taskId: failing.id.toString(),
        operation: 'deleteOssObject',
        trigger: 'cleanup_retry',
        outcome: 'failure',
        attempts: 1,
      });
      expect(typeof failureLog?.err).toBe('string');
      expect((failureLog!.err as string).length).toBeLessThanOrEqual(512);
      expect((failureLog!.err as string).endsWith('…')).toBe(true);
      expectNoCredentialLeaks(serializedLogs());

      expect(findLog(infoSpy, '待删除 OSS 文件任务清理步骤完成')).toMatchObject({
        scanned: 3,
        completed: 2,
        failed: 1,
        skipped: 0,
        outcome: 'partial',
      });
    } finally {
      deleteSpy.mockRestore();
    }
  });

  it('单次批量上限 50 与有限并发 3：超出任务留待下次清理', async () => {
    const total = STORAGE_DELETION_CLEANUP_BATCH_LIMIT + 5;
    const keys = Array.from(
      { length: total },
      (_, index) =>
        `${UPLOAD_PREFIX}files/batch/${String(index).padStart(3, '0')}-${randomUUID()}.pdf`,
    );
    const dueAt = new Date(Date.now() - MINUTE_MS);
    await prisma.storageDeletionTask.createMany({
      data: keys.map((key) => ({
        storageType: StorageType.OSS,
        storageKey: key,
        nextRetryAt: dueAt,
      })),
    });
    for (const key of keys) {
      ossFake.seedObject({ objectKey: key, content: Buffer.from(`batch:${key}`) });
    }

    let activeCalls = 0;
    let maxConcurrentCalls = 0;
    const originalDelete = ossFake.deleteObject.bind(ossFake);
    const deleteSpy = jest.spyOn(ossFake, 'deleteObject').mockImplementation(async (input) => {
      activeCalls += 1;
      maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls);
      try {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await originalDelete(input);
      } finally {
        activeCalls -= 1;
      }
    });

    try {
      ossFake.resetCalls();
      const first = await cleanupService.runCleanup('manual');
      expect(first).not.toBeNull();
      expect(first).toMatchObject({
        failedSteps: 0,
        scannedDeletionTasks: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        completedDeletionTasks: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        failedDeletionTasks: 0,
        skippedDeletionTasks: 0,
        deferredDeletionTasks: 5,
      });
      expect(stepOf(first!)).toMatchObject({
        step: 'cleanupStorageDeletionTasks',
        outcome: 'success',
        stats: {
          scannedDeletionTasks: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
          completedDeletionTasks: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
          deferredDeletionTasks: 5,
        },
      });
      expect(maxConcurrentCalls).toBeLessThanOrEqual(STORAGE_DELETION_CLEANUP_CONCURRENCY);
      expect(maxConcurrentCalls).toBeGreaterThanOrEqual(1);
      expect(deleteObjectCalls()).toHaveLength(STORAGE_DELETION_CLEANUP_BATCH_LIMIT);
      expect(await prisma.storageDeletionTask.count()).toBe(5);
      expect(findLog(infoSpy, '待删除 OSS 文件任务清理步骤完成')).toMatchObject({
        scanned: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        completed: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        failed: 0,
        deferred: 5,
        hasMore: true,
        batchLimit: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        concurrency: STORAGE_DELETION_CLEANUP_CONCURRENCY,
        outcome: 'success',
      });

      const second = await cleanupService.runCleanup('manual');
      expect(second).not.toBeNull();
      expect(second).toMatchObject({
        failedSteps: 0,
        scannedDeletionTasks: 5,
        completedDeletionTasks: 5,
        failedDeletionTasks: 0,
        skippedDeletionTasks: 0,
        deferredDeletionTasks: 0,
      });
      expect(deleteObjectCalls()).toHaveLength(total);
      expect(await prisma.storageDeletionTask.count()).toBe(0);
      expect(keys.every((key) => !ossFake.hasObject(key))).toBe(true);
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      deleteSpy.mockRestore();
    }
  });

  it('清理单飞：待删除任务 DeleteObject 执行期间再次触发返回 null', async () => {
    const task = await seedTask();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalDelete = ossFake.deleteObject.bind(ossFake);
    const deleteSpy = jest.spyOn(ossFake, 'deleteObject').mockImplementationOnce(async (input) => {
      await gate;
      return originalDelete(input);
    });

    try {
      const firstPromise = cleanupService.runCleanup('manual');
      await waitFor(
        () => deleteSpy.mock.calls.length === 1,
        '等待待删除任务 DeleteObject 调用超时',
      );
      const second = await cleanupService.runCleanup('manual');
      expect(second).toBeNull();
      release();
      const first = await firstPromise;
      expect(first).not.toBeNull();
      expect(first).toMatchObject({
        failedSteps: 0,
        scannedDeletionTasks: 1,
        completedDeletionTasks: 1,
        failedDeletionTasks: 0,
      });
    } finally {
      deleteSpy.mockRestore();
    }

    expect(deleteObjectCalls()).toHaveLength(1);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(ossFake.hasObject(task.objectKey)).toBe(false);
  });

  it('待删除任务步骤异常时失败隔离：记录截断脱敏原因且其他清理步骤继续', async () => {
    const user = await createUser('cleanup_deletion_step_fail');
    const expiredAuth = await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update('cleanup-deletion-step-fail').digest('hex'),
        expiresAt: new Date(Date.now() - MINUTE_MS),
      },
    });
    const task = await seedTask();
    const sensitiveReason =
      `待删除任务查询失败 ${'z'.repeat(700)}\n` +
      `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:cleanupDeletionAuthSignature ` +
      `Signature=cleanupDeletionSignatureValue AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`;
    const findManySpy = jest
      .spyOn(prisma.storageDeletionTask, 'findMany')
      .mockRejectedValueOnce(new Error(sensitiveReason));

    try {
      const stats = await cleanupService.runCleanup('manual');
      expect(stats).not.toBeNull();
      expect(stats).toMatchObject({
        failedSteps: 1,
        scannedDeletionTasks: 0,
        completedDeletionTasks: 0,
        failedDeletionTasks: 0,
        expiredAuthSessions: 1,
      });
      const failedStep = stepOf(stats!);
      expect(failedStep).toMatchObject({
        step: 'cleanupStorageDeletionTasks',
        outcome: 'failure',
        stats: {},
      });
      expect(typeof failedStep?.err).toBe('string');
      expect(failedStep!.err!.length).toBeLessThanOrEqual(512);
      expect(failedStep!.err!.endsWith('…')).toBe(true);
      expectNoCredentialLeaks(failedStep!.err!);
      expect(await prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();
      expect(
        await prisma.storageDeletionTask.findUnique({ where: { id: task.id } }),
      ).not.toBeNull();
      expect(ossFake.hasObject(task.objectKey)).toBe(true);

      const failureLog = findLog(errorSpy, '清理步骤失败');
      expect(failureLog).toMatchObject({
        step: 'cleanupStorageDeletionTasks',
        outcome: 'failure',
        err: failedStep!.err,
      });
      expectNoCredentialLeaks(serializedLogs());
    } finally {
      findManySpy.mockRestore();
    }
  });

  it('服务重启后待办任务仍可被清理', async () => {
    const due = await seedTask();
    const future = await seedTask({ nextRetryAt: new Date(Date.now() + HOUR_MS) });

    // 模拟服务重启：关闭当前应用实例，用同一数据库与外部 OSS 重新创建新实例。
    await app.close();
    app = await createApp({ ossFake, stsFake, appConfig });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    cleanupService = app.get(CleanupService);
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();

    expect(await prisma.storageDeletionTask.findUnique({ where: { id: due.id } })).not.toBeNull();
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      failedSteps: 0,
      scannedDeletionTasks: 1,
      completedDeletionTasks: 1,
      failedDeletionTasks: 0,
    });
    expect(await prisma.storageDeletionTask.findUnique({ where: { id: due.id } })).toBeNull();
    expect(
      await prisma.storageDeletionTask.findUnique({ where: { id: future.id } }),
    ).not.toBeNull();
    expect(ossFake.hasObject(due.objectKey)).toBe(false);
    expect(ossFake.hasObject(future.objectKey)).toBe(true);
    expectNoCredentialLeaks(serializedLogs());
  });
});
