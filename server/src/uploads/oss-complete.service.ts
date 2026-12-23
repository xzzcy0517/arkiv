import { Injectable } from '@nestjs/common';
import { File, StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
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
import {
  calculateTotalChunks,
  categoryForExtension,
  extractExtension,
  getExpectedChunkSize,
  mimeTypeForExtension,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  type OssClient,
  type OssCompletePartInput,
  type OssHeadObjectResult,
  type OssPutObjectResult,
} from '../storage/oss/oss-client.types';
import {
  OssPartsReconcileService,
  type OssPartReconcileResult,
} from './oss-parts-reconcile.service';
import { persistCompletedFileRecord } from './uploads-complete-persistence';
import { toUploadCompleteResult, UploadCompleteResult } from './uploads-complete.types';
import { FILE_CRC64_MAX } from './uploads-crc64';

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

type CompleteLogOperation = 'verifyOssParts' | 'completeOssMultipartUpload' | 'completeOssZeroByte';

function canonicalCrc64(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[0-9]{1,20}$/.test(trimmed)) {
    return null;
  }
  const parsed = BigInt(trimmed);
  if (parsed > FILE_CRC64_MAX) {
    return null;
  }
  return parsed.toString();
}

function normalizeMimeType(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const normalized = value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return normalized.length > 0 ? normalized : null;
}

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
 * 当前（4.4）实现：
 * - 0 字节会话（totalChunks=0，无 uploadId）不调用 ListParts/CompleteMultipartUpload：
 *   服务端按扩展名 MIME 映射设置 Content-Type 调用 PutObject 写入 0 字节空对象，再用
 *   HeadObject 校验对象存在、大小为 0、Content-Type（不一致记录告警）与 CRC64-ECMA，
 *   校验通过后复用完成落库事务写入 files 并将会话置为 COMPLETED；失败不写文件并尽力
 *   删除异常对象，外层统一回退 MERGING → ACTIVE 便于重试；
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
 * - 4.5 非 0 字节合并对象的大小/MIME/CRC64 最终校验与异常对象清理；
 * - 4.6 非 0 字节完成落库事务（复用 uploads-complete-persistence 的落库逻辑）与幂等返回。
 */
@Injectable()
export class OssCompleteService {
  constructor(
    private readonly prisma: PrismaService,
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
   * 0 字节 OSS 会话完成（TODO 4.4）：
   * - 不要求 uploadId，不调用 ListParts/CompleteMultipartUpload；
   * - 服务端按扩展名 MIME 映射设置 Content-Type，调用 PutObject 写入 0 字节空对象；
   * - HeadObject 校验对象存在、contentLength === 0、Content-Type（不一致记录告警并按扩展名
   *   记录 MIME）与 CRC64-ECMA（OSS 返回 x-oss-hash-crc64ecma 时与会话 fileCrc64 比对）；
   * - 校验通过后复用完成落库事务创建文件记录并置会话 COMPLETED（提交前不可见）；
   * - PutObject/HeadObject/校验/落库失败均不写文件，尽力删除异常空对象，返回明确错误由外层
   *   回退 MERGING → ACTIVE，重复调用可重试；已完成会话的重复 complete 由外层幂等返回同一文件。
   */
  private async completeZeroByte(
    session: UploadSession,
    startedAt: number,
  ): Promise<UploadCompleteResult> {
    const objectKey = session.ossObjectKey;
    const logFields = this.buildLogFields(session);
    if (!objectKey || session.totalSize !== BigInt(0) || session.totalChunks !== 0) {
      throw ossUploadFailed(undefined, {
        message: '上传会话分片参数异常，无法完成合并',
        details: { reason: 'session_metadata_invalid' },
      });
    }

    const extension = extractExtension(session.originalName);
    const category = categoryForExtension(extension);
    const mimeType = mimeTypeForExtension(extension);

    const uploader = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { username: true },
    });
    if (!uploader) {
      throw new AppException(ErrorCode.CONFLICT, '上传用户不存在，无法完成保存', 409);
    }

    let putResult: OssPutObjectResult;
    try {
      putResult = await this.ossClient.putObject({
        objectKey,
        body: Buffer.alloc(0),
        contentType: mimeType,
      });
    } catch (error) {
      if (error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED) {
        throw error;
      }
      const info = this.describeOssError(error);
      await this.cleanupZeroByteObject(
        session,
        'completeOssZeroByte',
        startedAt,
        'put_object_failed',
      );
      this.logger.error(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'put_failed',
          retryable: info.retryable,
          ...(info.ossCode ? { ossCode: info.ossCode } : {}),
          ...(info.requestId ? { requestId: info.requestId } : {}),
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        'OSS 0 字节对象写入失败',
      );
      throw this.buildCompleteFailure(session, error, {
        reason: 'put_object_failed',
        retryable: info.retryable,
        message: '写入 OSS 文件对象失败，请稍后重试',
      });
    }
    this.logger.info(
      {
        ...logFields,
        operation: 'completeOssZeroByte',
        outcome: 'object_put',
        contentType: mimeType,
        contentLength: 0,
        ...(putResult.requestId ? { requestId: putResult.requestId } : {}),
        durationMs: Date.now() - startedAt,
      },
      'OSS 0 字节空对象写入完成',
    );

