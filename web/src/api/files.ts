import type {
  FileCategory,
  FileItem,
  FileListResponse,
  FileSignedUrlPurpose,
  FileSignedUrlResponse,
  StorageType,
} from '../types';
import { del, get } from './http';

export interface ListFilesParams {
  keyword?: string;
  category?: FileCategory;
  storageType?: StorageType;
  cursor?: string;
  pageSize?: number;
}

export function listFiles(params: ListFilesParams = {}): Promise<FileListResponse> {
  const query: Record<string, string | number> = {};
  if (params.keyword && params.keyword.trim()) {
    query.keyword = params.keyword.trim();
  }
  if (params.category) {
    query.category = params.category;
  }
  if (params.storageType) {
    query.storageType = params.storageType;
  }
  if (params.cursor) {
    query.cursor = params.cursor;
  }
  if (params.pageSize !== undefined) {
    query.pageSize = params.pageSize;
  }
  return get<FileListResponse>('/files', { params: query });
}

export function getFile(id: string): Promise<FileItem> {
  return get<FileItem>(`/files/${encodeURIComponent(id)}`);
}

export function deleteFile(id: string): Promise<void> {
  return del<void>(`/files/${encodeURIComponent(id)}`);
}

export function getFileContentUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/content`;
}

/**
 * 获取 OSS 文件的短期签名地址（仅 OSS 文件；本地文件继续使用 /content）。
 * 预览组件自行展示失败与重试状态，因此跳过全局错误 Toast，但仍保留 401 统一处理；
 * 每次调用都会重新向服务端申请地址，不复用可能已过期的旧地址。
 */
export function getFileSignedUrl(
  id: string,
  purpose: FileSignedUrlPurpose = 'preview',
): Promise<FileSignedUrlResponse> {
  return get<FileSignedUrlResponse>(`/files/${encodeURIComponent(id)}/signed-url`, {
    params: { purpose },
    skipErrorToast: true,
  });
}

export function getFileDownloadUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/download`;
}
