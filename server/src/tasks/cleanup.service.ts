import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { UploadSessionStatus } from '@prisma/client';
import { CronJob } from 'cron';
import { PinoLogger } from 'nestjs-pino';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { UploadsService } from '../uploads/uploads.service';

export type CleanupCounterKey =
  | 'expiredSessions'
  | 'recoveredMerging'
  | 'deletedEndedSessions'
  | 'orphanChunkDirs'
  | 'orphanFiles'
  | 'staleTempFiles'
  | 'expiredAuthSessions';

export interface CleanupStepResult {
  step: string;
  outcome: 'success' | 'failure';
  durationMs: number;
  /** 该步骤实际变更的统计计数（只包含非零变更项）。 */
  stats: Partial<Record<CleanupCounterKey, number>>;
  /** 失败原因（已脱敏并截断）；成功时不出现。 */
  err?: string;
}

export interface CleanupStats {
  startedAt: string;
  finishedAt?: string;
  expiredSessions: number;
  recoveredMerging: number;
  deletedEndedSessions: number;
  orphanChunkDirs: number;
  orphanFiles: number;
  staleTempFiles: number;
  expiredAuthSessions: number;
  failedSteps: number;
  /** 各清理步骤的结果、耗时与计数，便于运维排查与验收。 */
  steps: CleanupStepResult[];
}

const CLEANUP_COUNTER_KEYS: readonly CleanupCounterKey[] = [
  'expiredSessions',
  'recoveredMerging',
  'deletedEndedSessions',
  'orphanChunkDirs',
  'orphanFiles',
  'staleTempFiles',
  'expiredAuthSessions',
];

function snapshotCounters(stats: CleanupStats): Record<CleanupCounterKey, number> {
  return {
    expiredSessions: stats.expiredSessions,
    recoveredMerging: stats.recoveredMerging,
    deletedEndedSessions: stats.deletedEndedSessions,
    orphanChunkDirs: stats.orphanChunkDirs,
    orphanFiles: stats.orphanFiles,
    staleTempFiles: stats.staleTempFiles,
    expiredAuthSessions: stats.expiredAuthSessions,
  };
}

function diffCounters(
  before: Record<CleanupCounterKey, number>,
  after: Record<CleanupCounterKey, number>,
): Partial<Record<CleanupCounterKey, number>> {
  const diff: Partial<Record<CleanupCounterKey, number>> = {};
  for (const key of CLEANUP_COUNTER_KEYS) {
    const delta = after[key] - before[key];
    if (delta !== 0) diff[key] = delta;
  }
  return diff;
}

