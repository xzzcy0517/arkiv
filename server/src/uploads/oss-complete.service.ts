import { Injectable } from '@nestjs/common';
import { StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { normalizeOssError } from '../common/errors/oss-error-normalizer';
import {
  createStorageError,
  ossCompleteFailed,
  ossUploadFailed,
  storageTypeMismatch,
} from '../common/errors/storage-errors';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { calculateTotalChunks, getExpectedChunkSize } from '../files/file-utils';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  type OssClient,
  type OssCompletePartInput,
  type OssHeadObjectResult,
} from '../storage/oss/oss-client.types';
import {
  OssPartsReconcileService,
  type OssPartReconcileResult,
} from './oss-parts-reconcile.service';
import { UploadCompleteResult } from './uploads-complete.types';

/**
 * 0 字节 OSS 会话完成占位原因（TODO 4.4 接入 PutObject + HeadObject 校验后替换）。
 * 占位阶段保持统一 OSS_COMPLETE_FAILED，不写 files、不修改会话完成状态、不调用 OSS。
 */
export const OSS_COMPLETE_NOT_IMPLEMENTED_REASON = 'oss_complete_not_implemented';

/**
 * 合并成功后的最终对象校验/落库占位原因（TODO 4.5/4.6 接入后替换）：
 * CompleteMultipartUpload 成功或确认对象已存在后，仅进入后续校验/落库入口；
 * 占位期间不写 files、不将会话置为 COMPLETED。
 */
export const OSS_FINALIZE_NOT_IMPLEMENTED_REASON = 'oss_finalize_not_implemented';

/**
 * CompleteMultipartUpload 最大尝试次数：
 * 首次失败且 HeadObject 确认对象不存在时才允许有限重试；对象已存在时绝不重复合并。
 */
export const OSS_COMPLETE_MAX_ATTEMPTS = 2;

/** 分片完整性核对通过后的结果，供 4.3 合并步骤复用。 */
export interface VerifiedOssParts {
  totalChunks: number;
  totalSize: number;
  /** 已核对的 0 起始分片索引（升序且连续覆盖 0..totalChunks-1）。 */
  uploadedChunks: number[];
  /**
   * 服务端从 ListParts 获得并通过完整性核对的待合并分片（partNumber 升序、1 起始，
   * ETag 保留 ListParts 原始值，不信任客户端上报或 DB 中的规范化值）。
   */
  parts: OssCompletePartInput[];
}

type CompleteLogOperation = 'verifyOssParts' | 'completeOssMultipartUpload';

interface CompleteLogFields {
  storageType: StorageType;
  sessionId: string;
  objectKey?: string;
}

interface SafeOssErrorInfo {
  ossCode?: string;
  requestId?: string;
  retryable: boolean;
}

/**
 * 合并结果视图：CompleteMultipartUpload 成功，或经 HeadObject 确认对象已存在
 * （超时/NoSuchUpload 等不确定结果的恢复路径）；供 4.5 最终校验与 4.6 落库接入。
 */
interface MergedOssObject {
  source: 'complete' | 'existing';
  requestId?: string;
  etag?: string;
  hashCrc64Ecma?: string;
  /** 仅 source=existing（HeadObject）时提供 */
  contentLength?: number;
  contentType?: string;
  lastModified?: string;
}

type VerifyOssPartsOutcome =
  | { kind: 'verified'; verified: VerifiedOssParts }
  | { kind: 'already_merged'; merged: MergedOssObject };

