import { Injectable } from '@nestjs/common';
import { File, StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { normalizeOssError } from '../common/errors/oss-error-normalizer';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { PrismaService } from '../prisma/prisma.service';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  type OssClient,
  type OssHeadObjectResult,
} from '../storage/oss/oss-client.types';
import { OssCompleteService } from './oss-complete.service';
import { PERSIST_STORAGE_KEY_CONFLICT_REASON } from './uploads-complete-persistence';

/** 恢复日志中的操作名与结果分类（结构化、脱敏，不包含凭证/签名）。 */
const RECOVERY_OPERATION = 'recoverStaleOssMerging';

export type OssMergingRecoveryOutcome =
  | 'completed_existing_object'
  | 'completed_existing_file'
  | 'reverted_active'
  | 'expired'
  | 'failed'
  | 'kept_merging'
  | 'skipped'
  | 'storage_not_configured';

export interface OssMergingRecoveryResult {
  sessionId: string;
  outcome: OssMergingRecoveryOutcome;
  /** 是否推进/收敛了会话状态（供清理任务统计 recoveredMerging）。 */
  recovered: boolean;
  /** OSS 配置未就绪时停止本轮后续 OSS 恢复，避免逐个会话重复失败。 */
  stopBatch?: boolean;
}

interface RecoveryLogFields {
  storageType: StorageType;
  sessionId: string;
  objectKey?: string;
}

interface SafeOssErrorDetails {
  ossCode?: string;
  requestId?: string;
  retryable?: boolean;
}

function getAppErrorReason(error: unknown): string | undefined {
  if (!(error instanceof AppException)) {
    return undefined;
  }
  const details = error.details;
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    return undefined;
  }
  const reason = (details as { reason?: unknown }).reason;
  return typeof reason === 'string' ? reason : undefined;
}

function isStorageNotConfiguredError(error: unknown): boolean {
  return error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED;
}

function safeOssErrorDetails(error: unknown): SafeOssErrorDetails {
  const clientInfo = getOssClientErrorInfo(error);
  if (clientInfo) {
    return {
      ...(clientInfo.ossCode ? { ossCode: clientInfo.ossCode } : {}),
      ...(clientInfo.requestId ? { requestId: clientInfo.requestId } : {}),
      retryable: clientInfo.retryable,
    };
  }
  if (error instanceof AppException) {
    const details = error.details;
    if (typeof details === 'object' && details !== null && !Array.isArray(details)) {
      const record = details as Record<string, unknown>;
      const result: SafeOssErrorDetails = {};
      if (typeof record.ossCode === 'string' && record.ossCode.length > 0) {
        result.ossCode = record.ossCode;
      }
      if (typeof record.requestId === 'string' && record.requestId.length > 0) {
        result.requestId = record.requestId;
      }
      if (typeof record.retryable === 'boolean') {
        result.retryable = record.retryable;
      }
      if (Object.keys(result).length > 0) {
        return result;
      }
    }
  }
  const normalized = normalizeOssError(error);
  return {
    ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
    ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
    retryable: normalized.retryable,
  };
}

