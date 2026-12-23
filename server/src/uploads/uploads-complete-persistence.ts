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
const MAX_MERGE_NAME_CONFLICTS = 10;
/** 单个事务内寻找可用文件名时的最大候选数量。 */
const MAX_NAME_ATTEMPTS = 1000;

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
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
 * 上传完成落库事务（本地合并与 OSS 0 字节完成共用，后续 4.6 合并落库复用）：
 * - 同一数据库事务内锁会话行并确认仍为 MERGING，创建 files 记录（沿用同名自动重命名
 *   `报告(1).pdf` 与唯一约束 P2002 有限重试），更新会话 COMPLETED/completedFileId 并清理分片记录；
 * - 提交前文件不在 files 表中可见；任一步失败事务整体回滚；
 * - storageType 固化自会话，storageKey 由调用方提供（不暴露给接口响应）。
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
            throw new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，无法完成合并', 409);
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
            throw new AppException(ErrorCode.CONFLICT, '同名文件数量过多，无法保存', 409);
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
      if (isUniqueConstraintError(error)) {
        continue;
      }
      throw error;
    }
  }
  throw new AppException(ErrorCode.CONFLICT, '同名文件过多，请稍后重试', 409);
}