/**
 * OSS 上传会话完成合并服务（TODO 4.2–4.6 的实现位置）。
 *
 * 调用前提：会话已由 UploadsService 通过条件更新 ACTIVE → MERGING 并取得进程内合并互斥。
 * 当前（4.3）实现：
 * - 0 字节会话（totalChunks=0，无 uploadId）不调用 ListParts/Complete，安全留给 4.4 接入；
 * - 非 0 字节会话在 MERGING 阶段复用 3.4 ListParts 对账服务（分页取完全部分片）作为事实来源，
 *   核对分片数量/编号连续 1..totalChunks、每片大小、ETag/MD5 与 DB 记录一致以及总大小；
 *   对账失败不改 DB、不误判缺失；缺失/编号异常/损坏均不调用 CompleteMultipartUpload；
 * - 核对通过后使用服务端 RAM 用户凭证调用 CompleteMultipartUpload，传入服务端 ListParts
 *   得到的 PartNumber/ETag 列表（按 PartNumber 升序 1 起始），不信任客户端上报 ETag；
 * - 超时/网络/5xx 等不确定结果：重试前先用 HeadObject 检查对象是否已存在，已存在则视为成功
 *   进入后续校验/落库入口且不再重复合并；确认不存在时有限重试一次；仍失败则返回可重试的
 *   OSS_COMPLETE_FAILED（外层统一回退 MERGING → ACTIVE 并保留分片便于重试）；
 * - NoSuchUpload：先 HeadObject 判断对象是否已存在——已存在继续成功路径，否则返回
 *   410 SESSION_EXPIRED（上传任务已失效且无对象，需重新 init）；
 * - InvalidPart/InvalidPartOrder：重新 ListParts 对账，分片缺失/损坏分别返回
 *   UPLOAD_INCOMPLETE/CHUNK_CORRUPTED 与 0 起始 missingChunks，尽可能给出真实缺失列表；
 * - 合并调用日志携带 storageType/sessionId/objectKey/requestId，错误原因截断脱敏，不记录凭证。
 *
 * 后续任务将在此依次实现：
 * - 4.4 0 字节 OSS 会话 PutObject + HeadObject 校验；
 * - 4.5 HeadObject 大小/MIME/CRC64 最终对象校验与异常对象清理；
 * - 4.6 完成落库事务、同名去重与幂等返回。
 */
@Injectable()
export class OssCompleteService {
  constructor(
    private readonly ossPartsReconciler: OssPartsReconcileService,
    @InjectOssClient() private readonly ossClient: OssClient,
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

    const verification = await this.verifyParts(session, startedAt);
    if (verification.kind === 'already_merged') {
      return this.finalizeMergedObject(session, verification.merged, undefined, startedAt);
    }
    const merged = await this.completeMultipartUpload(session, verification.verified, startedAt);
    return this.finalizeMergedObject(session, merged, verification.verified, startedAt);
  }

