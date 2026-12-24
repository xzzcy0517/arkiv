import { FileCategory, StorageType } from '@prisma/client';
import { bigIntToId, bigIntToNumber } from '../common/bigint';

/**
 * 对外返回的文件元数据（不含对象键、Bucket、磁盘存储路径等内部字段）。
 * storageType 为创建时固化的存储类型：LOCAL 本地磁盘 / OSS 阿里云 OSS。
 */
export interface FileItem {
  id: string;
  originalName: string;
  extension: string;
  category: FileCategory;
  mimeType: string;
  size: number;
  storageType: StorageType;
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
  storageType: StorageType;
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
    storageType: file.storageType,
    uploaderId: file.uploaderId === null ? null : bigIntToId(file.uploaderId),
    uploaderUsername: file.uploaderUsername,
    uploadedAt: file.uploadedAt.toISOString(),
    createdAt: file.createdAt.toISOString(),
  };
}
