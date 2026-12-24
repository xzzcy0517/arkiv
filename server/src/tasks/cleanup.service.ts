import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Prisma, StorageType, UploadSessionStatus } from '@prisma/client';
import { CronJob } from 'cron';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { AppConfigService } from '../config/app-config.service';
import { StorageDeletionTasksService } from '../files/storage-deletion-tasks.service';
import { PrismaService } from '../prisma/prisma.service';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  OSS_MAX_UPLOADS_PER_PAGE,
  type OssClient,
  type OssListMultipartUploadsResult,
} from '../storage/oss/oss-client.types';
import { resolveOssObjectKeyPrefix } from '../storage/oss/oss-object-key';
import { isValidOssObjectKey, isValidOssUploadId } from '../storage/oss/oss-protocol';
import { StorageService } from '../storage/storage.types';
import { UploadsService } from '../uploads/uploads.service';

export type CleanupCounterKey =
  | 'expiredSessions'
  | 'deferredExpiredSessions'
  | 'expiredOssSessions'
  | 'abortedOssSessions'
  | 'failedOssAborts'
  | 'skippedOssAborts'
  | 'scannedOrphanOssUploads'
  | 'orphanOssUploads'
  | 'failedOrphanOssAborts'
  | 'skippedOrphanOssUploads'
  | 'deferredOrphanOssUploads'
  | 'recoveredMerging'
  | 'scannedDeletionTasks'
  | 'completedDeletionTasks'
  | 'failedDeletionTasks'
  | 'skippedDeletionTasks'
  | 'deferredDeletionTasks'
  | 'deletedEndedSessions'
  | 'orphanChunkDirs'
  | 'orphanFiles'
  | 'staleTempFiles'
  | 'expiredAuthSessions';

/** 清理步骤分组：OSS 步骤依赖 OSS 客户端/配置，本地步骤只处理本地磁盘与数据库数据。 */
export type CleanupStepCategory = 'OSS' | 'LOCAL';

export interface CleanupStepResult {
  step: string;
  category: CleanupStepCategory;
  outcome: 'success' | 'failure' | 'skipped';
  durationMs: number;
  /** 该步骤实际变更的统计计数（只包含非零变更项）。 */
  stats: Partial<Record<CleanupCounterKey, number>>;
  /** 失败原因（已脱敏并截断）；成功时不出现。 */
  err?: string;
  /** OSS 客户端异常的安全分类字段；仅步骤因 OSS 请求失败时出现。 */
  ossCode?: string;
  requestId?: string;
  retryable?: boolean;
  /** 跳过原因（如 OSS 配置未就绪）；仅 skipped 时出现。 */
  reason?: string;
}

export interface CleanupStats {
  startedAt: string;
  finishedAt?: string;
  expiredSessions: number;
  /** 符合过期条件但受单次批量限制而留待下次清理的本地 ACTIVE 会话数。 */
  deferredExpiredSessions: number;
  /** 本次标记为 EXPIRED 的 OSS 会话数（为 expiredSessions 的子集）。 */
  expiredOssSessions: number;
  /** 本次成功中止 OSS 分片上传任务的会话数（含 NoSuchUpload 视为成功）。 */
  abortedOssSessions: number;
  /** 本次 OSS 会话中止/清理失败次数（含缺少 uploadId/对象键而无法中止的情况）。 */
  failedOssAborts: number;
  /** 本次无需调用 OSS 的已清空/0 字节会话数。 */
  skippedOssAborts: number;
  /** 本次通过 ListMultipartUploads 扫描的未完成分片上传任务数（仅配置前缀）。 */
  scannedOrphanOssUploads: number;
  /** 本次成功中止的孤儿 OSS 分片上传任务数（NoSuchUpload 视为成功）。 */
  orphanOssUploads: number;
  /** 本次中止孤儿 OSS 分片上传任务失败次数（单个失败不影响其他任务）。 */
  failedOrphanOssAborts: number;
  /** 扫描中因活动会话、未超阈值、前缀外或时间非法而跳过的任务数。 */
  skippedOrphanOssUploads: number;
  /** 符合清理条件但受单次中止数量限制而留待下次清理的任务数。 */
  deferredOrphanOssUploads: number;
  recoveredMerging: number;
  /** 本次扫描到的到期待删除 OSS 文件任务数（含成功/失败/跳过）。 */
  scannedDeletionTasks: number;
  /** 本次成功删除对象（含对象已不存在）并移除任务行的待删除任务数。 */
  completedDeletionTasks: number;
  /** 本次 DeleteObject 失败（或处理异常）后保留并退避的待删除任务数。 */
  failedDeletionTasks: number;
  /** 扫描后任务已被移除或非 OSS 而跳过的待删除任务数。 */
  skippedDeletionTasks: number;
  /** 符合清理条件但受单次批量限制而留待下次清理的待删除任务数。 */
  deferredDeletionTasks: number;
  deletedEndedSessions: number;
  orphanChunkDirs: number;
  orphanFiles: number;
  staleTempFiles: number;
  expiredAuthSessions: number;
  failedSteps: number;
  /** 因 OSS 配置未就绪而安全跳过的步骤数。 */
  skippedSteps: number;
  /** 服务优雅退出时为避免新步骤启动而提前停止本轮清理。 */
  stoppedEarly: boolean;
  /** 各清理步骤的结果、耗时与计数，便于运维排查与验收。 */
  steps: CleanupStepResult[];
}

