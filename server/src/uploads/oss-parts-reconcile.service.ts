import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StorageType,
  UploadChunk,
  UploadSession,
  UploadSessionStatus,
} from '@prisma/client';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { normalizeOssError } from '../common/errors/oss-error-normalizer';
import { ossUploadFailed } from '../common/errors/storage-errors';
import { getExpectedChunkSize } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  OSS_MAX_PARTS,
  type OssClient,
  type OssCompletePartInput,
  type OssListPartsResult,
  type OssUploadPart,
} from '../storage/oss/oss-client.types';
import { normalizeOssEtag } from '../storage/oss/oss-protocol';

/** OSS 分片 ETag 规范化后应为分片 MD5（32 位小写十六进制）。 */
const OSS_CHUNK_MD5_PATTERN = /^[0-9a-f]{32}$/;
/** 批量写入/删除分片的批次大小，避免单条 SQL 参数过多。 */
const CREATE_BATCH_SIZE = 500;
const DELETE_BATCH_SIZE = 200;
const RECONCILE_TRANSACTION_TIMEOUT_MS = 30_000;

/**
 * OSS 分片记录在 `upload_chunks.storage_key` 中的占位值。
 * OSS 分片的真实位置由会话 `oss_object_key` 决定，不存本地磁盘路径。
 */
export function buildOssChunkStorageKey(sessionId: string, chunkIndex: number): string {
  return `oss-parts/${sessionId}/${chunkIndex}`;
}

/** 对账所需的上传会话字段（可直接传入 Prisma 查询出的 UploadSession）。 */
export type OssPartReconcileSession = Pick<
  UploadSession,
  'id' | 'totalSize' | 'chunkSize' | 'totalChunks' | 'ossUploadId' | 'ossObjectKey'
>;

export type OssPartReconcileStatus = 'ok' | 'no_such_upload' | 'error' | 'session_changed';

export interface OssPartReconcileErrorInfo {
  code: ErrorCode;
  /** 脱敏后的中文错误提示（可能附带 OSS 错误码/RequestId） */
  message: string;
  ossCode?: string;
  requestId?: string;
  retryable: boolean;
}

export interface OssPartReconcileOptions {
  /**
   * 允许写回分片记录的上传会话状态，默认仅 ACTIVE。
   * 完成合并前（4.2）可在事务内将状态切到 MERGING 后显式传入 [MERGING]。
   */
  allowedStatuses?: readonly UploadSessionStatus[];
}

/**
 * OSS ListParts 对账结果：
 * - `status === 'ok'` 时，`uploadedChunks`/`missingChunks`/`corruptedChunks` 可直接使用；
 * - `status === 'no_such_upload'` 表示 OSS 上传任务已不存在（NoSuchUpload）；
 * - `status === 'error'` 表示访问 OSS 失败（网络/超时/5xx 等可重试，或权限等不可重试错误）；
 * - `status === 'session_changed'` 表示网络请求期间会话被取消/完成、状态不允许对账或
 *   uploadId/objectKey/分片参数已变化，已放弃写回（error.code 为 CONFLICT）。
 * - 失败时（no_such_upload/error/session_changed）分片数组固定为空，调用方必须先判断 status/标记，
 *   不得把空数组当作“全部完成”或“全部缺失”，且此时不会修改数据库分片记录。
 */
export interface OssPartReconcileResult {
  status: OssPartReconcileStatus;
  /** 已确认完成的分片（0 起始 chunkIndex，升序） */
  uploadedChunks: number[];
  /** 缺失或损坏、需要客户端补传的分片（0 起始 chunkIndex，升序） */
  missingChunks: number[];
  /** 缺失分片中属于“已存在但大小/ETag/校验不一致或非法”的损坏分片（0 起始） */
  corruptedChunks: number[];
  /** OSS 是否返回 NoSuchUpload（上传任务已失效） */
  noSuchUpload: boolean;
  /** 是否为可重试的 OSS/网络错误（超时、网络中断、5xx、限流等） */
  retryableError: boolean;
  /** OSS 返回但无法归入 1..totalChunks 的分片编号（越界或重复），供完整性核对 */
  unexpectedPartNumbers: number[];
  /**
   * 通过核对的已上传分片（按 partNumber 升序、1 起始，ETag 为 ListParts 原始值，保留引号/大小写），
   * 供 4.3 CompleteMultipartUpload 直接使用服务端从 ListParts 得到的 PartNumber/ETag，不信任客户端上报值。
   */
  verifiedParts: OssCompletePartInput[];
  error?: OssPartReconcileErrorInfo;
}