  private buildLogFields(session: UploadSession): CompleteLogFields {
    return {
      storageType: session.storageType,
      sessionId: session.id,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
    };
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
   * - NoSuchUpload 时经 HeadObject 核对：对象已存在则视为已合并（4.3 恢复路径），
   *   对象不存在则返回 410 SESSION_EXPIRED；
   * - 任何失败均不调用 CompleteMultipartUpload（外层 complete 统一回退 MERGING → ACTIVE）。
   */
  private async verifyParts(
    session: UploadSession,
    startedAt: number,
  ): Promise<VerifyOssPartsOutcome> {
    const totalSize = this.assertSessionChunkLayout(session);
    const totalChunks = session.totalChunks;
    const logFields = {
      ...this.buildLogFields(session),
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
          outcome: 'no_such_upload_check',
          ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 分片上传任务已失效，检查对象是否已存在',
      );
      const merged = await this.resolveNoSuchUpload(session, startedAt, {
        operation: 'verifyOssParts',
        ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
        ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
      });
      if (merged) {
        return { kind: 'already_merged', merged };
      }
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

    // 待合并分片必须来自 ListParts 且恰好升序覆盖 1..totalChunks（按 partNumber 升序）。
    const parts = this.collectVerifiedParts(result.verifiedParts, totalChunks);
    if (!parts) {
      const present = this.collectPresentPartNumbers(result.verifiedParts);
      const missingChunks: number[] = [];
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        if (!present.has(chunkIndex + 1)) {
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
        'OSS 合并前待合并分片列表不完整',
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
        partsCount: parts.length,
        durationMs: Date.now() - startedAt,
      },
      'OSS 合并前分片完整性核对通过',
    );
    return {
      kind: 'verified',
      verified: { totalChunks, totalSize, uploadedChunks, parts },
    };
  }

  /** 按 partNumber 升序整理服务端 ListParts 核对通过的分片，校验连续覆盖 1..totalChunks 且 ETag 非空。 */
  private collectVerifiedParts(
    rawParts: unknown,
    totalChunks: number,
  ): OssCompletePartInput[] | null {
    if (!Array.isArray(rawParts) || rawParts.length !== totalChunks) {
      return null;
    }
    const sorted: OssCompletePartInput[] = [];
    for (const raw of rawParts as unknown[]) {
      if (typeof raw !== 'object' || raw === null) {
        return null;
      }
      const record = raw as { partNumber?: unknown; etag?: unknown };
      const partNumber = typeof record.partNumber === 'number' ? record.partNumber : NaN;
      const etag = typeof record.etag === 'string' ? record.etag.trim() : '';
      sorted.push({ partNumber, etag });
    }
    sorted.sort((left, right) => left.partNumber - right.partNumber);
    for (let index = 0; index < totalChunks; index += 1) {
      const part = sorted[index];
      if (!part || part.partNumber !== index + 1 || part.etag.length === 0) {
        return null;
      }
    }
    return sorted;
  }

  private collectPresentPartNumbers(rawParts: unknown): Set<number> {
    const present = new Set<number>();
    if (!Array.isArray(rawParts)) {
      return present;
    }
    for (const raw of rawParts as unknown[]) {
      if (typeof raw !== 'object' || raw === null) continue;
      const partNumber = (raw as { partNumber?: unknown }).partNumber;
      if (typeof partNumber === 'number' && Number.isInteger(partNumber)) {
        present.add(partNumber);
      }
    }
    return present;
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
   * TODO 4.3：使用服务端 OSS 客户端（RAM 用户凭证）执行 CompleteMultipartUpload。
   * - parts 来自服务端 ListParts 核对结果（partNumber 升序、1 起始、原始 ETag），不信任客户端上报；
   * - 超时/网络/5xx 等不确定结果：先 HeadObject 检查对象是否已存在——
   *   已存在视为合并成功，不重复调用 Complete；不存在则有限重试一次，仍失败返回可重试 OSS_COMPLETE_FAILED；
   * - NoSuchUpload：对象已存在则继续成功路径，否则 410 SESSION_EXPIRED；
   * - InvalidPart/InvalidPartOrder：重新对账分片，缺失/损坏分别返回 UPLOAD_INCOMPLETE / CHUNK_CORRUPTED。
   */
  private async completeMultipartUpload(
    session: UploadSession,
    verified: VerifiedOssParts,
    startedAt: number,
  ): Promise<MergedOssObject> {
    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    if (!uploadId || !objectKey) {
      throw ossUploadFailed(undefined, {
        message: '上传会话分片参数异常，无法完成合并',
        details: { reason: 'session_metadata_invalid' },
      });
    }
    const logFields = this.buildLogFields(session);
    const parts = verified.parts;
    const maxAttempts = OSS_COMPLETE_MAX_ATTEMPTS;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const result = await this.ossClient.completeMultipartUpload({
          objectKey,
          uploadId,
          parts,
        });
        this.logger.info(
          {
            ...logFields,
            operation: 'completeOssMultipartUpload',
            outcome: 'merged',
            attempt,
            maxAttempts,
            partsCount: parts.length,
            ...(result.requestId ? { requestId: result.requestId } : {}),
            ...(result.etag ? { etag: result.etag } : {}),
            durationMs: Date.now() - startedAt,
          },
          'OSS 分片合并完成',
        );
        return {
          source: 'complete',
          ...(result.requestId ? { requestId: result.requestId } : {}),
          ...(result.etag ? { etag: result.etag } : {}),
          ...(result.hashCrc64Ecma ? { hashCrc64Ecma: result.hashCrc64Ecma } : {}),
        };
      } catch (error) {
        // 配置错误（如 STORAGE_NOT_CONFIGURED 503）保持原语义。
        if (error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED) {
          throw error;
        }
        const info = this.describeOssError(error);
        const attemptLog = {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          attempt,
          maxAttempts,
          retryable: info.retryable,
          ...(info.ossCode ? { ossCode: info.ossCode } : {}),
          ...(info.requestId ? { requestId: info.requestId } : {}),
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        };

        if (info.ossCode === 'NoSuchUpload' || isOssNoSuchUploadError(error)) {
          this.logger.warn(
            { ...attemptLog, outcome: 'no_such_upload_check' },
            'OSS 分片上传任务已不存在，检查对象是否已存在',
          );
          const merged = await this.resolveNoSuchUpload(session, startedAt, {
            operation: 'completeOssMultipartUpload',
            ...(info.ossCode ? { ossCode: info.ossCode } : {}),
            ...(info.requestId ? { requestId: info.requestId } : {}),
          });
          if (merged) {
            return merged;
          }
          throw new AppException(ErrorCode.SESSION_EXPIRED, '上传会话已过期，请重新上传', 410, {
            reason: 'no_such_upload',
          });
        }

        if (info.ossCode === 'InvalidPart' || info.ossCode === 'InvalidPartOrder') {
          this.logger.warn(
            { ...attemptLog, outcome: 'invalid_part' },
            'OSS 合并分片校验失败，重新对账分片',
          );
          return await this.resolveInvalidPart(session, error, startedAt);
        }

        if (!info.retryable) {
          this.logger.error({ ...attemptLog, outcome: 'failure' }, 'OSS 分片合并失败');
          throw this.buildCompleteFailure(session, error, {
            reason: 'complete_failed',
            retryable: false,
          });
        }

        this.logger.warn(
          { ...attemptLog, outcome: 'uncertain' },
          'OSS 分片合并结果不确定，检查对象是否已存在',
        );
        const head = await this.headExistingObject(
          session,
          'completeOssMultipartUpload',
          startedAt,
        );
        if (head) {
          return this.mergedFromHead(head);
        }
        if (attempt < maxAttempts) {
          this.logger.warn(
            {
              ...logFields,
              operation: 'completeOssMultipartUpload',
              outcome: 'retry',
              attempt,
              nextAttempt: attempt + 1,
              maxAttempts,
              ...(info.ossCode ? { ossCode: info.ossCode } : {}),
              ...(info.requestId ? { requestId: info.requestId } : {}),
              durationMs: Date.now() - startedAt,
            },
            'OSS 合并对象不存在，重试 CompleteMultipartUpload',
          );
          continue;
        }
        this.logger.error({ ...attemptLog, outcome: 'failure' }, 'OSS 分片合并失败');
        throw this.buildCompleteFailure(session, error, {
          reason: 'complete_failed',
          retryable: true,
        });
      }
    }

    throw this.buildCompleteFailure(
      session,
      new Error('CompleteMultipartUpload attempts exhausted'),
      {
        reason: 'complete_failed',
        retryable: true,
      },
    );
  }

