import { Injectable } from '@nestjs/common';
import { StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import {
  createStorageError,
  ossCompleteFailed,
  ossUploadFailed,
  storageTypeMismatch,
} from '../common/errors/storage-errors';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { calculateTotalChunks, getExpectedChunkSize } from '../files/file-utils';
import {
  OssPartsReconcileService,
  type OssPartReconcileResult,
} from './oss-parts-reconcile.service';
import { UploadCompleteResult } from './uploads-complete.types';

/**
 * 4.2/4.4 尚未接入的后续步骤占位原因：
 * - 4.2 分片完整性核对通过后由 4.3 接管 CompleteMultipartUpload 与最终校验；
 * - 0 字节 OSS 会话由 4.4 接管 PutObject + HeadObject 校验。
 * 占位阶段保持统一的 OSS_COMPLETE_FAILED，不写 files、不修改会话完成状态、不调用 OSS 合并。
 */
export const OSS_COMPLETE_NOT_IMPLEMENTED_REASON = 'oss_complete_not_implemented';

/** 分片完整性核对通过后的结果，供 4.3 合并步骤复用。 */
export interface VerifiedOssParts {
  totalChunks: number;
  totalSize: number;
  /** 已核对的 0 起始分片索引（升序且连续覆盖 0..totalChunks-1）。 */
  uploadedChunks: number[];
}

/**
 * OSS 上传会话完成合并服务（TODO 4.2–4.6 的实现位置）。
 *
 * 调用前提：会话已由 UploadsService 通过条件更新 ACTIVE → MERGING 并取得进程内合并互斥。
 * 当前（4.2）实现：
 * - 0 字节会话（totalChunks=0，无 uploadId）不调用 ListParts，安全留给 4.4 接入；
 * - 非 0 字节会话在 MERGING 阶段复用 3.4 ListParts 对账服务（分页取完全部分片）作为事实来源，
 *   核对分片数量/编号连续 1..totalChunks、每片大小、ETag/MD5 与 DB 记录一致以及总大小；
 *   对账失败不改 DB、不误判缺失；缺失/编号异常/损坏均不调用 CompleteMultipartUpload；
 * - 核对通过后调用 4.3 占位（当前返回 OSS_COMPLETE_FAILED），不写文件/不写完成状态。
 *
 * 后续任务将在此依次实现：
 * - 4.3 CompleteMultipartUpload、超时/不确定结果处理与 NoSuchUpload 语义；
 * - 4.4 0 字节 OSS 会话 PutObject + HeadObject 校验；
 * - 4.5 HeadObject 大小/MIME/CRC64 最终对象校验与异常对象清理；
 * - 4.6 完成落库事务、同名去重与幂等返回。
 */
@Injectable()
export class OssCompleteService {
  constructor(
    private readonly ossPartsReconciler: OssPartsReconcileService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OssCompleteService.name);
  }

  async complete(session: UploadSession): Promise<UploadCompleteResult> {
    const startedAt = Date.now();
    if (session.storageType !== StorageType.OSS) {
      throw storageTypeMismatch();
    }

    if (session.totalChunks === 0) {
      if (session.totalSize !== BigInt(0)) {
        throw ossUploadFailed(undefined, {
          message: '上传会话分片参数异常，无法完成合并',
          details: { reason: 'session_metadata_invalid' },
        });
      }
      return this.completeZeroByte(session, startedAt);
    }

    const verified = await this.verifyParts(session, startedAt);
    return this.completeVerifiedParts(session, verified, startedAt);
  }

  /**
   * 合并前分片完整性核对（TODO 4.2）：
   * - 复用 3.4 ListParts 对账（客户端内部按 Marker 分页取完全部分片），以 OSS 为字节事实来源，
   *   同时校验 OSS 分片的预期大小/ETag 与 MySQL 分片记录一致，并同步清理冲突/失效记录，
   *   使补传后 3.9 可重新上报而不产生重复冲突；
   * - 缺失或编号异常（缺号、重复、越界）→ 409 UPLOAD_INCOMPLETE + details.missingChunks（0 起始）；
   * - 存在损坏分片（大小/ETag/校验值与记录不一致或 ETag 非法）→ 422 CHUNK_CORRUPTED +
   *   details.missingChunks（含需补传的 0 起始索引）；
   * - 对账网络/超时/5xx 等失败 → 可重试 OSS_UPLOAD_FAILED，不改分片记录、不返回缺失列表；
   * - 任何失败均不调用 CompleteMultipartUpload（外层 complete 统一回退 MERGING → ACTIVE）。
   */
  private async verifyParts(session: UploadSession, startedAt: number): Promise<VerifiedOssParts> {
    const totalSize = this.assertSessionChunkLayout(session);
    const totalChunks = session.totalChunks;
    const logFields = {
      storageType: session.storageType,
      sessionId: session.id,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
      totalChunks,
      totalSize,
    };

    let result: OssPartReconcileResult;
    try {
      result = await this.ossPartsReconciler.reconcile(session, {
        // complete 已将会话置于 MERGING，允许对账服务在核对期间写回规范化/清理后的分片记录。
        allowedStatuses: [UploadSessionStatus.MERGING],
      });
    } catch (error) {
      // 配置错误（如 STORAGE_NOT_CONFIGURED 503）等业务异常保持原语义。
      if (error instanceof AppException) {
        throw error;
      }
      const failure = ossUploadFailed(error, { message: '访问 OSS 服务失败，请稍后重试' });
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'failure',
          errorCode: failure.code,
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        'OSS 合并前分片完整性核对失败',
      );
      throw failure;
    }

    if (result.status === 'no_such_upload') {
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'no_such_upload',
          durationMs: Date.now() - startedAt,
        },
        'OSS 分片上传任务已失效，无法完成合并',
      );
      throw new AppException(ErrorCode.SESSION_EXPIRED, '上传会话已过期，请重新上传', 410, {
        reason: 'no_such_upload',
      });
    }

    if (result.status === 'session_changed') {
      throw new AppException(
        ErrorCode.CONFLICT,
        result.error?.message ?? '上传会话状态已变化，请重试',
        409,
        { reason: 'session_changed' },
      );
    }

    if (result.status === 'error') {
      // 对账失败时 3.4 保证未修改任何分片记录；这里只返回可重试的 OSS 错误，
      // 不返回缺失列表，避免前端误补传或误覆盖已完成分片。
      const failure = createStorageError('OSS_UPLOAD_FAILED', {
        message: result.error?.message ?? '访问 OSS 服务失败，请稍后重试',
        details: {
          reason: 'oss_reconcile_failed',
          retryable: result.retryableError,
          ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
        },
      });
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'failure',
          errorCode: failure.code,
          retryable: result.retryableError,
          ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并前分片完整性核对失败',
      );
      throw failure;
    }

    // 编号异常（重复或越界分片编号）：编号必须连续 1..totalChunks，异常时不得合并。
    if (result.unexpectedPartNumbers.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'unexpected_part_numbers',
          unexpectedPartNumbers: result.unexpectedPartNumbers,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并前分片编号异常',
      );
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks: result.missingChunks,
        unexpectedPartNumbers: result.unexpectedPartNumbers,
      });
    }

    // 存在损坏分片：3.4 已清除冲突的 DB 记录，客户端补传后可通过 3.9 重新上报。
    if (result.corruptedChunks.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'chunk_corrupted',
          corruptedChunks: result.corruptedChunks,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并前检测到损坏分片',
      );
      throw new AppException(ErrorCode.CHUNK_CORRUPTED, '分片数据损坏，请重新上传该分片', 422, {
        missingChunks: result.missingChunks,
      });
    }

    if (result.missingChunks.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'incomplete',
          missingChunks: result.missingChunks.length,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并前分片不完整',
      );
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks: result.missingChunks,
      });
    }

    // 防御性校验：已确认分片必须恰好连续覆盖 0..totalChunks-1（编号 1..totalChunks），
    // 且每片大小均已由对账按预期校验，因此实际总字节数等于 Σ 预期大小 = totalSize。
    const uploadedChunks = result.uploadedChunks;
    const coversAllChunks =
      uploadedChunks.length === totalChunks &&
      uploadedChunks.every((chunkIndex, position) => chunkIndex === position);
    if (!coversAllChunks) {
      const uploadedSet = new Set(uploadedChunks);
      const missingChunks: number[] = [];
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        if (!uploadedSet.has(chunkIndex)) {
          missingChunks.push(chunkIndex);
        }
      }
      this.logger.warn(
        {
          ...logFields,
          operation: 'verifyOssParts',
          outcome: 'incomplete',
          missingChunks: missingChunks.length,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并前分片覆盖不完整',
      );
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks,
      });
    }

    this.logger.info(
      {
        ...logFields,
        operation: 'verifyOssParts',
        outcome: 'verified',
        durationMs: Date.now() - startedAt,
      },
      'OSS 合并前分片完整性核对通过',
    );
    return { totalChunks, totalSize, uploadedChunks };
  }

  /**
   * 校验会话分片元数据自洽：总分片数、分片大小与总大小满足现有分片计算规则，
   * 并确认按预期分片大小求和等于 totalSize（回应对账“总大小等于 totalSize”校验）。
   */
  private assertSessionChunkLayout(session: UploadSession): number {
    const totalSize = Number(session.totalSize);
    const totalChunks = session.totalChunks;
    const invalid = (): AppException =>
      ossUploadFailed(undefined, {
        message: '上传会话分片参数异常，无法完成合并',
        details: { reason: 'session_metadata_invalid' },
      });
    if (
      !Number.isSafeInteger(totalSize) ||
      totalSize <= 0 ||
      !Number.isSafeInteger(session.chunkSize) ||
      session.chunkSize <= 0 ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1
    ) {
      throw invalid();
    }
    let expectedTotalSize = 0;
    try {
      if (calculateTotalChunks(totalSize, session.chunkSize) !== totalChunks) {
        throw invalid();
      }
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        expectedTotalSize += getExpectedChunkSize(
          chunkIndex,
          totalChunks,
          totalSize,
          session.chunkSize,
        );
      }
    } catch (error) {
      if (error instanceof AppException) {
        throw error;
      }
      throw invalid();
    }
    if (expectedTotalSize !== totalSize) {
      throw invalid();
    }
    return totalSize;
  }

  /**
   * 0 字节 OSS 会话完成（TODO 4.4 接入）：
   * 0 字节会话没有 uploadId，不调用 ListParts；当前保持安全占位，不写库、不访问 OSS。
   */
  private completeZeroByte(
    session: UploadSession,
    startedAt: number,
  ): Promise<UploadCompleteResult> {
    this.logger.info(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        totalSize: 0,
        operation: 'completeOssZeroByte',
        outcome: 'not_implemented',
        durationMs: Date.now() - startedAt,
      },
      'OSS 0 字节文件完成尚未接入',
    );
    return Promise.reject(
      ossCompleteFailed(undefined, {
        message: 'OSS 完成合并功能尚未接入',
        details: {
          reason: OSS_COMPLETE_NOT_IMPLEMENTED_REASON,
          storageType: session.storageType,
        },
      }),
    );
  }

  /**
   * 分片核对通过后的合并/校验/落库入口（TODO 4.3–4.6 接入）：
   * 当前保持占位失败，绝不写入 files、不更新会话为 COMPLETED、不调用 CompleteMultipartUpload。
   */
  private completeVerifiedParts(
    session: UploadSession,
    verified: VerifiedOssParts,
    startedAt: number,
  ): Promise<UploadCompleteResult> {
    this.logger.info(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        totalChunks: verified.totalChunks,
        totalSize: verified.totalSize,
        operation: 'completeOssMultipartUpload',
        outcome: 'not_implemented',
        durationMs: Date.now() - startedAt,
      },
      'OSS 分片合并完成步骤尚未接入',
    );
    return Promise.reject(
      ossCompleteFailed(undefined, {
        message: 'OSS 完成合并功能尚未接入',
        details: {
          reason: OSS_COMPLETE_NOT_IMPLEMENTED_REASON,
          storageType: session.storageType,
        },
      }),
    );
  }
}
