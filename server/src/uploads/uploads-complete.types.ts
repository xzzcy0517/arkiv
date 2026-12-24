import { File } from '@prisma/client';
import { FileItem, toFileItem } from '../files/file.types';

/**
 * 上传完成接口返回的文件信息：与文件列表/详情共用 FileItem 与 toFileItem（含 storageType）。
 * 不暴露对象键、Bucket、磁盘路径等内部字段。
 */
export type UploadCompleteResult = FileItem;

export function toUploadCompleteResult(file: File): UploadCompleteResult {
  return toFileItem(file);
}