const CLEANUP_JOB_NAME = 'arkiv-upload-cleanup';
const SESSION_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORPHAN_SCAN_LIMIT = 1000;
const STALE_TEMP_DELETE_LIMIT = 1000;

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private running = false;
  private cronJob: CronJob | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly uploadsService: UploadsService,
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {
    this.logger.setContext(CleanupService.name);
  }

  onApplicationBootstrap(): void {
    if (this.cronJob) {
      return;
    }
    const job = CronJob.from({
      cronTime: this.config.cleanupCron,
      onTick: () => {
        void this.runCleanup('cron');
      },
      start: false,
      timeZone: 'UTC',
      waitForCompletion: true,
      name: CLEANUP_JOB_NAME,
    });
    this.schedulerRegistry.addCronJob(CLEANUP_JOB_NAME, job);
    job.start();
    this.cronJob = job;
    this.logger.info({ cron: this.config.cleanupCron }, '上传清理定时任务已启动');
  }

  async onModuleDestroy(): Promise<void> {
    const job = this.cronJob;
    this.cronJob = undefined;
    if (job) {
      try {
        await job.stop();
      } catch (error) {
        this.logger.warn(
          { outcome: 'failure', err: sanitizeLogErrorReason(error) },
          '停止清理定时任务失败',
        );
      }
      try {
        this.schedulerRegistry.deleteCronJob(CLEANUP_JOB_NAME);
      } catch {
        // 已不存在时忽略
      }
    }
  }

  private async runStep(
    stats: CleanupStats,
    stepName: string,
    step: () => Promise<void>,
  ): Promise<void> {
    const startedAt = Date.now();
    const before = snapshotCounters(stats);
    try {
      await step();
      const stepResult: CleanupStepResult = {
        step: stepName,
        outcome: 'success',
        durationMs: Date.now() - startedAt,
        stats: diffCounters(before, snapshotCounters(stats)),
      };
      stats.steps.push(stepResult);
      this.logger.info({ ...stepResult }, '清理步骤完成');
    } catch (error) {
      stats.failedSteps += 1;
      const stepResult: CleanupStepResult = {
        step: stepName,
        outcome: 'failure',
        durationMs: Date.now() - startedAt,
        stats: diffCounters(before, snapshotCounters(stats)),
        err: sanitizeLogErrorReason(error),
      };
      stats.steps.push(stepResult);
      this.logger.error({ ...stepResult }, '清理步骤失败');
    }
  }

  private async expireUploadSessions(stats: CleanupStats): Promise<void> {
    const now = new Date();
    const candidates = await this.prisma.uploadSession.findMany({
      where: { status: UploadSessionStatus.ACTIVE, expiresAt: { lte: now } },
      select: { id: true, storageType: true },
    });
    for (const item of candidates) {
      const updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: item.id,
          status: UploadSessionStatus.ACTIVE,
          expiresAt: { lte: now },
        },
        data: { status: UploadSessionStatus.EXPIRED },
      });
      if (updated.count === 0) {
        continue;
      }
      await this.prisma.uploadChunk
        .deleteMany({ where: { sessionId: item.id } })
        .catch(() => ({ count: 0 }));
      await this.storage.deleteSessionChunks(item.id).catch((error: unknown) => {
        this.logger.warn(
          {
            step: 'expireUploadSessions',
            storageType: item.storageType,
            sessionId: item.id,
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
          },
          '清理过期会话分片目录失败',
        );
      });
      await this.storage.deleteTempMergeFiles(item.id).catch(() => 0);
      stats.expiredSessions += 1;
    }
  }

  private async cleanupEndedSessions(stats: CleanupStats): Promise<void> {
    const cutoff = new Date(Date.now() - this.config.uploadSessionTtlDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.uploadSession.deleteMany({
      where: {
        status: {
          in: [
            UploadSessionStatus.COMPLETED,
            UploadSessionStatus.CANCELED,
            UploadSessionStatus.EXPIRED,
            UploadSessionStatus.FAILED,
          ],
        },
        updatedAt: { lte: cutoff },
      },
    });
    stats.deletedEndedSessions = result.count;
  }

  private async cleanupOrphanChunkDirs(stats: CleanupStats): Promise<void> {
    const dirNames = await this.storage.listChunkSessionDirs();
    if (dirNames.length === 0) {
      return;
    }
    const targetNames = dirNames.slice(0, ORPHAN_SCAN_LIMIT);
    const rows = await this.prisma.uploadSession.findMany({
      where: { id: { in: targetNames } },
      select: { id: true, status: true },
    });
    const statusById = new Map(rows.map((row) => [row.id, row.status]));

    for (const name of targetNames) {
      if (!SESSION_UUID_PATTERN.test(name)) {
        continue;
      }
      const status = statusById.get(name);
      if (status === UploadSessionStatus.ACTIVE || status === UploadSessionStatus.MERGING) {
        continue;
      }
      try {
        await this.storage.deleteChunkSessionDir(name);
        stats.orphanChunkDirs += 1;
      } catch (error) {
        this.logger.warn(
          {
            step: 'cleanupOrphanChunkDirs',
            dir: name,
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
          },
          '清理孤儿分片目录失败',
        );
      }
    }
  }

  private async cleanupOrphanFiles(stats: CleanupStats): Promise<void> {
    const files = await this.storage.listStoredFiles(5000);
    if (files.length === 0) {
      return;
    }
    const keys = files.map((file) => file.storageKey);
    const rows = await this.prisma.file.findMany({
      where: { storageKey: { in: keys } },
      select: { storageKey: true },
    });
    const existing = new Set(rows.map((row) => row.storageKey));
    const cutoffMs = Date.now() - this.config.mergeStaleMinutes * 60 * 1000;
    for (const file of files) {
      if (existing.has(file.storageKey)) {
        continue;
      }
      if (file.mtimeMs > cutoffMs) {
        continue;
      }
      try {
        await this.storage.deleteFile(file.storageKey);
        stats.orphanFiles += 1;
      } catch (error) {
        this.logger.warn(
          {
            step: 'cleanupOrphanFiles',
            key: file.storageKey,
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
          },
          '清理孤儿最终文件失败',
        );
      }
    }
  }

  private async cleanupStaleTempFiles(stats: CleanupStats): Promise<void> {
    const cutoff = new Date(Date.now() - this.config.mergeStaleMinutes * 60 * 1000);
    const activeSessionIds = this.uploadsService.getActiveMergeSessionIds();
    stats.staleTempFiles = await this.storage.cleanupStaleTempFiles(
      cutoff,
      activeSessionIds,
      STALE_TEMP_DELETE_LIMIT,
    );
  }

  private async cleanupExpiredAuthSessions(stats: CleanupStats): Promise<void> {
    const result = await this.prisma.authSession.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    stats.expiredAuthSessions = result.count;
  }

  /**
   * 执行一次清理任务（单飞：正在执行时直接跳过并返回 null）。
   * 各步骤独立捕获异常，单项失败不影响其他步骤。
   */
  async runCleanup(trigger = 'manual'): Promise<CleanupStats | null> {
    if (this.running) {
      this.logger.warn(
        { trigger, outcome: 'skipped', durationMs: 0 },
        '清理任务正在执行，跳过本次触发',
      );
      return null;
    }
    this.running = true;
    const startedAt = Date.now();
    const stats: CleanupStats = {
      startedAt: new Date().toISOString(),
      expiredSessions: 0,
      recoveredMerging: 0,
      deletedEndedSessions: 0,
      orphanChunkDirs: 0,
      orphanFiles: 0,
      staleTempFiles: 0,
      expiredAuthSessions: 0,
      failedSteps: 0,
      steps: [],
    };
    try {
      await this.runStep(stats, 'expireUploadSessions', () => this.expireUploadSessions(stats));
      await this.runStep(stats, 'recoverStaleMerging', async () => {
        stats.recoveredMerging = await this.uploadsService.recoverStaleMergingSessions();
      });
      await this.runStep(stats, 'cleanupEndedSessions', () => this.cleanupEndedSessions(stats));
      await this.runStep(stats, 'cleanupOrphanChunkDirs', () => this.cleanupOrphanChunkDirs(stats));
      await this.runStep(stats, 'cleanupOrphanFiles', () => this.cleanupOrphanFiles(stats));
      await this.runStep(stats, 'cleanupStaleTempFiles', () => this.cleanupStaleTempFiles(stats));
      await this.runStep(stats, 'cleanupExpiredAuthSessions', () =>
        this.cleanupExpiredAuthSessions(stats),
      );
    } finally {
      this.running = false;
      stats.finishedAt = new Date().toISOString();
      this.logger.info(
        {
          trigger,
          outcome: stats.failedSteps > 0 ? 'partial' : 'success',
          durationMs: Date.now() - startedAt,
          stats,
        },
        '上传清理任务结束',
      );
    }
    return stats;
  }
}