/**
 * 卡住 `MERGING` OSS 会话恢复服务（TODO 4.7）：
 *
 * 调用入口：
 * - `UploadsService.recoverStaleMergingSessions()`（启动时 onApplicationBootstrap、启动自检与定时清理共用）；
 * - 每个会话由调用方通过进程内合并互斥（与正常 complete 相同）串行化后调用 `recoverSession`。
 *
 * 并发与幂等：
 * - 先以条件更新认领会话（`storageType=OSS AND status=MERGING AND updatedAt<=cutoff` 时刷新
 *   `updatedAt` 作为跨进程租约），受影响行数为 0 直接跳过；后续状态迁移均以 `status=MERGING`
 *   为条件，避免覆盖正常完成/取消等状态；
 * - 认领后重新读取会话，按当前事实处理；重复恢复对已收敛会话返回 skipped，不重复写库/调用 OSS。
 *
 * 四个分支（需求 4.5.7）：
 * 1. 对象存在且已有对应文件记录（completedFileId 或 storageKey=objectKey）：补全会话
 *    COMPLETED/completedFileId 并清理分片记录，不删除对象、不重试合并；
 * 2. 对象存在但无对应文件记录：复用 4.5/4.6（`OssCompleteService.recoverExistingObject`）做
 *    HeadObject 大小/Content-Type/CRC64 校验与落库事务，同一对象键不重复合并/写入；
 *    - 校验失败（大小/CRC64 不一致、上传人不存在等）按 4.5 策略尽力删除精确对象键并标记 FAILED；
 *    - 落库瞬时失败/同名冲突耗尽：保留对象与会话 MERGING，等待下个陈旧周期重试；
 *    - storage_key 冲突：绝不再删对象，优先补全会话到既有文件记录，否则标记 FAILED 保留对象；
 * 3. 对象不存在且原 uploadId 仍有效（ListParts 成功）：回退 ACTIVE，保留分片与 uploadId/对象键；
 * 4. 对象不存在且 uploadId 无效（ListParts 返回 NoSuchUpload 等）：标记 EXPIRED/FAILED，清理
 *    分片记录，尽力 AbortMultipartUpload；Abort 失败保留 uploadId/对象键供清理任务重试。
 *
 * 0 字节 OSS 会话无分片上传任务：对象缺失时回退 ACTIVE 以便重新执行 PutObject；对象存在时按
 * 分支 2 直接校验落库（不再次 PutObject）。
 */
