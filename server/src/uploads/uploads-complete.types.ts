import { File, StorageType } from '@prisma/client';
import { FileItem, toFileItem } from '../files/file.types';

/**
 * 上传完成接口返回的文件信息：在现有 FileItem 基础上包含文件存储类型。
 * 不暴露对象键、Bucket、磁盘路径等内部字段；后续 6.1 将 storageType 统一并入 FileItem 时保持结构一致。
 */
export interface UploadCompleteResult extends FileItem {
  storageType: StorageType;
}

export function toUploadCompleteResult(file: File): UploadCompleteResult {
  return {
    ...toFileItem(file),
    storageType: file.storageType,
  };
}