  /**
   * NoSuchUpload 语义处理：先经 HeadObject 检查对象是否已存在。
   * - 对象已存在：视为之前的合并已完成（响应丢失/重试/清理竞争），返回对象信息进入后续校验落库；
   * - 对象不存在：返回 null，由调用方按场景抛出 410 SESSION_EXPIRED。
   */
  private async resolveNoSuchUpload(
    session: UploadSession,
    startedAt: number,
    context: {
      operation?: CompleteLogOperation;
      ossCode?: string;
      requestId?: string;
    } = {},
  ): Promise<MergedOssObject | null> {
    const operation = context.operation ?? 'completeOssMultipartUpload';
    const head = await this.headExistingObject(session, operation, startedAt);
    if (head) {
      return this.mergedFromHead(head);
    }
    this.logger.warn(
      {
        ...this.buildLogFields(session),
        operation,
        outcome: 'no_such_upload',
        ...(context.ossCode ? { ossCode: context.ossCode } : {}),
        ...(context.requestId ? { requestId: context.requestId } : {}),
        durationMs: Date.now() - startedAt,
      },
      'OSS 分片上传任务已失效且合并对象不存在，无法完成合并',
    );
    return null;
  }

  /**
   * CompleteMultipartUpload 返回 InvalidPart/InvalidPartOrder 时尽可能重新对账：
   * - 仍有缺失/损坏/异常编号：返回 UPLOAD_INCOMPLETE / CHUNK_CORRUPTED 与 0 起始 missingChunks；
   * - 上传任务已不存在：走 NoSuchUpload 语义（对象存在→成功；否则 SESSION_EXPIRED）；
   * - 分片全部完整但 OSS 仍拒绝：返回不可重试的 OSS_COMPLETE_FAILED。
   */
  private async resolveInvalidPart(
    session: UploadSession,
    completeError: unknown,
    startedAt: number,
  ): Promise<MergedOssObject> {
    const logFields = this.buildLogFields(session);
    let result: OssPartReconcileResult;
    try {
      result = await this.ossPartsReconciler.reconcile(session, {
        allowedStatuses: [UploadSessionStatus.MERGING],
      });
    } catch (error) {
      if (error instanceof AppException) {
        throw error;
      }
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          outcome: 'reconcile_failed',
          retryable: true,
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        'OSS 合并分片校验失败后重新对账异常',
      );
      throw this.buildCompleteFailure(session, completeError, {
        reason: 'complete_reconcile_failed',
        retryable: true,
      });
    }