@Injectable()
export class OssMergingRecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ossCompleteService: OssCompleteService,
    @InjectOssClient() private readonly ossClient: OssClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OssMergingRecoveryService.name);
  }

  /**
   * 恢复单个已过陈旧阈值且已被调用方声明为待恢复的 OSS MERGING 会话。
   * 调用方需保证同一 sessionId 的进程内互斥（与正常 complete 共享）；本方法通过条件更新
   * 完成跨进程认领，受影响行数为 0 时返回 skipped。
   */
  async recoverSession(sessionId: string, cutoff: Date): Promise<OssMergingRecoveryResult> {
    const startedAt = Date.now();
    const claimed = await this.prisma.uploadSession.updateMany({
      where: {
        id: sessionId,
        storageType: StorageType.OSS,
        status: UploadSessionStatus.MERGING,
        updatedAt: { lte: cutoff },
      },
      data: { updatedAt: new Date() },
    });
    if (claimed.count === 0) {
      return { sessionId, outcome: 'skipped', recovered: false };
    }

    const session = await this.prisma.uploadSession.findUnique({ where: { id: sessionId } });
    if (
      !session ||
      session.storageType !== StorageType.OSS ||
      session.status !== UploadSessionStatus.MERGING
    ) {
      return { sessionId, outcome: 'skipped', recovered: false };
    }

    const baseFields: RecoveryLogFields = {
      storageType: StorageType.OSS,
      sessionId: session.id,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
    };

    if (!session.ossObjectKey) {
      // 无对象键无法确认/清理任何对象；元数据异常不可恢复，标记 FAILED 但不触碰 OSS。
      return this.markTerminal(
        session,
        UploadSessionStatus.FAILED,
        'missing_object_key',
        startedAt,
        baseFields,
      );
    }
    const objectKey = session.ossObjectKey;

    let head: OssHeadObjectResult | null;
    try {
      head = await this.ossClient.headObject({ objectKey });
    } catch (error) {
      if (isStorageNotConfiguredError(error)) {
        this.logger.warn(
          {
            ...baseFields,
            operation: RECOVERY_OPERATION,
            result: 'storage_not_configured',
            outcome: 'skipped',
            durationMs: Date.now() - startedAt,
          },
          'OSS 配置未就绪，跳过卡住 MERGING 的 OSS 会话恢复',
        );
        return {
          sessionId,
          outcome: 'storage_not_configured',
          recovered: false,
          stopBatch: true,
        };
      }
      const details = safeOssErrorDetails(error);
      this.logKeptMerging(session, baseFields, 'head_failed', startedAt, error, details);
      return { sessionId, outcome: 'kept_merging', recovered: false };
    }

    if (head) {
      let existingFile: File | null;
      try {
        existingFile = await this.findCorrespondingFile(session, objectKey);
      } catch (error) {
        // 查询文件记录失败时保留 MERGING 与对象，等待后续重试，避免误删可能已被引用的对象。
        this.logKeptMerging(session, baseFields, 'file_lookup_failed', startedAt, error);
        return { sessionId, outcome: 'kept_merging', recovered: false };
      }
      if (existingFile) {
        return this.completeWithExistingFile(session, existingFile, startedAt, baseFields);
      }
      return this.completeWithExistingObject(session, head, startedAt, baseFields);
    }

    // 对象不存在
    if (session.totalChunks === 0) {
      if (session.totalSize !== BigInt(0)) {
        return this.markTerminal(
          session,
          UploadSessionStatus.FAILED,
          'session_metadata_invalid',
          startedAt,
          baseFields,
        );
      }
      // 0 字节 OSS 会话不创建分片上传任务，对象缺失时回退 ACTIVE 以便重试 PutObject。
      return this.revertToActive(session, 'zero_byte_no_multipart', startedAt, baseFields);
    }

    if (!Number.isInteger(session.totalChunks) || session.totalChunks < 1) {
      return this.markTerminal(
        session,
        UploadSessionStatus.FAILED,
        'session_metadata_invalid',
        startedAt,
        baseFields,
      );
    }

    const uploadId = session.ossUploadId;
    if (!uploadId) {
      // 非 0 字节会话缺少 uploadId，无法继续上传/完成，按无效 uploadId 终止并清理分片记录。
      return this.terminateInvalidUpload(
        session,
        UploadSessionStatus.FAILED,
        'missing_upload_id',
        startedAt,
        baseFields,
      );
    }

    try {
      await this.ossClient.listParts({ objectKey, uploadId });
    } catch (error) {
      if (isStorageNotConfiguredError(error)) {
        this.logger.warn(
          {
            ...baseFields,
            operation: RECOVERY_OPERATION,
            result: 'storage_not_configured',
            outcome: 'skipped',
            durationMs: Date.now() - startedAt,
          },
          'OSS 配置未就绪，跳过卡住 MERGING 的 OSS 会话恢复',
        );
        return {
          sessionId,
          outcome: 'storage_not_configured',
          recovered: false,
          stopBatch: true,
        };
      }
      if (isOssNoSuchUploadError(error)) {
        return this.terminateInvalidUpload(
          session,
          UploadSessionStatus.EXPIRED,
          'no_such_upload',
          startedAt,
          baseFields,
        );
      }
      const details = safeOssErrorDetails(error);
      this.logKeptMerging(session, baseFields, 'list_parts_failed', startedAt, error, details);
      return { sessionId, outcome: 'kept_merging', recovered: false };
    }

    // ListParts 成功：原 uploadId 仍有效，回退 ACTIVE 允许继续上传/完成，保留分片与上传信息。
    return this.revertToActive(session, 'upload_id_valid', startedAt, baseFields);
  }

  private buildRecoveryFields(
    session: UploadSession,
    baseFields: RecoveryLogFields,
  ): RecoveryLogFields {
    const objectKey = baseFields.objectKey ?? session.ossObjectKey;
    return {
      storageType: session.storageType,
      sessionId: session.id,
      ...(objectKey ? { objectKey } : {}),
    };
  }

  private logKeptMerging(
    session: UploadSession,
    baseFields: RecoveryLogFields,
    reason: string,
    startedAt: number,
    error: unknown,
    details?: SafeOssErrorDetails,
  ): void {
    const errorDetails = details ?? safeOssErrorDetails(error);
    this.logger.warn(
      {
        ...this.buildRecoveryFields(session, baseFields),
        operation: RECOVERY_OPERATION,
        result: 'kept_merging',
        reason,
        outcome: 'failure',
        ...(errorDetails.ossCode ? { ossCode: errorDetails.ossCode } : {}),
        ...(errorDetails.requestId ? { requestId: errorDetails.requestId } : {}),
        ...(errorDetails.retryable !== undefined ? { retryable: errorDetails.retryable } : {}),
        err: sanitizeLogErrorReason(error),
        durationMs: Date.now() - startedAt,
      },
      '恢复卡住的 OSS 合并会话失败，保留 MERGING 待后续重试',
    );
  }

  /** 查找与对象键对应的文件记录：优先校验 completedFileId 指向记录，其次按 storageKey 精确匹配。 */
  private async findCorrespondingFile(
    session: UploadSession,
    objectKey: string,
  ): Promise<File | null> {
    if (session.completedFileId !== null) {
      const completedFile = await this.prisma.file.findUnique({
        where: { id: session.completedFileId },
      });
      if (completedFile) {
        return completedFile;
      }
    }
    return this.prisma.file.findUnique({ where: { storageKey: objectKey } });
  }

  /** 对象存在且已有对应文件记录：补全会话 COMPLETED/completedFileId 并清理分片记录。 */
  private async completeWithExistingFile(
    session: UploadSession,
    file: File,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    let updated: { count: number };
    try {
      updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: session.id,
          storageType: StorageType.OSS,
          status: UploadSessionStatus.MERGING,
        },
        data: {
          status: UploadSessionStatus.COMPLETED,
          completedFileId: file.id,
        },
      });
    } catch (error) {
      this.logKeptMerging(session, baseFields, 'complete_existing_file_failed', startedAt, error);
      return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
    }

    if (updated.count === 0) {
      const latest = await this.safeFindSession(session.id);
      if (latest?.status === UploadSessionStatus.COMPLETED && latest.completedFileId === file.id) {
        this.logger.info(
          {
            ...this.buildRecoveryFields(session, baseFields),
            operation: RECOVERY_OPERATION,
            result: 'completed_existing_file',
            reason: 'already_completed',
            outcome: 'success',
            fileId: file.id.toString(),
            durationMs: Date.now() - startedAt,
          },
          '恢复卡住的 OSS 合并会话：会话已补全为 COMPLETED',
        );
        return { sessionId: session.id, outcome: 'completed_existing_file', recovered: true };
      }
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_state_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态已变化，跳过补全',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }

    await this.cleanupChunkRecords(session.id, baseFields);
    this.logger.info(
      {
        ...this.buildRecoveryFields(session, baseFields),
        operation: RECOVERY_OPERATION,
        result: 'completed_existing_file',
        outcome: 'success',
        fileId: file.id.toString(),
        durationMs: Date.now() - startedAt,
      },
      '恢复卡住的 OSS 合并会话：已补全会话 COMPLETED/completedFileId',
    );
    return { sessionId: session.id, outcome: 'completed_existing_file', recovered: true };
  }

  /**
   * 对象存在且无对应文件记录：复用 4.5/4.6 校验与落库事务（同一对象键，不重复合并/写入）。
   * - 成功：COMPLETED + 文件记录；
   * - 校验失败：4.5/4.6 已清理异常对象并标记 FAILED，清理分片记录后收敛；
   * - 落库瞬时失败/同名冲突：保留对象与 MERGING，后续重试；绝不删除对象以避免无限删除；
   * - storage_key 冲突：不删除对象，优先补全到既有文件记录，否则标记 FAILED 保留对象。
   */
  private async completeWithExistingObject(
    session: UploadSession,
    head: OssHeadObjectResult,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    try {
      const file = await this.ossCompleteService.recoverExistingObject(session, head, startedAt);
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'completed_existing_object',
          outcome: 'success',
          fileId: file.id,
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：复用已存在对象完成校验与落库',
      );
      return { sessionId: session.id, outcome: 'completed_existing_object', recovered: true };
    } catch (error) {
      return this.handleExistingObjectFailure(session, error, startedAt, baseFields);
    }
  }

  private async handleExistingObjectFailure(
    session: UploadSession,
    error: unknown,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    const reason = getAppErrorReason(error);
    const latest = await this.safeFindSession(session.id);

    if (latest?.status === UploadSessionStatus.COMPLETED && latest.completedFileId !== null) {
      const file = await this.safeFindFileById(latest.completedFileId);
      if (file) {
        this.logger.info(
          {
            ...this.buildRecoveryFields(session, baseFields),
            operation: RECOVERY_OPERATION,
            result: 'completed_existing_object',
            reason: 'completed_by_other',
            outcome: 'success',
            fileId: file.id.toString(),
            durationMs: Date.now() - startedAt,
          },
          '恢复卡住的 OSS 合并会话：会话已由其他流程完成',
        );
        return { sessionId: session.id, outcome: 'completed_existing_object', recovered: true };
      }
      this.logKeptMerging(session, baseFields, 'completed_lookup_failed', startedAt, error);
      return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
    }

    if (latest?.status === UploadSessionStatus.FAILED) {
      await this.cleanupChunkRecords(session.id, baseFields);
      this.logger.warn(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'failed',
          reason: reason ?? 'validation_failed',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：校验或落库不可恢复，会话已标记 FAILED',
      );
      return { sessionId: session.id, outcome: 'failed', recovered: true };
    }

    if (latest !== null && latest.status !== UploadSessionStatus.MERGING) {
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_state_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态已变化，跳过',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }

    if (reason === PERSIST_STORAGE_KEY_CONFLICT_REASON) {
      // 存储键冲突说明对象键可能已被既有文件记录引用：绝不删除对象，先尝试补全会话。
      let existingFile: File | null = null;
      try {
        existingFile =
          session.ossObjectKey !== null
            ? await this.prisma.file.findUnique({
                where: { storageKey: session.ossObjectKey },
              })
            : null;
      } catch (lookupError) {
        this.logKeptMerging(
          session,
          baseFields,
          'storage_key_conflict_lookup_failed',
          startedAt,
          lookupError,
        );
        return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
      }
      if (existingFile) {
        return this.completeWithExistingFile(session, existingFile, startedAt, baseFields);
      }
      // 冲突但当前查不到对应文件记录：保留对象（避免误删），标记 FAILED 避免无限重试。
      return this.markTerminal(
        session,
        UploadSessionStatus.FAILED,
        PERSIST_STORAGE_KEY_CONFLICT_REASON,
        startedAt,
        baseFields,
      );
    }

    if (reason === 'session_metadata_invalid') {
      // 元数据异常无法完成校验，确认不可恢复：尽力删除精确对象键后标记 FAILED。
      await this.deleteOrphanObject(session, 'session_metadata_invalid', startedAt, baseFields);
      return this.markTerminal(
        session,
        UploadSessionStatus.FAILED,
        'session_metadata_invalid',
        startedAt,
        baseFields,
      );
    }

    if (reason === 'session_changed') {
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态在落库期间变化，跳过',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }

    // 落库瞬时失败、同名冲突重试耗尽等可重试失败：保留对象与 MERGING，记录脱敏错误等待后续重试。
    this.logKeptMerging(
      session,
      baseFields,
      reason ?? 'persist_failed',
      startedAt,
      error,
      safeOssErrorDetails(error),
    );
    return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
  }

  /** 对象不存在且 uploadId 仍有效：条件回退 ACTIVE，允许继续上传/完成（保留分片与上传信息）。 */
  private async revertToActive(
    session: UploadSession,
    reason: string,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    let updated: { count: number };
    try {
      updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: session.id,
          storageType: StorageType.OSS,
          status: UploadSessionStatus.MERGING,
        },
        data: { status: UploadSessionStatus.ACTIVE },
      });
    } catch (error) {
      this.logKeptMerging(session, baseFields, 'revert_active_failed', startedAt, error);
      return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
    }
    if (updated.count === 0) {
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_state_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态已变化，跳过回退 ACTIVE',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }
    this.logger.info(
      {
        ...this.buildRecoveryFields(session, baseFields),
        operation: RECOVERY_OPERATION,
        result: 'reverted_active',
        reason,
        outcome: 'success',
        durationMs: Date.now() - startedAt,
      },
      '恢复卡住的 OSS 合并会话：已回退 ACTIVE 允许继续上传/完成',
    );
    return { sessionId: session.id, outcome: 'reverted_active', recovered: true };
  }

  /**
   * 对象不存在且 uploadId 无效：标记 EXPIRED/FAILED、清理分片记录，并尽力 AbortMultipartUpload。
   * - Abort 成功（含 NoSuchUpload）：清空 uploadId/对象键，后续可按保留期清理会话记录；
   * - Abort 失败：保留 uploadId/对象键供 3.13 清理任务继续重试；
   * - 缺少 uploadId 时仅标记失败并清理分片记录，不调用 Abort。
   */
  private async terminateInvalidUpload(
    session: UploadSession,
    targetStatus: typeof UploadSessionStatus.EXPIRED | typeof UploadSessionStatus.FAILED,
    reason: string,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    let updated: { count: number };
    try {
      updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: session.id,
          storageType: StorageType.OSS,
          status: UploadSessionStatus.MERGING,
        },
        data: { status: targetStatus },
      });
    } catch (error) {
      this.logKeptMerging(session, baseFields, 'terminate_upload_failed', startedAt, error);
      return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
    }
    if (updated.count === 0) {
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_state_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态已变化，跳过终止清理',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }

    await this.cleanupChunkRecords(session.id, baseFields);

    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    let abortOutcome: 'success' | 'failed' | 'skipped' = 'skipped';
    if (uploadId && objectKey) {
      try {
        await this.ossClient.abortMultipartUpload({ objectKey, uploadId });
        abortOutcome = 'success';
      } catch (error) {
        if (isOssNoSuchUploadError(error)) {
          abortOutcome = 'success';
        } else {
          abortOutcome = 'failed';
          const details = safeOssErrorDetails(error);
          this.logger.warn(
            {
              ...this.buildRecoveryFields(session, baseFields),
              operation: RECOVERY_OPERATION,
              result: 'abort_failed',
              reason,
              outcome: 'failure',
              status: targetStatus,
              ...(details.ossCode ? { ossCode: details.ossCode } : {}),
              ...(details.requestId ? { requestId: details.requestId } : {}),
              ...(details.retryable !== undefined ? { retryable: details.retryable } : {}),
              err: sanitizeLogErrorReason(error),
              durationMs: Date.now() - startedAt,
            },
            '恢复卡住的 OSS 合并会话：中止上传任务失败，保留 uploadId/对象键待后续清理重试',
          );
        }
      }
    }

    if (abortOutcome === 'success' && uploadId && objectKey) {
      try {
        await this.prisma.uploadSession.updateMany({
          where: {
            id: session.id,
            storageType: StorageType.OSS,
            status: targetStatus,
            ossUploadId: uploadId,
            ossObjectKey: objectKey,
          },
          data: { ossUploadId: null, ossObjectKey: null },
        });
      } catch (error) {
        this.logger.warn(
          {
            ...this.buildRecoveryFields(session, baseFields),
            operation: RECOVERY_OPERATION,
            result: 'clear_aborted_fields_failed',
            reason,
            outcome: 'failure',
            status: targetStatus,
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '恢复卡住的 OSS 合并会话：上传任务已中止，但清空 uploadId/对象键失败，保留供清理重试',
        );
      }
    }

    this.logger.warn(
      {
        ...this.buildRecoveryFields(session, baseFields),
        operation: RECOVERY_OPERATION,
        result: targetStatus === UploadSessionStatus.EXPIRED ? 'expired' : 'failed',
        reason,
        outcome: 'success',
        status: targetStatus,
        abort: abortOutcome,
        durationMs: Date.now() - startedAt,
      },
      targetStatus === UploadSessionStatus.EXPIRED
        ? '恢复卡住的 OSS 合并会话：对象与上传任务均不存在，已标记 EXPIRED 并清理分片'
        : '恢复卡住的 OSS 合并会话：上传信息无效，已标记 FAILED 并清理分片',
    );
    return {
      sessionId: session.id,
      outcome: targetStatus === UploadSessionStatus.EXPIRED ? 'expired' : 'failed',
      recovered: true,
    };
  }

  /** 条件标记会话为 FAILED/EXPIRED（仅用于无需 Abort 的元数据异常/冲突收敛），并清理分片记录。 */
  private async markTerminal(
    session: UploadSession,
    targetStatus: typeof UploadSessionStatus.EXPIRED | typeof UploadSessionStatus.FAILED,
    reason: string,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<OssMergingRecoveryResult> {
    let updated: { count: number };
    try {
      updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: session.id,
          storageType: StorageType.OSS,
          status: UploadSessionStatus.MERGING,
        },
        data: { status: targetStatus },
      });
    } catch (error) {
      this.logKeptMerging(session, baseFields, 'terminate_session_failed', startedAt, error);
      return { sessionId: session.id, outcome: 'kept_merging', recovered: false };
    }
    if (updated.count === 0) {
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'skipped',
          reason: 'session_state_changed',
          outcome: 'skipped',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：会话状态已变化，跳过标记终态',
      );
      return { sessionId: session.id, outcome: 'skipped', recovered: false };
    }

    await this.cleanupChunkRecords(session.id, baseFields);
    this.logger.warn(
      {
        ...this.buildRecoveryFields(session, baseFields),
        operation: RECOVERY_OPERATION,
        result: targetStatus === UploadSessionStatus.EXPIRED ? 'expired' : 'failed',
        reason,
        outcome: 'success',
        status: targetStatus,
        durationMs: Date.now() - startedAt,
      },
      targetStatus === UploadSessionStatus.EXPIRED
        ? '恢复卡住的 OSS 合并会话：会话已标记 EXPIRED'
        : '恢复卡住的 OSS 合并会话：会话已标记 FAILED',
    );
    return {
      sessionId: session.id,
      outcome: targetStatus === UploadSessionStatus.EXPIRED ? 'expired' : 'failed',
      recovered: true,
    };
  }

  /** 尽力删除确认不可恢复的孤儿对象（仅删除该会话精确对象键），失败仅记录脱敏告警。 */
  private async deleteOrphanObject(
    session: UploadSession,
    reason: string,
    startedAt: number,
    baseFields: RecoveryLogFields,
  ): Promise<void> {
    const objectKey = session.ossObjectKey;
    if (!objectKey) {
      return;
    }
    try {
      await this.ossClient.deleteObject({ objectKey });
      this.logger.info(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'orphan_object_deleted',
          reason,
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：已清理不可恢复的孤儿对象',
      );
    } catch (error) {
      const details = safeOssErrorDetails(error);
      this.logger.warn(
        {
          ...this.buildRecoveryFields(session, baseFields),
          operation: RECOVERY_OPERATION,
          result: 'orphan_object_delete_failed',
          reason,
          outcome: 'failure',
          ...(details.ossCode ? { ossCode: details.ossCode } : {}),
          ...(details.requestId ? { requestId: details.requestId } : {}),
          ...(details.retryable !== undefined ? { retryable: details.retryable } : {}),
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：清理孤儿对象失败，已记录脱敏告警',
      );
    }
  }

  private async cleanupChunkRecords(
    sessionId: string,
    baseFields: RecoveryLogFields,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.prisma.uploadChunk.deleteMany({ where: { sessionId } });
    } catch (error) {
      this.logger.warn(
        {
          ...baseFields,
          operation: RECOVERY_OPERATION,
          result: 'cleanup_chunks_failed',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：清理分片记录失败',
      );
    }
  }

  private async safeFindSession(sessionId: string): Promise<UploadSession | null> {
    try {
      return await this.prisma.uploadSession.findUnique({ where: { id: sessionId } });
    } catch {
      return null;
    }
  }

  private async safeFindFileById(fileId: bigint): Promise<File | null> {
    try {
      return await this.prisma.file.findUnique({ where: { id: fileId } });
    } catch {
      return null;
    }
  }
}