    let head: OssHeadObjectResult | null;
    try {
      head = await this.ossClient.headObject({ objectKey });
    } catch (error) {
      if (error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED) {
        throw error;
      }
      const info = this.describeOssError(error);
      await this.cleanupZeroByteObject(
        session,
        'completeOssZeroByte',
        startedAt,
        'head_object_failed',
      );
      this.logger.error(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'head_failed',
          retryable: info.retryable,
          ...(info.ossCode ? { ossCode: info.ossCode } : {}),
          ...(info.requestId ? { requestId: info.requestId } : {}),
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        'OSS 0 字节对象校验失败',
      );
      throw this.buildCompleteFailure(session, error, {
        reason: 'head_object_failed',
        retryable: info.retryable,
        message: '校验 OSS 文件对象失败，请稍后重试',
      });
    }
    if (!head) {
      await this.cleanupZeroByteObject(session, 'completeOssZeroByte', startedAt, 'object_missing');
      this.logger.error(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'object_missing',
          ...(putResult.requestId ? { requestId: putResult.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 0 字节对象不存在，无法完成',
      );
      throw createStorageError('OSS_COMPLETE_FAILED', {
        message: 'OSS 文件对象校验失败，请稍后重试',
        details: {
          reason: 'object_missing',
          storageType: session.storageType,
          retryable: true,
        },
      });
    }

    if (head.contentLength !== 0) {
      await this.cleanupZeroByteObject(session, 'completeOssZeroByte', startedAt, 'size_mismatch');
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'size_mismatch',
          expectedSize: 0,
          actualSize: head.contentLength,
          ...(head.requestId ? { requestId: head.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 0 字节对象大小校验失败',
      );
      throw new AppException(ErrorCode.FILE_HASH_MISMATCH, '整文件校验失败，请重新上传', 422, {
        reason: 'size',
      });
    }

    this.verifyZeroByteContentType(session, head, mimeType, startedAt);

    const crcResult = this.verifyZeroByteCrc64(session, head, putResult, startedAt);
    if (crcResult === 'mismatch') {
      await this.cleanupZeroByteObject(session, 'completeOssZeroByte', startedAt, 'crc64_mismatch');
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'crc64_mismatch',
          ...(head.requestId ? { requestId: head.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 0 字节对象 CRC64 校验失败',
      );
      throw new AppException(ErrorCode.FILE_HASH_MISMATCH, '整文件校验失败，请重新上传', 422, {
        reason: 'crc64',
      });
    }

    let file: File;
    try {
      file = await persistCompletedFileRecord(this.prisma, session, {
        storageKey: objectKey,
        uploaderUsername: uploader.username,
        extension,
        category,
        mimeType,
        size: 0,
      });
    } catch (error) {
      this.logger.error(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'persist_failed',
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '保存 OSS 0 字节文件记录失败',
      );
      await this.cleanupZeroByteObjectAfterPersistFailure(session, startedAt);
      if (error instanceof AppException) {
        throw error;
      }
      throw createStorageError('OSS_COMPLETE_FAILED', {
        message: '保存 OSS 文件记录失败，请稍后重试',
        details: {
          reason: 'persist_failed',
          storageType: session.storageType,
          retryable: true,
        },
      });
    }

    this.logger.info(
      {
        ...logFields,
        operation: 'completeOssZeroByte',
        outcome: 'completed',
        fileId: file.id.toString(),
        contentType: mimeType,
        ...(head.requestId ? { requestId: head.requestId } : {}),
        durationMs: Date.now() - startedAt,
      },
      'OSS 0 字节文件完成',
    );
    return toUploadCompleteResult(file);
  }

  /** 校验 0 字节对象 Content-Type：不一致或缺失时记录告警，落库 MIME 以扩展名映射为准。 */
  private verifyZeroByteContentType(
    session: UploadSession,
    head: OssHeadObjectResult,
    expectedMimeType: string,
    startedAt: number,
  ): void {
    const expected = normalizeMimeType(expectedMimeType);
    const actual = normalizeMimeType(head.contentType);
    if (actual !== null && actual === expected) {
      return;
    }
    this.logger.warn(
      {
        ...this.buildLogFields(session),
        operation: 'completeOssZeroByte',
        outcome: actual === null ? 'content_type_missing' : 'content_type_mismatch',
        expectedContentType: expectedMimeType,
        ...(head.contentType !== undefined ? { actualContentType: head.contentType } : {}),
        ...(head.requestId ? { requestId: head.requestId } : {}),
        durationMs: Date.now() - startedAt,
      },
      actual === null
        ? 'OSS 0 字节对象缺少 Content-Type，按扩展名记录 MIME'
        : 'OSS 0 字节对象 Content-Type 与预期不一致，按扩展名记录 MIME',
    );
  }

  /**
   * 0 字节对象整文件 CRC64-ECMA 校验：
   * - HeadObject（或 PutObject 响应）返回 x-oss-hash-crc64ecma 且会话记录 fileCrc64 时按
   *   无符号 64 位十进制规范化比较，不一致返回 mismatch；
   * - OSS 未返回或会话无预期值时不误判为失败，记录告警后继续（由 4.5 统一最终校验策略）。
   */
  private verifyZeroByteCrc64(
    session: UploadSession,
    head: OssHeadObjectResult,
    putResult: OssPutObjectResult,
    startedAt: number,
  ): 'match' | 'mismatch' | 'unavailable' {
    const expectedRaw = session.fileCrc64;
    const actualRaw = head.hashCrc64Ecma ?? putResult.hashCrc64Ecma;
    const logFields = this.buildLogFields(session);
    if (expectedRaw === null) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'crc64_skipped',
          reason: 'expected_missing',
          durationMs: Date.now() - startedAt,
        },
        'OSS 0 字节会话缺少 fileCrc64，无法比对 CRC64',
      );
      return 'unavailable';
    }
    if (actualRaw === undefined) {
      this.logger.warn(
        {
          ...logFields,
          operation: 'completeOssZeroByte',
          outcome: 'crc64_skipped',
          reason: 'actual_missing',
          ...(head.requestId ? { requestId: head.requestId } : {}),
          durationMs: Date.now() - startedAt,
        },
        'OSS 未返回 x-oss-hash-crc64ecma，无法比对 CRC64',
      );
      return 'unavailable';
    }
    const expected = canonicalCrc64(expectedRaw);
    const actual = canonicalCrc64(actualRaw);
    return expected !== null && actual !== null && expected === actual ? 'match' : 'mismatch';
  }

