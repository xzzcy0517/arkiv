import type { FileCategory, FileItem, FileListResponse, StorageType } from '../types';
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

export function getFileDownloadUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/download`;
}
