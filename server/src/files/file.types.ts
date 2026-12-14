import { FileCategory } from '@prisma/client';
import { bigIntToId, bigIntToNumber } from '../common/bigint';

/** 对外返回的文件元数据（不含磁盘存储路径）。 */
export interface FileItem {
  id: string;
  originalName: string;
  extension: string;
  category: FileCategory;
  mimeType: string;
  size: number;
  uploaderId: string | null;
  uploaderUsername: string;
  uploadedAt: string;
  createdAt: string;
}

export function toFileItem(file: {
  id: bigint;
  originalName: string;
  extension: string;
  category: FileCategory;
  mimeType: string;
  size: bigint;
  uploaderId: bigint | null;
  uploaderUsername: string;
  uploadedAt: Date;
  createdAt: Date;
}): FileItem {
  return {
    id: bigIntToId(file.id),
    originalName: file.originalName,
    extension: file.extension,
    category: file.category,
    mimeType: file.mimeType,
    size: bigIntToNumber(file.size),
    uploaderId: file.uploaderId === null ? null : bigIntToId(file.uploaderId),
    uploaderUsername: file.uploaderUsername,
    uploadedAt: file.uploadedAt.toISOString(),
    createdAt: file.createdAt.toISOString(),
  };
}