    if (result.status === 'no_such_upload') {
      const merged = await this.resolveNoSuchUpload(session, startedAt, {
        operation: 'completeOssMultipartUpload',
        ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
        ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
      });
      if (merged) {
        return merged;
      }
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
      const failure = createStorageError('OSS_COMPLETE_FAILED', {
        message: result.error?.message ?? '重新核对 OSS 分片失败，请稍后重试',
        details: {
          reason: 'complete_reconcile_failed',
          retryable: result.retryableError,
          storageType: session.storageType,
          ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
        },
      });
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          outcome: 'reconcile_failed',
          retryable: result.retryableError,
          ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并分片校验失败后重新对账失败',
      );
      throw failure;
    }

    if (result.unexpectedPartNumbers.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          outcome: 'unexpected_part_numbers',
          unexpectedPartNumbers: result.unexpectedPartNumbers,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并分片编号异常',
      );
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks: result.missingChunks,
        unexpectedPartNumbers: result.unexpectedPartNumbers,
      });
    }

    if (result.corruptedChunks.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          outcome: 'chunk_corrupted',
          corruptedChunks: result.corruptedChunks,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并分片已损坏，需重新上传',
      );
      throw new AppException(ErrorCode.CHUNK_CORRUPTED, '分片数据损坏，请重新上传该分片', 422, {
        missingChunks: result.missingChunks,
      });
    }

    if (result.missingChunks.length > 0) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssMultipartUpload',
          outcome: 'incomplete',
          missingChunks: result.missingChunks,
          durationMs: Date.now() - startedAt,
        },
        'OSS 合并分片缺失，请补传',
      );
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks: result.missingChunks,
      });
    }

    this.logger.error(
      {
        ...logFields,
        operation: 'completeOssMultipartUpload',
        outcome: 'invalid_part',
        durationMs: Date.now() - startedAt,
      },
      'OSS 合并分片校验失败',
    );
    throw this.buildCompleteFailure(session, completeError, {
      reason: 'complete_invalid_part',
      retryable: false,
    });
  }

  /**
   * 通过 HeadObject 检查合并对象是否已存在：
   * - 对象存在返回元数据（供成功路径继续 4.5 校验）；
   * - 对象不存在返回 null；
   * - HeadObject 失败返回可重试/不可重试的 OSS_COMPLETE_FAILED，并记录脱敏日志。
   */
  private async headExistingObject(
    session: UploadSession,
    operation: CompleteLogOperation,
    startedAt: number,
  ): Promise<OssHeadObjectResult | null> {
    const objectKey = session.ossObjectKey;
    if (!objectKey) {
      throw ossUploadFailed(undefined, {
        message: '上传会话分片参数异常，无法完成合并',
        details: { reason: 'session_metadata_invalid' },
      });
    }
    const logFields = this.buildLogFields(session);
    let head: OssHeadObjectResult | null;
    try {
      head = await this.ossClient.headObject({ objectKey });
    } catch (error) {
      if (error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED) {
        throw error;
      }
      const info = this.describeOssError(error);
      const failure = this.buildCompleteFailure(session, error, {
        reason: 'head_object_failed',
        retryable: info.retryable,
      });
      this.logger.error(
        {
          ...logFields,
          operation,
          outcome: 'head_failed',
          retryable: info.retryable,
          ...(info.ossCode ? { ossCode: info.ossCode } : {}),
          ...(info.requestId ? { requestId: info.requestId } : {}),
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '检查 OSS 合并对象状态失败',
      );
      throw failure;
    }
    if (!head) {
      return null;
    }
    this.logger.info(
      {
        ...logFields,
        operation,
        outcome: 'object_exists',
        ...(head.requestId ? { requestId: head.requestId } : {}),
        contentLength: head.contentLength,
        durationMs: Date.now() - startedAt,
      },
      '检测到 OSS 合并对象已存在',
    );
    return head;
  }

  private mergedFromHead(head: OssHeadObjectResult): MergedOssObject {
    return {
      source: 'existing',
      ...(head.requestId ? { requestId: head.requestId } : {}),
      ...(head.etag ? { etag: head.etag } : {}),
      ...(head.hashCrc64Ecma ? { hashCrc64Ecma: head.hashCrc64Ecma } : {}),
      contentLength: head.contentLength,
      ...(head.contentType ? { contentType: head.contentType } : {}),
      ...(head.lastModified ? { lastModified: head.lastModified } : {}),
    };
  }

  /**
   * 提取安全的 OSS 错误分类信息：
   * - OssClientError 直接使用 0.4 客户端已归一化的 ossCode/requestId/retryable，
   *   避免 normalizeOssError 将其外层错误码 OSS_COMPLETE_FAILED 误当作 OSS 业务码；
   * - 其他底层错误（超时/网络等）走 0.3 归一化与脱敏。
   */
  private describeOssError(error: unknown): SafeOssErrorInfo {
    const clientInfo = getOssClientErrorInfo(error);
    if (clientInfo) {
      return {
        ...(clientInfo.ossCode ? { ossCode: clientInfo.ossCode } : {}),
        ...(clientInfo.requestId ? { requestId: clientInfo.requestId } : {}),
        retryable: clientInfo.retryable,
      };
    }
    const normalized = normalizeOssError(error);
    return {
      ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
      ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
      retryable: normalized.retryable,
    };
  }

  /** 构造统一的 OSS_COMPLETE_FAILED（包含脱敏后的 ossCode/requestId 与 retryable 语义）。 */
  private buildCompleteFailure(
    session: UploadSession,
    error: unknown,
    options: {
      reason: string;
      retryable?: boolean;
      message?: string;
      extraDetails?: Record<string, unknown>;
    },
  ): AppException {
    const info = this.describeOssError(error);
    const baseMessage = options.message ?? '合并 OSS 文件失败，请稍后重试';
    const hints: string[] = [];
    if (info.ossCode) hints.push(`错误码：${info.ossCode}`);
    if (info.requestId) hints.push(`RequestId：${info.requestId}`);
    const message = hints.length > 0 ? `${baseMessage}（${hints.join('，')}）` : baseMessage;
    return createStorageError('OSS_COMPLETE_FAILED', {
      message,
      details: {
        reason: options.reason,
        retryable: options.retryable ?? info.retryable,
        storageType: session.storageType,
        ...(info.ossCode ? { ossCode: info.ossCode } : {}),
        ...(info.requestId ? { requestId: info.requestId } : {}),
        ...(options.extraDetails ?? {}),
      },
    });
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
        ...this.buildLogFields(session),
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
   * 合并成功后的后续入口（TODO 4.5 最终校验 / 4.6 落库事务接入）：
   * 当前保持占位失败，绝不写入 files、不更新会话为 COMPLETED。
   * 日志携带 storageType/sessionId/objectKey/requestId（合并调用输入/结果），不记录凭证。
   */
  private finalizeMergedObject(
    session: UploadSession,
    merged: MergedOssObject,
    verified: VerifiedOssParts | undefined,
    startedAt: number,
  ): Promise<UploadCompleteResult> {
    this.logger.info(
      {
        ...this.buildLogFields(session),
        ...(merged.requestId ? { requestId: merged.requestId } : {}),
        ...(verified ? { totalChunks: verified.totalChunks, totalSize: verified.totalSize } : {}),
        operation: 'completeOssMultipartUpload',
        outcome: 'merged_pending_finalize',
        mergeSource: merged.source,
        durationMs: Date.now() - startedAt,
      },
      'OSS 分片合并已完成，等待最终校验与落库步骤接入',
    );
    return Promise.reject(
      ossCompleteFailed(undefined, {
        message: 'OSS 合并已完成，最终校验与落库步骤尚未接入',
        details: {
          reason: OSS_FINALIZE_NOT_IMPLEMENTED_REASON,
          storageType: session.storageType,
        },
      }),
    );
  }
}