const CLEANUP_COUNTER_KEYS: readonly CleanupCounterKey[] = [
  'expiredSessions',
  'deferredExpiredSessions',
  'expiredOssSessions',
  'abortedOssSessions',
  'failedOssAborts',
  'skippedOssAborts',
  'scannedOrphanOssUploads',
  'orphanOssUploads',
  'failedOrphanOssAborts',
  'skippedOrphanOssUploads',
  'deferredOrphanOssUploads',
  'recoveredMerging',
  'scannedDeletionTasks',
  'completedDeletionTasks',
  'failedDeletionTasks',
  'skippedDeletionTasks',
  'deferredDeletionTasks',
  'deletedEndedSessions',
  'orphanChunkDirs',
  'orphanFiles',
  'staleTempFiles',
  'expiredAuthSessions',
];

function snapshotCounters(stats: CleanupStats): Record<CleanupCounterKey, number> {
  return {
    expiredSessions: stats.expiredSessions,
    deferredExpiredSessions: stats.deferredExpiredSessions,
    expiredOssSessions: stats.expiredOssSessions,
    abortedOssSessions: stats.abortedOssSessions,
    failedOssAborts: stats.failedOssAborts,
    skippedOssAborts: stats.skippedOssAborts,
    scannedOrphanOssUploads: stats.scannedOrphanOssUploads,
    orphanOssUploads: stats.orphanOssUploads,
    failedOrphanOssAborts: stats.failedOrphanOssAborts,
    skippedOrphanOssUploads: stats.skippedOrphanOssUploads,
    deferredOrphanOssUploads: stats.deferredOrphanOssUploads,
    recoveredMerging: stats.recoveredMerging,
    scannedDeletionTasks: stats.scannedDeletionTasks,
    completedDeletionTasks: stats.completedDeletionTasks,
    failedDeletionTasks: stats.failedDeletionTasks,
    skippedDeletionTasks: stats.skippedDeletionTasks,
    deferredDeletionTasks: stats.deferredDeletionTasks,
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

/**
 * 清理步骤定义：显式声明顺序、分组与 OSS 依赖，
 * 便于单飞/失败隔离/优雅退出在统一执行器中处理并输出每步统计与脱敏日志。
 */
interface CleanupStepDefinition {
  name: string;
  category: CleanupStepCategory;
  /** 仅 OSS 步骤：OSS 配置未就绪时安全跳过，不影响本地清理。 */
  requiresOss: boolean;
  run: (context: { ossConfigured: boolean }) => Promise<void>;
}

const CLEANUP_JOB_NAME = 'arkiv-upload-cleanup';
const SESSION_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORPHAN_SCAN_LIMIT = 1000;
const STALE_TEMP_DELETE_LIMIT = 1000;
/** 单次清理最多处理的过期本地 ACTIVE 会话数，超出部分留待下次清理。 */
export const LOCAL_EXPIRE_BATCH_LIMIT = 100;
/** 单次清理最多处理的 OSS 会话数量（含过期活跃会话与待重试中止的已结束会话）。 */
const OSS_CLEANUP_BATCH_LIMIT = 50;
/** OSS ListMultipartUploads 单页数量（OSS 接口单页上限 1000）。 */
const OSS_ORPHAN_SCAN_PAGE_SIZE = OSS_MAX_UPLOADS_PER_PAGE;
/** 孤儿分片任务扫描单次最多翻页数，限制 OSS API 调用量。 */
const OSS_ORPHAN_SCAN_MAX_PAGES = 5;
/** 单次清理最多中止的孤儿 OSS 分片上传任务数，超出部分留待下次清理。 */
const OSS_ORPHAN_ABORT_LIMIT = 50;
/** 清理 OSS 会话/中止分片任务时的有限并发，避免慢请求过多时长时间阻塞清理任务。 */
const OSS_ABORT_CONCURRENCY = 3;
/** 单次清理最多处理的待删除 OSS 文件任务数，超出部分留待下次清理。 */
export const STORAGE_DELETION_CLEANUP_BATCH_LIMIT = 50;
/** 待删除 OSS 文件任务清理的有限并发，避免慢请求长时间阻塞清理任务。 */
export const STORAGE_DELETION_CLEANUP_CONCURRENCY = 3;
const ENDED_OSS_ABORT_STATUSES = [
  UploadSessionStatus.CANCELED,
  UploadSessionStatus.EXPIRED,
  UploadSessionStatus.FAILED,
];
/** 孤儿分片任务清理需要跳过的活动会话状态（ACTIVE 与 MERGING 对应的上传任务仍在进行）。 */
const ACTIVE_OSS_ABORT_STATUSES = [
  UploadSessionStatus.ACTIVE,
  UploadSessionStatus.MERGING,
] as const;

/** 解析 OSS ListMultipartUploads 返回的 Initiated 时间；缺失或非法返回 null（保守不清理）。 */
function parseOssUploadInitiatedMs(initiated: string | undefined): number | null {
  if (typeof initiated !== 'string' || initiated.trim().length === 0) {
    return null;
  }
  const parsed = Date.parse(initiated);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 判断是否为 OSS 配置未就绪错误（本地/测试未配置 OSS 时清理步骤应安全跳过）。 */
function isStorageNotConfiguredError(error: unknown): boolean {
  return error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED;
}

/** 以有限并发依次处理列表项；调用方需在 worker 内自行隔离单项失败。 */
async function forEachWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    for (;;) {
      const index = nextIndex;
      if (index >= items.length) {
        return;
      }
      nextIndex += 1;
      await worker(items[index]);
    }
  });
  await Promise.all(workers);
}

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private running = false;
  /** 服务开始优雅退出后置为 true：不再接受新触发，也不再启动后续清理步骤。 */
  private stopping = false;
  /** 当前正在执行的清理任务，供优雅退出等待当前步骤结束。 */
  private activeRun: Promise<CleanupStats> | undefined;
  private cronJob: CronJob | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly uploadsService: UploadsService,
    private readonly deletionTasks: StorageDeletionTasksService,
    private readonly config: AppConfigService,
    @InjectOssClient() private readonly ossClient: OssClient,
    private readonly logger: PinoLogger,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {
    this.logger.setContext(CleanupService.name);
  }

  onApplicationBootstrap(): void {
    if (this.cronJob || this.stopping) {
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
    // 先标记停止，防止定时器/并发触发启动新清理或启动后续步骤；
    // 随后停止定时任务并等待当前步骤结束，避免数据库连接在清理中途被关闭。
    this.stopping = true;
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
    const active = this.activeRun;
    if (active) {
      this.logger.info(
        { outcome: 'shutting_down', reason: 'shutdown_requested' },
        '服务正在退出，等待当前清理步骤结束（不再启动后续步骤）',
      );
      try {
        await active;
      } catch (error) {
        this.logger.warn(
          { outcome: 'failure', err: sanitizeLogErrorReason(error) },
          '等待正在执行的清理任务结束失败',
        );
      }
    }
  }

  /** 判断 OSS 配置是否完整合法；未配置时安全跳过 OSS 步骤而不影响本地清理。 */
  private isOssConfigured(): boolean {
    return this.config.ossConfigValidation.complete;
  }

  private stepLogFields(step: { name: string; category: CleanupStepCategory }): {
    step: string;
    category: CleanupStepCategory;
    storageType?: StorageType;
  } {
    return {
      step: step.name,
      category: step.category,
      ...(step.category === 'OSS' ? { storageType: StorageType.OSS } : {}),
    };
  }

  private async runStep(
    stats: CleanupStats,
    step: CleanupStepDefinition,
    context: { ossConfigured: boolean },
  ): Promise<void> {
    const startedAt = Date.now();
    const before = snapshotCounters(stats);
    const baseFields = this.stepLogFields(step);
    try {
      await step.run(context);
      const stepResult: CleanupStepResult = {
        ...baseFields,
        outcome: 'success',
        durationMs: Date.now() - startedAt,
        stats: diffCounters(before, snapshotCounters(stats)),
      };
      stats.steps.push(stepResult);
      this.logger.info({ ...stepResult }, '清理步骤完成');
    } catch (error) {
      stats.failedSteps += 1;
      const ossInfo = getOssClientErrorInfo(error);
      const stepResult: CleanupStepResult = {
        ...baseFields,
        ...(ossInfo?.ossCode ? { ossCode: ossInfo.ossCode } : {}),
        ...(ossInfo?.requestId ? { requestId: ossInfo.requestId } : {}),
        ...(ossInfo !== undefined ? { retryable: ossInfo.retryable } : {}),
        outcome: 'failure',
        durationMs: Date.now() - startedAt,
        stats: diffCounters(before, snapshotCounters(stats)),
        err: sanitizeLogErrorReason(error),
      };
      stats.steps.push(stepResult);
      this.logger.error({ ...stepResult }, '清理步骤失败');
    }
  }

  /** 记录因 OSS 配置未就绪而安全跳过的步骤（不计入失败，不触发任何 OSS 调用）。 */
  private recordSkippedStep(stats: CleanupStats, step: CleanupStepDefinition): void {
    stats.skippedSteps += 1;
    const stepResult: CleanupStepResult = {
      ...this.stepLogFields(step),
      outcome: 'skipped',
      durationMs: 0,
      stats: {},
      reason: 'oss_not_configured',
    };
    stats.steps.push(stepResult);
    this.logger.info({ ...stepResult }, '清理步骤跳过');
  }

  /** 清理过期本地 ACTIVE 会话（OSS 会话由 cleanupOssUploadSessions 单独处理，需额外中止分片任务）。 */
  private async expireUploadSessions(stats: CleanupStats): Promise<void> {
    const now = new Date();
    const dueFilter: Prisma.UploadSessionWhereInput = {
      status: UploadSessionStatus.ACTIVE,
      expiresAt: { lte: now },
      storageType: StorageType.LOCAL,
    };
    const batch = await this.prisma.uploadSession.findMany({
      where: dueFilter,
      select: { id: true, storageType: true },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      take: LOCAL_EXPIRE_BATCH_LIMIT + 1,
    });
    const hasMore = batch.length > LOCAL_EXPIRE_BATCH_LIMIT;
    const candidates = hasMore ? batch.slice(0, LOCAL_EXPIRE_BATCH_LIMIT) : batch;
    if (hasMore) {
      // 批量已满：统计当前剩余到期会话数，供运维观察积压（并发变化时允许近似）。
      const totalDue = await this.prisma.uploadSession.count({ where: dueFilter });
      stats.deferredExpiredSessions += Math.max(0, totalDue - candidates.length);
    }
    for (const item of candidates) {
      const startedAt = Date.now();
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
            operation: 'expireUploadSession',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '清理过期会话分片目录失败',
        );
      });
      await this.storage.deleteTempMergeFiles(item.id).catch(() => 0);
      stats.expiredSessions += 1;
    }
  }

  /**
   * OSS 上传会话清理（TODO 3.13）：
   * 1. 过期 ACTIVE OSS 会话：条件更新为 EXPIRED、删除分片记录，并调用（复用 3.12）
   *    AbortMultipartUpload；失败时保留 uploadId/对象键，由后续清理继续重试；
   * 2. 已结束（CANCELED/EXPIRED/FAILED）且仍有 uploadId 的 OSS 会话：重试中止
   *    （包括取消接口后台 Abort 失败、NoSuchUpload 重建等遗留的会话）。
   *
   * 单次最多处理 OSS_CLEANUP_BATCH_LIMIT 个会话、有限并发；单个会话失败仅计数与记录
   * 脱敏日志，不影响其他会话及后续清理步骤。成功中止或无需中止后清空 uploadId/对象键，
   * cleanupEndedSessions 才会在保留期后删除记录。
   */
  private async cleanupOssUploadSessions(stats: CleanupStats): Promise<void> {
    const now = new Date();
    const expiredActive = await this.prisma.uploadSession.findMany({
      where: {
        storageType: StorageType.OSS,
        status: UploadSessionStatus.ACTIVE,
        expiresAt: { lte: now },
      },
      select: { id: true, ossObjectKey: true },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      take: OSS_CLEANUP_BATCH_LIMIT,
    });

    const newlyExpiredIds: string[] = [];
    await forEachWithConcurrency(expiredActive, OSS_ABORT_CONCURRENCY, async (item) => {
      const startedAt = Date.now();
      try {
        const updated = await this.prisma.uploadSession.updateMany({
          where: {
            id: item.id,
            storageType: StorageType.OSS,
            status: UploadSessionStatus.ACTIVE,
            expiresAt: { lte: now },
          },
          data: { status: UploadSessionStatus.EXPIRED },
        });
        if (updated.count === 0) {
          return;
        }
        newlyExpiredIds.push(item.id);
        stats.expiredSessions += 1;
        stats.expiredOssSessions += 1;
        await this.deleteOssSessionChunkRecords(item.id, item.ossObjectKey ?? undefined);
        await this.abortOssSession(item.id, stats, item.ossObjectKey ?? undefined);
      } catch (error) {
        stats.failedOssAborts += 1;
        this.logger.warn(
          {
            step: 'cleanupOssUploadSessions',
            storageType: StorageType.OSS,
            sessionId: item.id,
            ...(item.ossObjectKey ? { objectKey: item.ossObjectKey } : {}),
            operation: 'cleanupOssUploadSessions',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '清理过期 OSS 上传会话失败',
        );
      }
    });

    const remainingBudget = OSS_CLEANUP_BATCH_LIMIT - newlyExpiredIds.length;
    if (remainingBudget <= 0) {
      return;
    }
    const pendingAbort = await this.prisma.uploadSession.findMany({
      where: {
        storageType: StorageType.OSS,
        status: { in: ENDED_OSS_ABORT_STATUSES },
        ossUploadId: { not: null },
        ...(newlyExpiredIds.length > 0 ? { id: { notIn: newlyExpiredIds } } : {}),
      },
      select: { id: true, ossObjectKey: true },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: remainingBudget,
    });
    await forEachWithConcurrency(pendingAbort, OSS_ABORT_CONCURRENCY, async (item) => {
      const startedAt = Date.now();
      try {
        await this.deleteOssSessionChunkRecords(item.id, item.ossObjectKey ?? undefined);
        await this.abortOssSession(item.id, stats, item.ossObjectKey ?? undefined);
      } catch (error) {
        stats.failedOssAborts += 1;
        this.logger.warn(
          {
            step: 'cleanupOssUploadSessions',
            storageType: StorageType.OSS,
            sessionId: item.id,
            ...(item.ossObjectKey ? { objectKey: item.ossObjectKey } : {}),
            operation: 'cleanupOssUploadSessions',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '重试清理已结束 OSS 上传会话失败',
        );
      }
    });
  }

  /**
   * 待删除 OSS 文件任务重试清理（TODO 8.2）：
   * 1. 按 next_retry_at <= now 或空扫描 OSS 待删除任务（仅 storage_type=OSS），按到期时间与 ID 升序；
   * 2. 单次最多处理 STORAGE_DELETION_CLEANUP_BATCH_LIMIT 条、有限并发，超出部分留待下次清理；
   * 3. 复用 8.1 的 retryDeletionTask：DeleteObject 成功/对象不存在即移除任务行，
   *    失败递增 attempts、写入脱敏截断 last_error 并按指数退避更新 next_retry_at；
   * 4. 单个任务失败/异常仅计数并记录脱敏日志，不影响其他任务与后续清理步骤；
   * 5. 不处理 LOCAL 类型任务，也不调用 ListObjects/ListBuckets 等对象扫描接口。
   */
  private async cleanupStorageDeletionTasks(stats: CleanupStats): Promise<void> {
    const stepStartedAt = Date.now();
    const now = new Date();
    const dueFilter: Prisma.StorageDeletionTaskWhereInput = {
      storageType: StorageType.OSS,
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    };
    const batch = await this.prisma.storageDeletionTask.findMany({
      where: dueFilter,
      select: { id: true },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: STORAGE_DELETION_CLEANUP_BATCH_LIMIT + 1,
    });
    const hasMore = batch.length > STORAGE_DELETION_CLEANUP_BATCH_LIMIT;
    const candidates = hasMore ? batch.slice(0, STORAGE_DELETION_CLEANUP_BATCH_LIMIT) : batch;
    const scanned = candidates.length;
    stats.scannedDeletionTasks += scanned;
    let deferred = 0;
    if (hasMore) {
      // 批量已满：统计当前剩余到期任务数，供运维观察积压（并发变化时允许近似）。
      const totalDue = await this.prisma.storageDeletionTask.count({ where: dueFilter });
      deferred = Math.max(0, totalDue - scanned);
      stats.deferredDeletionTasks += deferred;
    }
    if (scanned === 0) {
      return;
    }

    let completed = 0;
    let failed = 0;
    let skipped = 0;
    await forEachWithConcurrency(
      candidates,
      STORAGE_DELETION_CLEANUP_CONCURRENCY,
      async (candidate) => {
        const taskStartedAt = Date.now();
        try {
          const result = await this.deletionTasks.retryDeletionTask(candidate.id, {
            now,
            trigger: 'cleanup_retry',
          });
          if (result === 'deleted') {
            completed += 1;
            stats.completedDeletionTasks += 1;
          } else if (result === 'skipped') {
            skipped += 1;
            stats.skippedDeletionTasks += 1;
          } else {
            failed += 1;
            stats.failedDeletionTasks += 1;
          }
        } catch (error) {
          failed += 1;
          stats.failedDeletionTasks += 1;
          this.logger.warn(
            {
              step: 'cleanupStorageDeletionTasks',
              storageType: StorageType.OSS,
              taskId: candidate.id.toString(),
              operation: 'deleteOssObject',
              trigger: 'cleanup_retry',
              outcome: 'failure',
              code: ErrorCode.OSS_DELETE_FAILED,
              err: sanitizeLogErrorReason(error),
              durationMs: Date.now() - taskStartedAt,
            },
            '待删除 OSS 文件任务清理异常',
          );
        }
      },
    );

    this.logger.info(
      {
        step: 'cleanupStorageDeletionTasks',
        storageType: StorageType.OSS,
        scanned,
        completed,
        failed,
        skipped,
        deferred,
        batchLimit: STORAGE_DELETION_CLEANUP_BATCH_LIMIT,
        concurrency: STORAGE_DELETION_CLEANUP_CONCURRENCY,
        hasMore,
        outcome: failed > 0 ? 'partial' : 'success',
        durationMs: Date.now() - stepStartedAt,
      },
      '待删除 OSS 文件任务清理步骤完成',
    );
  }

  private async deleteOssSessionChunkRecords(sessionId: string, objectKey?: string): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.prisma.uploadChunk.deleteMany({ where: { sessionId } });
    } catch (error) {
      this.logger.warn(
        {
          step: 'cleanupOssUploadSessions',
          storageType: StorageType.OSS,
          sessionId,
          ...(objectKey ? { objectKey } : {}),
          operation: 'deleteOssChunkRecords',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '清理 OSS 上传会话分片记录失败',
      );
    }
  }

  /** 调用 3.12 中止重试方法并归类统计；异常在单个会话内隔离并记录脱敏日志。 */
  private async abortOssSession(
    sessionId: string,
    stats: CleanupStats,
    objectKey?: string,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      const result = await this.uploadsService.retryAbortEndedOssSession(sessionId);
      if (result === 'aborted') {
        stats.abortedOssSessions += 1;
      } else if (result === 'skipped') {
        stats.skippedOssAborts += 1;
      } else {
        stats.failedOssAborts += 1;
      }
    } catch (error) {
      stats.failedOssAborts += 1;
      this.logger.warn(
        {
          step: 'cleanupOssUploadSessions',
          storageType: StorageType.OSS,
          sessionId,
          ...(objectKey ? { objectKey } : {}),
          operation: 'abortEndedOssUpload',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '重试中止 OSS 上传会话异常',
      );
    }
  }

  /**
   * 孤儿 OSS 分片上传任务清理（TODO 3.14）：
   * 1. 按 OSS_UPLOAD_PREFIX 分页扫描 ListMultipartUploads（单页最多 1000、单次最多 5 页），
   *    绝不调用 ListObjects/ListBuckets，并防御性跳过前缀外对象；
   * 2. 与数据库 ACTIVE/MERGING OSS 会话的 uploadId 做全局比对（按当前页 uploadId 查询整表），
   *    跳过仍在进行的活动会话对应任务；
   * 3. 仅对早于 UPLOAD_SESSION_TTL_DAYS 阈值的孤儿任务执行 AbortMultipartUpload，
   *    单次最多中止 OSS_ORPHAN_ABORT_LIMIT 个，NoSuchUpload 视为成功；
   * 4. 单个中止失败隔离计数并记录截断脱敏日志，不影响其他任务与后续清理步骤；
   * 5. 配置未就绪（STORAGE_NOT_CONFIGURED）时安全跳过，不记为步骤失败。
   */
  private async cleanupOrphanOssUploads(stats: CleanupStats): Promise<void> {
    const stepStartedAt = Date.now();
    let prefix: string;
    try {
      prefix = resolveOssObjectKeyPrefix(this.config.ossUploadPrefix);
    } catch (error) {
      if (isStorageNotConfiguredError(error)) {
        this.logScanSkipped();
        return;
      }
      throw error;
    }

    const ttlMs = this.config.uploadSessionTtlDays * 24 * 60 * 60 * 1000;
    const cutoffMs = Date.now() - ttlMs;
    const candidates: Array<{ objectKey: string; uploadId: string }> = [];
    let keyMarker: string | undefined;
    let uploadIdMarker: string | undefined;
    let pages = 0;
    let scanned = 0;
    let skippedActive = 0;
    let skippedRecent = 0;
    let skippedOutsidePrefix = 0;
    let skippedInvalid = 0;
    let eligible = 0;
    let deferred = 0;
    let scanTruncatedAtLimit = false;

    for (let pageIndex = 0; pageIndex < OSS_ORPHAN_SCAN_MAX_PAGES; pageIndex += 1) {
      let page: OssListMultipartUploadsResult;
      try {
        page = await this.ossClient.listMultipartUploads({
          prefix,
          maxUploads: OSS_ORPHAN_SCAN_PAGE_SIZE,
          ...(keyMarker !== undefined ? { keyMarker } : {}),
          ...(uploadIdMarker !== undefined ? { uploadIdMarker } : {}),
        });
      } catch (error) {
        if (pages === 0 && isStorageNotConfiguredError(error)) {
          this.logScanSkipped();
          return;
        }
        throw error;
      }
      pages += 1;

      const pageUploads = page.uploads;
      scanned += pageUploads.length;
      const inPrefixUploads = pageUploads.filter((upload) => upload.key.startsWith(prefix));
      skippedOutsidePrefix += pageUploads.length - inPrefixUploads.length;

      const pageUploadIds = [
        ...new Set(
          inPrefixUploads
            .map((upload) => upload.uploadId)
            .filter((uploadId): uploadId is string => isValidOssUploadId(uploadId)),
        ),
      ];
      const activeUploadIds = new Set<string>();
      if (pageUploadIds.length > 0) {
        const activeSessions = await this.prisma.uploadSession.findMany({
          where: {
            storageType: StorageType.OSS,
            status: { in: [...ACTIVE_OSS_ABORT_STATUSES] },
            ossUploadId: { in: pageUploadIds },
          },
          select: { ossUploadId: true },
        });
        for (const session of activeSessions) {
          if (session.ossUploadId) {
            activeUploadIds.add(session.ossUploadId);
          }
        }
      }

      for (const upload of pageUploads) {
        if (!upload.key.startsWith(prefix)) {
          // ListMultipartUploads 已按 prefix 过滤；此防御保证任何异常响应也不会触碰前缀外对象。
          continue;
        }
        if (!isValidOssObjectKey(upload.key) || !isValidOssUploadId(upload.uploadId)) {
          skippedInvalid += 1;
          continue;
        }
        if (activeUploadIds.has(upload.uploadId)) {
          skippedActive += 1;
          continue;
        }
        const initiatedMs = parseOssUploadInitiatedMs(upload.initiated);
        if (initiatedMs === null) {
          skippedInvalid += 1;
          continue;
        }
        if (initiatedMs >= cutoffMs) {
          skippedRecent += 1;
          continue;
        }
        eligible += 1;
        if (candidates.length < OSS_ORPHAN_ABORT_LIMIT) {
          candidates.push({ objectKey: upload.key, uploadId: upload.uploadId });
        } else {
          deferred += 1;
        }
      }

      if (!page.isTruncated) {
        scanTruncatedAtLimit = false;
        break;
      }
      const nextKeyMarker = page.nextKeyMarker;
      if (!nextKeyMarker) {
        throw new Error('OSS ListMultipartUploads 响应缺少 NextKeyMarker，无法继续扫描');
      }
      const nextUploadIdMarker = page.nextUploadIdMarker;
      if (nextKeyMarker === keyMarker && (nextUploadIdMarker ?? '') === (uploadIdMarker ?? '')) {
        throw new Error('OSS ListMultipartUploads 分页游标未推进，停止扫描以避免死循环');
      }
      scanTruncatedAtLimit = pageIndex + 1 >= OSS_ORPHAN_SCAN_MAX_PAGES;
      keyMarker = nextKeyMarker;
      uploadIdMarker = nextUploadIdMarker;
    }

    const skipped = skippedActive + skippedRecent + skippedOutsidePrefix + skippedInvalid;
    stats.scannedOrphanOssUploads = scanned;
    stats.skippedOrphanOssUploads = skipped;
    stats.deferredOrphanOssUploads = deferred;

    let aborted = 0;
    let failed = 0;
    let noSuchUpload = 0;
    await forEachWithConcurrency(candidates, OSS_ABORT_CONCURRENCY, async (candidate) => {
      const startedAt = Date.now();
      try {
        await this.ossClient.abortMultipartUpload({
          objectKey: candidate.objectKey,
          uploadId: candidate.uploadId,
        });
        aborted += 1;
        stats.orphanOssUploads += 1;
        this.logger.info(
          {
            step: 'cleanupOrphanOssUploads',
            storageType: StorageType.OSS,
            objectKey: candidate.objectKey,
            uploadId: candidate.uploadId,
            operation: 'abortOrphanOssUpload',
            outcome: 'success',
            durationMs: Date.now() - startedAt,
          },
          '已中止孤儿 OSS 分片上传任务',
        );
      } catch (error) {
        if (isOssNoSuchUploadError(error)) {
          // NoSuchUpload：上传任务已不存在（取消/过期/生命周期回收/人工删除），视为成功。
          aborted += 1;
          noSuchUpload += 1;
          stats.orphanOssUploads += 1;
          this.logger.info(
            {
              step: 'cleanupOrphanOssUploads',
              storageType: StorageType.OSS,
              objectKey: candidate.objectKey,
              uploadId: candidate.uploadId,
              operation: 'abortOrphanOssUpload',
              outcome: 'success',
              ossCode: 'NoSuchUpload',
              durationMs: Date.now() - startedAt,
            },
            '已中止孤儿 OSS 分片上传任务',
          );
          return;
        }
        failed += 1;
        stats.failedOrphanOssAborts += 1;
        const info = getOssClientErrorInfo(error);
        this.logger.warn(
          {
            step: 'cleanupOrphanOssUploads',
            storageType: StorageType.OSS,
            objectKey: candidate.objectKey,
            uploadId: candidate.uploadId,
            operation: 'abortOrphanOssUpload',
            outcome: 'failure',
            ...(info?.ossCode ? { ossCode: info.ossCode } : {}),
            ...(info?.requestId ? { requestId: info.requestId } : {}),
            ...(info !== undefined ? { retryable: info.retryable } : {}),
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '中止孤儿 OSS 分片上传任务失败',
        );
      }
    });

    if (scanned > 0) {
      this.logger.info(
        {
          step: 'cleanupOrphanOssUploads',
          storageType: StorageType.OSS,
          prefix,
          pages,
          scanned,
          skipped,
          skippedActive,
          skippedRecent,
          skippedOutsidePrefix,
          skippedInvalid,
          eligible,
          aborted,
          noSuchUpload,
          failed,
          deferred,
          maxPages: OSS_ORPHAN_SCAN_MAX_PAGES,
          abortLimit: OSS_ORPHAN_ABORT_LIMIT,
          truncated: scanTruncatedAtLimit,
          outcome: 'success',
          durationMs: Date.now() - stepStartedAt,
        },
        '孤儿 OSS 分片上传任务扫描完成',
      );
    }
  }

  private logScanSkipped(): void {
    this.logger.info(
      {
        step: 'cleanupOrphanOssUploads',
        storageType: StorageType.OSS,
        outcome: 'skipped',
        reason: 'storage_not_configured',
        durationMs: 0,
      },
      'OSS 配置未就绪，跳过孤儿 OSS 分片上传任务清理',
    );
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
        // 已结束的 OSS 会话在确认 Abort 成功/无需 Abort 前保留记录：
        // 仅当非 OSS、已完成，或 uploadId 已清空（中止成功/无需中止）后才允许按保留期删除。
        // 0 字节会话本就没有 uploadId；已结束但缺少 uploadId 的异常会话无 uploadId 可中止，
        // 残留的 OSS 分片任务由 3.14 的 ListMultipartUploads 孤儿清理兜底。
        OR: [
          { storageType: { not: StorageType.OSS } },
          { status: UploadSessionStatus.COMPLETED },
          { ossUploadId: null },
        ],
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
      const itemStartedAt = Date.now();
      try {
        await this.storage.deleteChunkSessionDir(name);
        stats.orphanChunkDirs += 1;
      } catch (error) {
        this.logger.warn(
          {
            step: 'cleanupOrphanChunkDirs',
            dir: name,
            operation: 'cleanupOrphanChunkDirs',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - itemStartedAt,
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
      const itemStartedAt = Date.now();
      try {
        await this.storage.deleteFile(file.storageKey);
        stats.orphanFiles += 1;
      } catch (error) {
        this.logger.warn(
          {
            step: 'cleanupOrphanFiles',
            key: file.storageKey,
            operation: 'cleanupOrphanFiles',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - itemStartedAt,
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
   * 清理步骤顺序（OSS 步骤在前、本地清理步骤在后）：
   * 1. 过期 OSS 会话 Abort 重试（含已结束会话待重试 Abort）；
   * 2. 待删除 OSS 文件任务重试 DeleteObject；
   * 3. 孤儿未完成分片上传任务清理（ListMultipartUploads）；
   * 4. 卡住 MERGING 会话恢复（OSS 配置未就绪时仅恢复本地会话）；
   * 5. 本地清理步骤（过期本地会话、已结束会话按保留期删除、孤儿本地分片/最终文件、
   *    临时文件、过期登录会话），保持不变且只处理本地数据。
   *
   * 前 4 步在 OSS 配置未就绪时安全跳过 / 仅处理本地部分，不触发任何 OSS 请求；
   * 已结束 OSS 会话的保留期删除依赖第 1、4 步清空待中止信息或确认无需中止。
   */
  private buildCleanupSteps(stats: CleanupStats): CleanupStepDefinition[] {
    return [
      {
        name: 'cleanupOssUploadSessions',
        category: 'OSS',
        requiresOss: true,
        run: () => this.cleanupOssUploadSessions(stats),
      },
      {
        name: 'cleanupStorageDeletionTasks',
        category: 'OSS',
        requiresOss: true,
        run: () => this.cleanupStorageDeletionTasks(stats),
      },
      {
        name: 'cleanupOrphanOssUploads',
        category: 'OSS',
        requiresOss: true,
        run: () => this.cleanupOrphanOssUploads(stats),
      },
      {
        name: 'recoverStaleMerging',
        category: 'OSS',
        requiresOss: false,
        run: async ({ ossConfigured }) => {
          if (!ossConfigured) {
            this.logger.info(
              {
                step: 'recoverStaleMerging',
                category: 'OSS',
                storageType: StorageType.OSS,
                outcome: 'skipped',
                reason: 'oss_not_configured',
                durationMs: 0,
              },
              'OSS 配置未就绪，跳过卡住的 OSS MERGING 会话恢复',
            );
          }
          stats.recoveredMerging += await this.uploadsService.recoverStaleMergingSessions({
            includeOss: ossConfigured,
          });
        },
      },
      {
        name: 'expireUploadSessions',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.expireUploadSessions(stats),
      },
      {
        name: 'cleanupEndedSessions',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.cleanupEndedSessions(stats),
      },
      {
        name: 'cleanupOrphanChunkDirs',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.cleanupOrphanChunkDirs(stats),
      },
      {
        name: 'cleanupOrphanFiles',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.cleanupOrphanFiles(stats),
      },
      {
        name: 'cleanupStaleTempFiles',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.cleanupStaleTempFiles(stats),
      },
      {
        name: 'cleanupExpiredAuthSessions',
        category: 'LOCAL',
        requiresOss: false,
        run: () => this.cleanupExpiredAuthSessions(stats),
      },
    ];
  }

  private createCleanupStats(): CleanupStats {
    return {
      startedAt: new Date().toISOString(),
      expiredSessions: 0,
      deferredExpiredSessions: 0,
      expiredOssSessions: 0,
      abortedOssSessions: 0,
      failedOssAborts: 0,
      skippedOssAborts: 0,
      scannedOrphanOssUploads: 0,
      orphanOssUploads: 0,
      failedOrphanOssAborts: 0,
      skippedOrphanOssUploads: 0,
      deferredOrphanOssUploads: 0,
      recoveredMerging: 0,
      scannedDeletionTasks: 0,
      completedDeletionTasks: 0,
      failedDeletionTasks: 0,
      skippedDeletionTasks: 0,
      deferredDeletionTasks: 0,
      deletedEndedSessions: 0,
      orphanChunkDirs: 0,
      orphanFiles: 0,
      staleTempFiles: 0,
      expiredAuthSessions: 0,
      failedSteps: 0,
      skippedSteps: 0,
      stoppedEarly: false,
      steps: [],
    };
  }

  /**
   * 执行一次清理任务（单飞：正在执行或服务正在退出时直接跳过并返回 null）。
   * 各步骤独立捕获异常，单项失败不影响其他步骤；优雅退出时在当前步骤结束后停止启动新步骤。
   */
  async runCleanup(trigger = 'manual'): Promise<CleanupStats | null> {
    if (this.stopping) {
      this.logger.warn(
        { trigger, outcome: 'skipped', reason: 'shutting_down', durationMs: 0 },
        '服务正在退出，跳过本次清理触发',
      );
      return null;
    }
    if (this.running) {
      this.logger.warn(
        { trigger, outcome: 'skipped', durationMs: 0 },
        '清理任务正在执行，跳过本次触发',
      );
      return null;
    }
    this.running = true;
    const run = this.executeCleanup(trigger).finally(() => {
      this.running = false;
      this.activeRun = undefined;
    });
    this.activeRun = run;
    return run;
  }

  private async executeCleanup(trigger: string): Promise<CleanupStats> {
    const startedAt = Date.now();
    const stats = this.createCleanupStats();
    const ossConfigured = this.isOssConfigured();
    try {
      for (const step of this.buildCleanupSteps(stats)) {
        if (this.stopping) {
          stats.stoppedEarly = true;
          this.logger.warn(
            {
              trigger,
              outcome: 'stopped',
              reason: 'shutting_down',
              step: step.name,
              completedSteps: stats.steps.length,
            },
            '服务正在退出，停止启动后续清理步骤',
          );
          break;
        }
        if (step.requiresOss && !ossConfigured) {
          this.recordSkippedStep(stats, step);
          continue;
        }
        await this.runStep(stats, step, { ossConfigured });
      }
    } finally {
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
