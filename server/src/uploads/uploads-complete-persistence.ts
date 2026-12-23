import { File, FileCategory, Prisma, UploadSession, UploadSessionStatus } from '@prisma/client';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import {
  categoryForExtension,
  dedupeFileName,
  extractExtension,
  mimeTypeForExtension,
} from '../files/file-utils';
import type { PrismaService } from '../prisma/prisma.service';

/** 同名唯一约束冲突时的事务重试次数（与并发完成同名文件的既有行为一致）。 */
export const MAX_MERGE_NAME_CONFLICTS = 10;
/** 单个事务内寻找可用文件名时的最大候选数量。 */
const MAX_NAME_ATTEMPTS = 1000;

/** 落库事务失败的结构化原因（供调用方区分可重试同名冲突、状态变化与存储键冲突）。 */
export const PERSIST_SESSION_CHANGED_REASON = 'session_changed';
export const PERSIST_NAME_CONFLICT_REASON = 'name_conflict_exhausted';
export const PERSIST_STORAGE_KEY_CONFLICT_REASON = 'storage_key_conflict';

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function uniqueConstraintTarget(error: Prisma.PrismaClientKnownRequestError): string {
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.map(String).join(',').toLowerCase();
  }
  return typeof target === 'string' ? target.toLowerCase() : '';
}

/**
 * 是否为文件名唯一约束冲突：meta.target 缺失时保守按同名冲突处理（继续有限重试），
 * 明确指向 storage_key 时由调用方按存储键冲突立即失败。
 */
function isOriginalNameUniqueConflict(error: unknown): boolean {
  if (!isUniqueConstraintError(error)) {
    return false;
  }
  const target = uniqueConstraintTarget(error);
  if (!target) {
    return true;
  }
  return target.includes('original_name') || target.includes('originalname');
}

function isStorageKeyUniqueConflict(error: unknown): boolean {
  if (!isUniqueConstraintError(error)) {
    return false;
  }
  const target = uniqueConstraintTarget(error);
  return target.includes('storage_key') || target.includes('storagekey');
}

export interface PersistCompletedFileOptions {
  /** 最终落库的存储键：本地为最终磁盘键，OSS 为会话固化的对象键。 */
  storageKey: string;
  uploaderUsername: string;
  /** 文件字节数；缺省使用 session.totalSize（0 字节 OSS 固定为 0）。 */
  size?: number;
  extension?: string;
  category?: FileCategory;
  mimeType?: string;
}

/**
 * 上传完成落库事务（本地合并、OSS 0 字节与 OSS 合并落库共用）：
 * - 同一数据库事务内以 `SELECT ... FOR UPDATE` 锁会话行并确认仍为 MERGING，创建 files 记录
 *   （storageType 固化自会话、storageKey 由调用方提供、上传人快照/指纹/SHA-256 来自会话与用户），
 *   沿用同名自动重命名 `报告(1).pdf` 与唯一约束 P2002 有限重试，更新会话 COMPLETED/
 *   completedFileId 并在同一事务内清理分片记录；
 * - 提交前文件不在 files 表中可见；任一步失败事务整体回滚，不产生半成品记录；
 * - 并发同名由数据库原名为唯一约束兜底：P2002（原名列）触发整事务有限重试，每次重试重新
 *   查找当前最小可用名称；storage_key 唯一冲突不重试并暴露明确原因，避免反复覆盖错误；
 * - 会话状态已变化/同名候选耗尽/存储键冲突通过 details.reason 区分，便于调用方决定保留或
 *   清理已合并对象及回退会话状态。
 */
export async function persistCompletedFileRecord(
  prisma: PrismaService,
  session: UploadSession,
  options: PersistCompletedFileOptions,
): Promise<File> {
  const extension = options.extension ?? extractExtension(session.originalName);
  const category = options.category ?? categoryForExtension(extension);
  const mimeType = options.mimeType ?? mimeTypeForExtension(extension);
  const totalSize = options.size ?? Number(session.totalSize);

  for (let attempt = 0; attempt < MAX_MERGE_NAME_CONFLICTS; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM upload_sessions WHERE id = ${session.id} FOR UPDATE`;
          const current = await tx.uploadSession.findUnique({ where: { id: session.id } });
          if (!current || current.status !== UploadSessionStatus.MERGING) {
            throw new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，无法完成合并', 409, {
              reason: PERSIST_SESSION_CHANGED_REASON,
            });
          }

          let candidate: string | undefined;
          for (let index = 0; index < MAX_NAME_ATTEMPTS; index += 1) {
            const name = dedupeFileName(session.originalName, index);
            const existing = await tx.file.findUnique({
              where: { originalName: name },
              select: { id: true },
            });
            if (!existing) {
              candidate = name;
              break;
            }
          }
          if (!candidate) {
            throw new AppException(ErrorCode.CONFLICT, '同名文件数量过多，无法保存', 409, {
              reason: PERSIST_NAME_CONFLICT_REASON,
              retryable: true,
            });
          }

          const created = await tx.file.create({
            data: {
              originalName: candidate,
              storageType: session.storageType,
              storageKey: options.storageKey,
              extension,
              category,
              mimeType,
              size: BigInt(totalSize),
              fingerprint: session.fingerprint,
              fileHash: session.fileHash,
              uploaderId: session.userId,
              uploaderUsername: options.uploaderUsername,
            },
          });
          await tx.uploadSession.update({
            where: { id: session.id },
            data: {
              status: UploadSessionStatus.COMPLETED,
              completedFileId: created.id,
            },
          });
          await tx.uploadChunk.deleteMany({ where: { sessionId: session.id } });
          return created;
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (error) {
      if (isStorageKeyUniqueConflict(error)) {
        throw new AppException(ErrorCode.CONFLICT, '文件存储键冲突，无法保存文件', 409, {
          reason: PERSIST_STORAGE_KEY_CONFLICT_REASON,
          retryable: false,
        });
      }
      if (isOriginalNameUniqueConflict(error)) {
        continue;
      }
      throw error;
    }
  }
  throw new AppException(ErrorCode.CONFLICT, '同名文件过多，请稍后重试', 409, {
    reason: PERSIST_NAME_CONFLICT_REASON,
    retryable: true,
  });
}
