import { createHash, randomUUID } from 'node:crypto';
import { utimes, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { SchedulerRegistry } from '@nestjs/schedule';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';
import { CleanupService } from './cleanup.service';

function md5(data: Buffer): string {
  return createHash('md5').update(data).digest('hex');
}

describe('过期清理与服务重启恢复', () => {
  let ctx: TestAppContext;
  let storage: StorageService;
  let cleanupService: CleanupService;

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(StorageService);
    cleanupService = ctx.app.get(CleanupService);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await resetTestStorage(storage);
    jest.restoreAllMocks();
  });

  async function seedSession(
    userId: bigint,
    options: {
      status: 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
      expiresAt?: Date;
      updatedAt?: Date;
      chunkData?: Buffer;
    },
  ): Promise<string> {
    const sessionId = randomUUID();
    const content = options.chunkData ?? Buffer.from('chunkdata');
    await ctx.prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: createHash('sha256').update(sessionId).digest('hex'),
        originalName: 'cleanup-test.bin',
        totalSize: BigInt(content.length),
        chunkSize: Math.max(content.length, 1),
        totalChunks: content.length > 0 ? 1 : 0,
        fileHash: createHash('sha256').update(content).digest('hex'),
        status: options.status,
        expiresAt: options.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    if (options.updatedAt) {
      await ctx.prisma
        .$executeRaw`UPDATE upload_sessions SET updated_at = ${options.updatedAt} WHERE id = ${sessionId}`;
    }
    if (options.chunkData) {
      await storage.writeChunk(sessionId, 0, Readable.from([options.chunkData]));
      await ctx.prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex: 0,
          chunkSize: options.chunkData.length,
          checksum: md5(options.chunkData),
          storageKey: `chunks/${sessionId}/0.part`,
        },
      });
    }
    return sessionId;
  }

  async function tmpFiles(): Promise<string[]> {
    const { readdir } = await import('node:fs/promises');
    return readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
  }

  it('清理过期 ACTIVE 会话、过期结束会话、孤儿分片目录、过期临时文件与过期登录会话', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'cleanup_user' });
    const now = new Date();

    const expiredActive = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() - 60_000),
      chunkData: Buffer.from('expired-chunk'),
    });
    const expiredTemp = await storage.writeTempMerge(
      expiredActive,
      Readable.from([Buffer.from('expired-temp')]),
    );
    const freshActive = await seedSession(user.id, {
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      chunkData: Buffer.from('fresh-chunk'),
    });
    const freshTemp = await storage.writeTempMerge(
      freshActive,
      Readable.from([Buffer.from('fresh-temp')]),
    );
    const oldEnded = await seedSession(user.id, {
      status: 'CANCELED',
      updatedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
    });
    const recentEnded = await seedSession(user.id, {
      status: 'COMPLETED',
      updatedAt: new Date(now.getTime() - 60_000),
    });

    // 无对应会话记录的孤儿分片目录
    const orphanSessionId = randomUUID();
    await storage.writeChunk(orphanSessionId, 0, Readable.from([Buffer.from('orphan')]));

    // 超时临时文件（无对应会话）与新鲜临时文件
    const staleTempSession = randomUUID();
    const staleTemp = await storage.writeTempMerge(
      staleTempSession,
      Readable.from([Buffer.from('stale-temp')]),
    );
    const staleTempPath = path.join(getTestDataDir(), 'tmp', path.basename(staleTemp.storageKey));
    const oldDate = new Date(now.getTime() - 60 * 60 * 1000);
    await utimes(staleTempPath, oldDate, oldDate);
    const legacyWriting = path.join(getTestDataDir(), 'tmp', '.writing-old.part');
    await writeFile(legacyWriting, 'old');
    await utimes(legacyWriting, oldDate, oldDate);
    const freshTempSession = randomUUID();
    const freshOrphanTemp = await storage.writeTempMerge(
      freshTempSession,
      Readable.from([Buffer.from('fresh-orphan-temp')]),
    );

    const expiredAuth = await ctx.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update('expired-auth').digest('hex'),
        expiresAt: new Date(now.getTime() - 60_000),
      },
    });
    const validAuth = await ctx.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update('valid-auth').digest('hex'),
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      },
    });

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({
      expiredSessions: 1,
      deletedEndedSessions: 1,
      expiredAuthSessions: 1,
      failedSteps: 0,
    });
    expect(stats!.orphanChunkDirs).toBeGreaterThanOrEqual(1);
    expect(stats!.staleTempFiles).toBeGreaterThanOrEqual(2);

    // 过期会话被标记 EXPIRED、分片记录/磁盘/临时文件清理
    const expiredRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: expiredActive },
    });
    expect(expiredRow.status).toBe('EXPIRED');
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId: expiredActive } })).toBe(0);
    expect(await storage.statChunk(expiredActive, 0)).toBeNull();
    expect(await tmpFiles()).not.toContain(path.basename(expiredTemp.storageKey));

    // 活跃未过期会话不受影响
    const freshRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: freshActive },
    });
    expect(freshRow.status).toBe('ACTIVE');
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId: freshActive } })).toBe(1);
    expect(await storage.statChunk(freshActive, 0)).not.toBeNull();
    expect(await tmpFiles()).toContain(path.basename(freshTemp.storageKey));

    // 超期已结束会话被删除，近期结束会话保留
    expect(await ctx.prisma.uploadSession.findUnique({ where: { id: oldEnded } })).toBeNull();
    expect(
      await ctx.prisma.uploadSession.findUnique({ where: { id: recentEnded } }),
    ).not.toBeNull();

    // 孤儿分片目录被清理
    expect(await storage.statChunk(orphanSessionId, 0)).toBeNull();

    // 超时临时文件被清理，新鲜临时文件保留
    const remainingTmp = await tmpFiles();
    expect(remainingTmp).not.toContain(path.basename(staleTemp.storageKey));
    expect(remainingTmp).not.toContain('.writing-old.part');
    expect(remainingTmp).toContain(path.basename(freshOrphanTemp.storageKey));

    // 过期登录会话被清理，有效会话保留
    expect(await ctx.prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();
    expect(await ctx.prisma.authSession.findUnique({ where: { id: validAuth.id } })).not.toBeNull();
  });

  it('恢复卡住的 MERGING 会话而不影响未超时或活跃的合并', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'merging_user' });
    const oldDate = new Date(Date.now() - 31 * 60 * 1000);
    const stale = await seedSession(user.id, {
      status: 'MERGING',
      updatedAt: oldDate,
      chunkData: Buffer.from('stale'),
    });
    const staleTemp = await storage.writeTempMerge(stale, Readable.from([Buffer.from('t')]));
    const fresh = await seedSession(user.id, {
      status: 'MERGING',
      updatedAt: new Date(),
      chunkData: Buffer.from('fresh'),
    });
    const freshTemp = await storage.writeTempMerge(fresh, Readable.from([Buffer.from('t')]));

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).toMatchObject({ recoveredMerging: 1, failedSteps: 0 });
    expect(
      (await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: stale } })).status,
    ).toBe('ACTIVE');
    expect(
      (await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: fresh } })).status,
    ).toBe('MERGING');
    const remaining = await tmpFiles();
    expect(remaining).not.toContain(path.basename(staleTemp.storageKey));
    expect(remaining).toContain(path.basename(freshTemp.storageKey));
  });

  it('清理磁盘孤儿最终文件：超过阈值且无数据库记录的文件被删除', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'orphan_file_user' });
    // 正常记录与文件（保留）
    const content = Buffer.from('valid-file');
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([content]));
    const key = await storage.commitTempToFinal(temp.storageKey, 'txt');
    await ctx.prisma.file.create({
      data: {
        originalName: 'valid.txt',
        storageKey: key,
        extension: 'txt',
        category: 'OTHER',
        mimeType: 'text/plain',
        size: BigInt(content.length),
        uploaderId: user.id,
        uploaderUsername: 'orphan_file_user',
      },
    });
    // 无 DB 记录的孤儿文件（旧 → 应删除；新 → 保留）
    const oldTemp = await storage.writeTempMerge(randomUUID(), Readable.from([Buffer.from('old')]));
    const oldKey = await storage.commitTempToFinal(oldTemp.storageKey, 'txt');
    const freshTemp = await storage.writeTempMerge(
      randomUUID(),
      Readable.from([Buffer.from('fresh')]),
    );
    const freshKey = await storage.commitTempToFinal(freshTemp.storageKey, 'txt');
    const oldDate = new Date(Date.now() - 60 * 60 * 1000);
    const { utimes } = await import('node:fs/promises');
    await utimes(path.join(getTestDataDir(), ...oldKey.split('/')), oldDate, oldDate);

    const stats = await cleanupService.runCleanup('manual');
    expect(stats?.orphanFiles).toBeGreaterThanOrEqual(1);
    expect(await storage.statFile(oldKey)).toBeNull();
    expect(await storage.statFile(freshKey)).not.toBeNull();
    expect(await storage.statFile(key)).not.toBeNull();
  });

  it('清理任务单飞：并发触发时第二次直接跳过；单项失败不中断其他步骤', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'singleflight_user' });
    const expiredAuth = await ctx.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update('expired-sf').digest('hex'),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    jest.spyOn(storage, 'listChunkSessionDirs').mockRejectedValueOnce(new Error('模拟磁盘错误'));

    const firstPromise = cleanupService.runCleanup('manual');
    const secondPromise = cleanupService.runCleanup('manual');
    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    expect(second).toBeNull();
    expect(first?.failedSteps).toBe(1);
    expect(first?.expiredAuthSessions).toBe(1);
    expect(await ctx.prisma.authSession.findUnique({ where: { id: expiredAuth.id } })).toBeNull();
  });

  it('清理任务输出每步统计、耗时与截断脱敏后的失败原因', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'cleanup_log_user' });
    await ctx.prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update('expired-auth-log').digest('hex'),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const sensitiveReason =
      `清理失败 ${'x'.repeat(600)}\n` +
      'Authorization: OSS LTAI5tCleanupAccessKeyId123456:cleanupAuthorizationSignature ' +
      'Signature=cleanupSignatureValue&OSSAccessKeyId=LTAI5tCleanupAccessKeyId123456';
    jest.spyOn(storage, 'listChunkSessionDirs').mockRejectedValueOnce(new Error(sensitiveReason));

    const internalLogger = (
      cleanupService as unknown as {
        logger: {
          info: (...args: unknown[]) => void;
          error: (...args: unknown[]) => void;
        };
      }
    ).logger;
    const infoSpy = jest.spyOn(internalLogger, 'info');
    const errorSpy = jest.spyOn(internalLogger, 'error');

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats!.failedSteps).toBe(1);
    expect(stats!.steps).toHaveLength(8);
    expect(stats!.steps.map((step) => step.step)).toEqual([
      'expireUploadSessions',
      'cleanupOssUploadSessions',
      'recoverStaleMerging',
      'cleanupEndedSessions',
      'cleanupOrphanChunkDirs',
      'cleanupOrphanFiles',
      'cleanupStaleTempFiles',
      'cleanupExpiredAuthSessions',
    ]);

    const failedStep = stats!.steps.find((step) => step.step === 'cleanupOrphanChunkDirs');
    expect(failedStep).toMatchObject({
      step: 'cleanupOrphanChunkDirs',
      outcome: 'failure',
      stats: {},
    });
    expect(typeof failedStep?.durationMs).toBe('number');
    expect(failedStep?.durationMs).toBeGreaterThanOrEqual(0);
    expect(failedStep?.err).toBeDefined();
    expect(failedStep!.err!.length).toBeLessThanOrEqual(512);
    expect(failedStep!.err!.endsWith('…')).toBe(true);
    for (const secret of [
      'LTAI5tCleanupAccessKeyId123456',
      'cleanupAuthorizationSignature',
      'cleanupSignatureValue',
    ]) {
      expect(failedStep!.err).not.toContain(secret);
    }

    const authStep = stats!.steps.find((step) => step.step === 'cleanupExpiredAuthSessions');
    expect(authStep).toMatchObject({
      outcome: 'success',
      stats: { expiredAuthSessions: 1 },
    });

    const stepInfoLogs = infoSpy.mock.calls.filter(
      ([fields]) =>
        typeof fields === 'object' &&
        fields !== null &&
        typeof (fields as { step?: unknown }).step === 'string',
    );
    expect(stepInfoLogs).toHaveLength(7);
    const failureLog = errorSpy.mock.calls.find(
      ([fields]) =>
        typeof fields === 'object' &&
        fields !== null &&
        (fields as { step?: unknown }).step === 'cleanupOrphanChunkDirs',
    );
    const failureFields = failureLog?.[0] as
      | { step?: unknown; outcome?: unknown; err?: unknown; stats?: unknown; durationMs?: unknown }
      | undefined;
    expect(failureFields).toMatchObject({
      step: 'cleanupOrphanChunkDirs',
      outcome: 'failure',
      err: failedStep!.err,
      stats: {},
    });
    expect(typeof failureFields?.durationMs).toBe('number');
    const finalLog = infoSpy.mock.calls.find(([, message]) => message === '上传清理任务结束');
    const finalFields = finalLog?.[0] as
      | {
          trigger?: unknown;
          outcome?: unknown;
          durationMs?: unknown;
          stats?: { steps?: unknown[] };
        }
      | undefined;
    expect(finalFields).toMatchObject({ trigger: 'manual', outcome: 'partial' });
    expect(typeof finalFields?.durationMs).toBe('number');
    expect(finalFields?.stats?.steps).toHaveLength(8);
    infoSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('已注册清理定时任务（CronJob）', () => {
    const registry = ctx.app.get(SchedulerRegistry);
    expect(registry.getCronJobs().has('arkiv-upload-cleanup')).toBe(true);
  });
});
