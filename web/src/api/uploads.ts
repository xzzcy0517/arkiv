import type { AxiosRequestConfig } from 'axios';
import type { FileItem, UploadChunkResult, UploadInitResponse, UploadSessionInfo } from '../types';
import { del, get, http, post } from './http';

export interface InitUploadPayload {
  fileName: string;
  totalSize: number;
  fingerprint: string;
  fileHash: string;
}

export interface UploadRequestOptions {
  signal?: AbortSignal;
}

function uploadConfig(options?: UploadRequestOptions): AxiosRequestConfig {
  return {
    skipErrorToast: true,
    signal: options?.signal,
  };
}

export function initUpload(
  payload: InitUploadPayload,
  options?: UploadRequestOptions,
): Promise<UploadInitResponse> {
  return post<UploadInitResponse>('/uploads/init', payload, uploadConfig(options));
}

export function getUploadSession(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<UploadSessionInfo> {
  return get<UploadSessionInfo>(`/uploads/${encodeURIComponent(sessionId)}`, uploadConfig(options));
}

export async function putUploadChunk(
  sessionId: string,
  chunkIndex: number,
  blob: Blob,
  checksum: string,
  options?: UploadRequestOptions,
): Promise<UploadChunkResult> {
  const response = await http.put<UploadChunkResult>(
    `/uploads/${encodeURIComponent(sessionId)}/chunks/${chunkIndex}`,
    blob,
    {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Chunk-MD5': checksum,
      },
      timeout: 0,
      ...uploadConfig(options),
    },
  );
  return response.data;
}

export function completeUpload(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<FileItem> {
  return post<FileItem>(`/uploads/${encodeURIComponent(sessionId)}/complete`, undefined, {
    ...uploadConfig(options),
    timeout: 0,
  });
}

export async function cancelUpload(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<void> {
  await del<void>(`/uploads/${encodeURIComponent(sessionId)}`, uploadConfig(options));
}