interface ChunkFields {
  chunkSize: number;
  checksum: string;
  etag: string;
}

interface ChunkCreateFields extends ChunkFields {
  storageKey: string;
}

function emptyResult(
  status: Exclude<OssPartReconcileStatus, 'ok'>,
  flags: { noSuchUpload: boolean; retryableError: boolean },
  error?: OssPartReconcileErrorInfo,
): OssPartReconcileResult {
  return {
    status,
    uploadedChunks: [],
    missingChunks: [],
    corruptedChunks: [],
    noSuchUpload: flags.noSuchUpload,
    retryableError: flags.retryableError,
    unexpectedPartNumbers: [],
    verifiedParts: [],
    ...(error ? { error } : {}),
  };
}

function buildErrorInfo(error: unknown): OssPartReconcileErrorInfo {
  const info = getOssClientErrorInfo(error);
  if (info) {
    return {
      code: ErrorCode.OSS_UPLOAD_FAILED,
      message: error instanceof Error ? error.message : '访问 OSS 服务失败，请稍后重试',
      ...(info.ossCode ? { ossCode: info.ossCode } : {}),
      ...(info.requestId ? { requestId: info.requestId } : {}),
      retryable: info.retryable,
    };
  }
  const base = ossUploadFailed(error);
  const normalized = normalizeOssError(error);
  return {
    code: ErrorCode.OSS_UPLOAD_FAILED,
    message: base.message,
    ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
    ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
    retryable: normalized.retryable,
  };
}