  /**
   * 尽力删除 0 字节异常对象（幂等）：失败只记录脱敏告警，不覆盖原始错误；
   * 重试 complete 会以同一对象键重新 PutObject 覆盖或重建空对象。
   */
  private async cleanupZeroByteObject(
    session: UploadSession,
    operation: CompleteLogOperation,
    startedAt: number,
    reason: string,
  ): Promise<void> {
    const objectKey = session.ossObjectKey;
    if (!objectKey) {
      return;
    }
    try {
      await this.ossClient.deleteObject({ objectKey });
      this.logger.info(
        {
          ...this.buildLogFields(session),
          operation,
          outcome: 'cleanup_deleted',
          reason,
          durationMs: Date.now() - startedAt,
        },
        '已清理 OSS 0 字节异常对象',
      );
    } catch (error) {
      const info = this.describeOssError(error);
      this.logger.warn(
        {
          ...this.buildLogFields(session),
          operation,
          outcome: 'cleanup_failed',
          reason,
          retryable: info.retryable,
          ...(info.ossCode ? { ossCode: info.ossCode } : {}),
          ...(info.requestId ? { requestId: info.requestId } : {}),
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '清理 OSS 0 字节异常对象失败，保留会话以便重试',
      );
    }
  }

  /**
   * 落库失败后的清理：若会话已被其他完成请求置为 COMPLETED 且有文件记录，则保留对象；
   * 否则尽力删除本次写入的空对象，保证重试不残留异常对象。
   */
  private async cleanupZeroByteObjectAfterPersistFailure(
    session: UploadSession,
    startedAt: number,
  ): Promise<void> {
    try {
      const latest = await this.prisma.uploadSession.findUnique({
        where: { id: session.id },
        select: { status: true, completedFileId: true },
      });
      if (latest?.status === UploadSessionStatus.COMPLETED && latest.completedFileId !== null) {
        this.logger.warn(
          {
            ...this.buildLogFields(session),
            operation: 'completeOssZeroByte',
            outcome: 'cleanup_skipped_completed',
            durationMs: Date.now() - startedAt,
          },
          '会话已完成，保留 OSS 0 字节对象',
        );
        return;
      }
    } catch (error) {
      this.logger.warn(
        {
          ...this.buildLogFields(session),
          operation: 'completeOssZeroByte',
          outcome: 'cleanup_state_check_failed',
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '检查会话状态失败，仍尝试清理 OSS 0 字节对象',
      );
    }
    await this.cleanupZeroByteObject(session, 'completeOssZeroByte', startedAt, 'persist_failed');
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
