import { Injectable } from '@nestjs/common';
import { StorageDeletionTask, StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { ErrorCode } from '../common/errors/error-codes';
import {
  createOssDeleteFailureRecord,
  type OssDeleteFailureRecord,
} from '../common/errors/storage-errors';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { PrismaService } from '../prisma/prisma.service';
import { getOssClientErrorInfo, isOssObjectNotFoundError } from '../storage/oss/oss-client.errors';
import { InjectOssClient, type OssClient } from '../storage/oss/oss-client.types';

/** 待删除 OSS 对象首次失败后的重试延迟（毫秒）；之后按指数退避递增。 */
export const STORAGE_DELETION_RETRY_BASE_DELAY_MS = 60_000;
/** 待删除 OSS 对象重试延迟上限（毫秒）。 */
export const STORAGE_DELETION_RETRY_MAX_DELAY_MS = 60 * 60_000;
/** 防止指数退避计算溢出。 */
const MAX_BACKOFF_EXPONENT = 30;
const MAX_FAILURE_RECORD_UPDATE_ROUNDS = 3;

/**
 * 计算待删除任务下次重试时间：以首次失败后的 1 分钟为起点，按 2^(attempts-1) 指数退避，
 * 最大 1 小时。`attempts` 为本次失败后记录的重试次数（≥1）。
 */
export function computeStorageDeletionNextRetryAt(attempts: number, now: Date = new Date()): Date {
  const normalizedAttempts = Number.isInteger(attempts) && attempts > 0 ? attempts : 1;
  const exponent = Math.min(normalizedAttempts - 1, MAX_BACKOFF_EXPONENT);
  const delayMs = Math.min(
    STORAGE_DELETION_RETRY_MAX_DELAY_MS,
    STORAGE_DELETION_RETRY_BASE_DELAY_MS * 2 ** exponent,
  );
  return new Date(now.getTime() + delayMs);
}

/** 单次待删除任务处理结果：成功移除任务 / 失败保留任务并退避 / 无需处理。 */
export type StorageDeletionRetryResult = 'deleted' | 'failed' | 'skipped';

export type StorageDeletionTrigger = 'file_delete' | 'cleanup_retry';

export interface RetryStorageDeletionTaskOptions {
  /** 可控时间（供清理任务与测试使用）；默认当前时间。 */
  now?: Date;
  /** 触发来源，仅用于日志语义区分；默认 cleanup_retry。 */
  trigger?: StorageDeletionTrigger;
  /** 删除文件接口立即清理时附带文件 ID，便于日志排查。 */
  fileId?: string;
}

/**
 * OSS 待删除任务（storage_deletion_tasks）执行服务：
 * - 对指定任务记录调用 OSS DeleteObject（对象不存在视为成功，幂等），成功即删除任务行；
 * - 失败时保留任务并写入脱敏 last_error（≤512 字符）、递增 attempts、按退避计算 next_retry_at；
 * - 删除文件接口事务提交后立即调用（TODO 8.1），清理任务后续重试可复用 retryDeletionTask（TODO 8.2）。
 */
@Injectable()
export class StorageDeletionTasksService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectOssClient() private readonly ossClient: OssClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(StorageDeletionTasksService.name);
  }

  /**
   * 重试/执行单条待删除任务：
   * - 任务不存在或非 OSS 类型返回 skipped；
   * - 对象已不存在（NoSuchKey/OSS_OBJECT_NOT_FOUND）视为成功并删除任务行；
   * - DeleteObject 失败记录脱敏错误并按退避更新 next_retry_at，返回 failed；
   * - 不抛出 OSS 错误，供删除接口与清理任务按各自策略处理；数据库异常会向上抛出。
   */
  async retryDeletionTask(
    taskId: bigint,
    options: RetryStorageDeletionTaskOptions = {},
  ): Promise<StorageDeletionRetryResult> {
    const task = await this.prisma.storageDeletionTask.findUnique({ where: { id: taskId } });
    if (!task || task.storageType !== StorageType.OSS) {
      return 'skipped';
    }
    return this.attemptDeleteTask(task, options);
  }

  private async attemptDeleteTask(
    task: StorageDeletionTask,
    options: RetryStorageDeletionTaskOptions,
  ): Promise<StorageDeletionRetryResult> {
    const startedAt = Date.now();
    const now = options.now ?? new Date();
    const trigger = options.trigger ?? 'cleanup_retry';
    const logBase = {
      storageType: StorageType.OSS,
      objectKey: task.storageKey,
      taskId: task.id.toString(),
      operation: 'deleteOssObject',
      trigger,
      ...(options.fileId !== undefined ? { fileId: options.fileId } : {}),
    };

    let missingObjectCode: string | undefined;
    try {
      await this.ossClient.deleteObject({ objectKey: task.storageKey });
    } catch (error) {
      if (isOssObjectNotFoundError(error)) {
        missingObjectCode = getOssClientErrorInfo(error)?.ossCode ?? 'NoSuchKey';
      } else {
        return this.handleFailure(task, error, logBase, now, startedAt, trigger);
      }
    }
    return this.finalizeSuccess(task, logBase, trigger, startedAt, missingObjectCode);
  }

  /** DeleteObject 失败：脱敏记录错误、递增 attempts 并退避；失败不抛出（除数据库异常）。 */
  private async handleFailure(
    task: StorageDeletionTask,
    error: unknown,
    logBase: Record<string, unknown>,
    now: Date,
    startedAt: number,
    trigger: StorageDeletionTrigger,
  ): Promise<'failed'> {
    const failureRecord = this.createFailureRecord(error);
    let failureUpdate: { attempts: number; nextRetryAt: Date } | null = null;
    let recordError: string | undefined;
    try {
      failureUpdate = await this.recordFailure(task, failureRecord.lastError, now);
    } catch (dbError) {
      recordError = sanitizeLogErrorReason(dbError);
      this.logger.error(
        {
          ...logBase,
          outcome: 'failure',
          code: ErrorCode.OSS_DELETE_FAILED,
          err: failureRecord.lastError,
          recordErr: recordError,
          durationMs: Date.now() - startedAt,
        },
        '记录 OSS 删除失败待办信息失败，待删除任务仍保留等待后续重试',
      );
    }

    this.logger.warn(
      {
        ...logBase,
        outcome: 'failure',
        code: ErrorCode.OSS_DELETE_FAILED,
        err: failureRecord.lastError,
        ...(failureRecord.ossCode !== undefined ? { ossCode: failureRecord.ossCode } : {}),
        ...(failureRecord.requestId !== undefined ? { requestId: failureRecord.requestId } : {}),
        retryable: failureRecord.retryable,
        ...(failureUpdate !== null
          ? {
              attempts: failureUpdate.attempts,
              nextRetryAt: failureUpdate.nextRetryAt.toISOString(),
            }
          : { taskMissing: true }),
        durationMs: Date.now() - startedAt,
      },
      trigger === 'file_delete'
        ? '删除 OSS 文件对象失败，已删除数据库记录，待删除任务将按策略重试'
        : '待删除 OSS 文件任务清理失败，将按退避策略重试',
    );
    return 'failed';
  }

  /**
   * 构造脱敏失败记录：对已封装的 OssClientError 使用其安全 ossCode/requestId/retryable，
   * 避免通用包装错误码（如 OSS_UPLOAD_FAILED）覆盖真实 OSS 错误分类；其余错误交由 0.3 归一化。
   */
  private createFailureRecord(error: unknown): OssDeleteFailureRecord {
    const info = getOssClientErrorInfo(error);
    if (!info) {
      return createOssDeleteFailureRecord(error);
    }
    const rawMessage = error instanceof Error ? error.message : String(error);
    const synthetic = Object.assign(new Error(rawMessage), {
      ...(info.ossCode !== undefined ? { code: info.ossCode } : {}),
      ...(info.requestId !== undefined ? { requestId: info.requestId } : {}),
    });
    const record = createOssDeleteFailureRecord(synthetic);
    return { ...record, retryable: info.retryable };
  }

  /**
   * 更新失败次数与退避时间；并发更新时基于最新 attempts 有限重试，任务已被移除返回 null。
   * 更新语句带 storage_key 条件，确保只处理当前对象键对应的任务。
   */
  private async recordFailure(
    task: StorageDeletionTask,
    lastError: string,
    now: Date,
  ): Promise<{ attempts: number; nextRetryAt: Date } | null> {
    let expectedAttempts = task.attempts;
    for (let round = 0; round < MAX_FAILURE_RECORD_UPDATE_ROUNDS; round += 1) {
      const attempts = expectedAttempts + 1;
      const nextRetryAt = computeStorageDeletionNextRetryAt(attempts, now);
      const updated = await this.prisma.storageDeletionTask.updateMany({
        where: {
          id: task.id,
          storageType: StorageType.OSS,
          storageKey: task.storageKey,
          attempts: expectedAttempts,
        },
        data: { attempts, lastError, nextRetryAt },
      });
      if (updated.count > 0) {
        return { attempts, nextRetryAt };
      }
      const current = await this.prisma.storageDeletionTask.findUnique({
        where: { id: task.id },
        select: { attempts: true, storageType: true, storageKey: true },
      });
      if (
        !current ||
        current.storageType !== StorageType.OSS ||
        current.storageKey !== task.storageKey
      ) {
        return null;
      }
      expectedAttempts = current.attempts;
    }
    throw new Error('更新待删除任务失败次数冲突，稍后重试');
  }

  /** 对象已删除（或原本不存在）：移除待删除任务行并记录成功日志。 */
  private async finalizeSuccess(
    task: StorageDeletionTask,
    logBase: Record<string, unknown>,
    trigger: StorageDeletionTrigger,
    startedAt: number,
    missingObjectCode?: string,
  ): Promise<'deleted' | 'failed'> {
    try {
      await this.prisma.storageDeletionTask.deleteMany({
        where: {
          id: task.id,
          storageType: StorageType.OSS,
          storageKey: task.storageKey,
        },
      });
    } catch (error) {
      this.logger.error(
        {
          ...logBase,
          outcome: 'failure',
          code: ErrorCode.OSS_DELETE_FAILED,
          ...(missingObjectCode !== undefined ? { ossCode: missingObjectCode } : {}),
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        'OSS 对象已删除但移除待删除任务失败，后续清理将重试',
      );
      return 'failed';
    }

    this.logger.info(
      {
        ...logBase,
        outcome: 'success',
        ...(missingObjectCode !== undefined ? { ossCode: missingObjectCode } : {}),
        durationMs: Date.now() - startedAt,
      },
      trigger === 'file_delete' ? '文件删除完成' : '待删除 OSS 文件任务清理完成',
    );
    return 'deleted';
  }
}