@Injectable()
export class OssPartsReconcileService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectOssClient() private readonly ossClient: OssClient,
  ) {}

  /**
   * 以 OSS ListParts 为字节事实来源，对账会话分片并同步更新 `upload_chunks`：
   * - OSS 存在且大小等于预期分片大小、ETag 规范化后为合法 MD5：视为已完成；
   *   DB 缺失则补写 size/checksum/etag/storageKey；DB 已有合法记录时按需规范化 checksum/etag；
   * - OSS 不存在/分片大小或 ETag 非法/重复、或 DB 记录与 OSS 的 size/ETag/checksum 不一致：
   *   判为缺失/损坏，清除失效的 DB 记录（不写入脏数据，便于 3.9 补传后重新上报）；
   * - NoSuchUpload、网络/OSS 失败以及会话状态/uploadId 在请求期间变化时不修改数据库记录，
   *   返回明确分类供调用方处理。
   *
   * `listParts` 使用 0.4 OSS 客户端接口，由客户端内部按 PartNumberMarker 翻页取完全部分片
   * （单页最多 1000、总数最多 10000），本服务不重复实现 OSS 协议细节。
   */
  async reconcile(
    session: OssPartReconcileSession,
    options: OssPartReconcileOptions = {},
  ): Promise<OssPartReconcileResult> {
    const totalChunks = session.totalChunks;
    if (totalChunks === 0) {
      return {
        status: 'ok',
        uploadedChunks: [],
        missingChunks: [],
        corruptedChunks: [],
        noSuchUpload: false,
        retryableError: false,
        unexpectedPartNumbers: [],
        verifiedParts: [],
      };
    }
    if (!Number.isInteger(totalChunks) || totalChunks < 0 || totalChunks > OSS_MAX_PARTS) {
      throw new RangeError(`分片总数不合法：${totalChunks}`);
    }
    if (!Number.isSafeInteger(session.chunkSize) || session.chunkSize <= 0) {
      throw new RangeError('分片大小不合法');
    }
    const totalSize = Number(session.totalSize);
    if (
      !Number.isSafeInteger(totalSize) ||
      totalSize < 0 ||
      BigInt(totalSize) !== session.totalSize
    ) {
      throw new RangeError('文件大小不合法或超出安全整数范围');
    }

    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    if (!uploadId || !objectKey) {
      return emptyResult(
        'error',
        { noSuchUpload: false, retryableError: false },
        {
          code: ErrorCode.OSS_UPLOAD_FAILED,
          message: '上传会话缺少 OSS 分片上传信息，无法对账',
          retryable: false,
        },
      );
    }

    let listed: OssListPartsResult;
    try {
      listed = await this.ossClient.listParts({ objectKey, uploadId });
    } catch (error) {
      // 配置类错误保持原语义（如 STORAGE_NOT_CONFIGURED 503），不误归类为 OSS 网络错误。
      if (error instanceof AppException && error.code === ErrorCode.STORAGE_NOT_CONFIGURED) {
        throw error;
      }
      const errorInfo = buildErrorInfo(error);
      if (isOssNoSuchUploadError(error)) {
        return emptyResult(
          'no_such_upload',
          { noSuchUpload: true, retryableError: false },
          { ...errorInfo, retryable: false },
        );
      }
      return emptyResult(
        'error',
        { noSuchUpload: false, retryableError: errorInfo.retryable },
        errorInfo,
      );
    }

    const parts = Array.isArray(listed.parts) ? listed.parts : [];
    const partsByNumber = new Map<number, OssUploadPart>();
    const duplicatePartNumbers = new Set<number>();
    const unexpectedPartNumbers = new Set<number>();
    const seenPartNumbers = new Set<number>();

    for (const part of parts) {
      const partNumber = part.partNumber;
      if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > totalChunks) {
        if (Number.isFinite(partNumber)) {
          unexpectedPartNumbers.add(partNumber);
        }
        continue;
      }
      if (seenPartNumbers.has(partNumber)) {
        duplicatePartNumbers.add(partNumber);
        partsByNumber.delete(partNumber);
        unexpectedPartNumbers.add(partNumber);
        continue;
      }
      seenPartNumbers.add(partNumber);
      partsByNumber.set(partNumber, part);
    }

    const allowedStatuses = new Set<UploadSessionStatus>(
      options.allowedStatuses ?? [UploadSessionStatus.ACTIVE],
    );
    const outcome = await this.prisma.$transaction(
      async (
        tx,
      ): Promise<
        | { kind: 'session_changed' }
        | {
            kind: 'ok';
            uploadedChunks: number[];
            missingChunks: number[];
            corruptedChunks: number[];
            verifiedParts: OssCompletePartInput[];
          }
      > => {
        // 串行化同一会话的对账写入（行锁仅在短事务内持有，网络 ListParts 已完成）。
        await tx.$queryRaw`SELECT id FROM upload_sessions WHERE id = ${session.id} FOR UPDATE`;
        // 加锁后复核会话：期间若被取消/完成/合并，或 uploadId/objectKey/分片参数已变化，
        // 放弃写入避免向已结束或已切换上传任务的会话补写分片记录。
        const currentSession = await tx.uploadSession.findUnique({
          where: { id: session.id },
        });
        const sessionUnchanged =
          currentSession !== null &&
          currentSession.storageType === StorageType.OSS &&
          allowedStatuses.has(currentSession.status) &&
          currentSession.ossUploadId === uploadId &&
          currentSession.ossObjectKey === objectKey &&
          currentSession.totalSize === session.totalSize &&
          currentSession.chunkSize === session.chunkSize &&
          currentSession.totalChunks === totalChunks;
        if (!sessionUnchanged) {
          return { kind: 'session_changed' };
        }

        const records = await tx.uploadChunk.findMany({ where: { sessionId: session.id } });
        const recordByIndex = new Map<number, UploadChunk>();
        const staleRecords: UploadChunk[] = [];
        for (const record of records) {
          if (record.chunkIndex < 0 || record.chunkIndex >= totalChunks) {
            staleRecords.push(record);
            continue;
          }
          if (recordByIndex.has(record.chunkIndex)) {
            staleRecords.push(record);
            continue;
          }
          recordByIndex.set(record.chunkIndex, record);
        }

        const uploadedChunks: number[] = [];
        const missingChunks: number[] = [];
        const corruptedChunks: number[] = [];
        const verifiedParts: OssCompletePartInput[] = [];
        const toCreate: Prisma.UploadChunkCreateManyInput[] = [];
        const toUpdate: Array<{ record: UploadChunk; fields: ChunkFields }> = [];

        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
          const partNumber = chunkIndex + 1;
          const expectedSize = getExpectedChunkSize(
            chunkIndex,
            totalChunks,
            totalSize,
            session.chunkSize,
          );
          const record = recordByIndex.get(chunkIndex);

          if (duplicatePartNumbers.has(partNumber)) {
            missingChunks.push(chunkIndex);
            corruptedChunks.push(chunkIndex);
            if (record) staleRecords.push(record);
            continue;
          }

          const part = partsByNumber.get(partNumber);
          if (!part) {
            // OSS 上不存在该分片：判为缺失；DB 中的旧记录已失效，清理以便补传后重新上报。
            missingChunks.push(chunkIndex);
            if (record) staleRecords.push(record);
            continue;
          }

          const normalizedEtag = typeof part.etag === 'string' ? normalizeOssEtag(part.etag) : '';
          const partValid =
            Number.isInteger(part.size) &&
            part.size === expectedSize &&
            OSS_CHUNK_MD5_PATTERN.test(normalizedEtag);

          if (!partValid) {
            // OSS 上的分片大小/ETag 不合法：不信任也不写入数据库，清理旧记录供客户端补传。
            missingChunks.push(chunkIndex);
            corruptedChunks.push(chunkIndex);
            if (record) staleRecords.push(record);
            continue;
          }

          const fields: ChunkFields = {
            chunkSize: expectedSize,
            checksum: normalizedEtag,
            etag: normalizedEtag,
          };

          if (!record) {
            // OSS 已有合法分片但 DB 缺失：补写分片记录（storage_key 使用 OSS 占位值）。
            const createFields: ChunkCreateFields = {
              ...fields,
              storageKey: buildOssChunkStorageKey(session.id, chunkIndex),
            };
            toCreate.push({ sessionId: session.id, chunkIndex, ...createFields });
            uploadedChunks.push(chunkIndex);
            verifiedParts.push({ partNumber, etag: part.etag.trim() });
            continue;
          }

          const recordEtagNormalized = record.etag === null ? null : normalizeOssEtag(record.etag);
          const recordChecksumNormalized = record.checksum.trim().toLowerCase();
          const recordValid =
            record.chunkSize === expectedSize &&
            recordChecksumNormalized === normalizedEtag &&
            (recordEtagNormalized === null || recordEtagNormalized === normalizedEtag);

          if (!recordValid) {
            // DB 记录与 OSS 事实不一致：视为损坏并要求重传；清除失效记录（不覆盖为 OSS 元数据，
            // 不写入脏数据），避免后续 3.9 补传上报因旧记录冲突而被拒绝。
            missingChunks.push(chunkIndex);
            corruptedChunks.push(chunkIndex);
            staleRecords.push(record);
            continue;
          }

          uploadedChunks.push(chunkIndex);
          verifiedParts.push({ partNumber, etag: part.etag.trim() });
          if (
            record.chunkSize !== fields.chunkSize ||
            record.checksum !== fields.checksum ||
            record.etag !== fields.etag
          ) {
            // 仅在语义一致时做规范化回写（如补齐/规范化 checksum 与 ETag），不改动已有 storage_key。
            toUpdate.push({ record, fields });
          }
        }

        // 清理已确认失效的 DB 分片记录（条件删除避免覆盖并发写入的新记录）。
        for (let offset = 0; offset < staleRecords.length; offset += DELETE_BATCH_SIZE) {
          const batch = staleRecords.slice(offset, offset + DELETE_BATCH_SIZE);
          await tx.uploadChunk.deleteMany({
            where: {
              OR: batch.map((row) => ({
                id: row.id,
                chunkSize: row.chunkSize,
                checksum: row.checksum,
                etag: row.etag,
              })),
            },
          });
        }

        // 规范化回写（条件更新保证并发上报时不覆盖已变化的值）。
        for (const { record, fields } of toUpdate) {
          await tx.uploadChunk.updateMany({
            where: {
              id: record.id,
              chunkSize: record.chunkSize,
              checksum: record.checksum,
              etag: record.etag,
            },
            data: fields,
          });
        }

        // 补写 DB 缺失记录：依赖 (session_id, chunk_index) 唯一约束 + skipDuplicates 保证幂等并发安全。
        for (let offset = 0; offset < toCreate.length; offset += CREATE_BATCH_SIZE) {
          const batch = toCreate.slice(offset, offset + CREATE_BATCH_SIZE);
          await tx.uploadChunk.createMany({ data: batch, skipDuplicates: true });
        }

        return { kind: 'ok', uploadedChunks, missingChunks, corruptedChunks, verifiedParts };
      },
      { timeout: RECONCILE_TRANSACTION_TIMEOUT_MS, maxWait: 5_000 },
    );

    if (outcome.kind === 'session_changed') {
      return emptyResult(
        'session_changed',
        { noSuchUpload: false, retryableError: false },
        {
          code: ErrorCode.CONFLICT,
          message: '上传会话状态或 OSS 上传任务已变更，已放弃分片对账写回',
          retryable: false,
        },
      );
    }

    return {
      status: 'ok',
      uploadedChunks: outcome.uploadedChunks,
      missingChunks: outcome.missingChunks,
      corruptedChunks: outcome.corruptedChunks,
      noSuchUpload: false,
      retryableError: false,
      unexpectedPartNumbers: [...unexpectedPartNumbers].sort((left, right) => left - right),
      verifiedParts: outcome.verifiedParts,
    };
  }
}
