import type { AxiosRequestConfig } from 'axios';
import type {
  FileItem,
  UploadChunkResult,
  UploadCredentialsResponse,
  UploadInitResponse,
  UploadPartReportPayload,
  UploadPartReportResult,
  UploadSessionInfo,
} from '../types';
import { del, get, http, post, put } from './http';

export interface InitUploadPayload {
  fileName: string;
  totalSize: number;
  fingerprint: string;
  fileHash: string;
  /** 整文件 CRC64-ECMA 十进制字符串；本地可省略，OSS 会话必填（由服务端校验）。 */
  fileCrc64?: string;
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

function sessionPath(sessionId: string): string {
  return `/uploads/${encodeURIComponent(sessionId)}`;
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
  return get<UploadSessionInfo>(sessionPath(sessionId), uploadConfig(options));
}

export async function putUploadChunk(
  sessionId: string,
  chunkIndex: number,
  blob: Blob,
  checksum: string,
  options?: UploadRequestOptions,
): Promise<UploadChunkResult> {
  const response = await http.put<UploadChunkResult>(
    `${sessionPath(sessionId)}/chunks/${chunkIndex}`,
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

/**
 * 上报浏览器已直传到 OSS 的分片信息（仅 OSS 会话）。
 * 请求体仅包含 `{ size, checksum, etag }`；上报失败不影响已上传到 OSS 的分片字节，
 * 后续续传/完成由服务端 ListParts 对账恢复。
 */
export function reportUploadPart(
  sessionId: string,
  chunkIndex: number,
  payload: UploadPartReportPayload,
  options?: UploadRequestOptions,
): Promise<UploadPartReportResult> {
  return put<UploadPartReportResult>(
    `${sessionPath(sessionId)}/parts/${chunkIndex}`,
    payload,
    uploadConfig(options),
  );
}

/**
 * 为 OSS 上传会话续期临时凭证（仅 OSS ACTIVE 未过期会话）。
 * 响应为顶层结构 `{ storageType, uploadId, objectKey, bucket, customDomain, credentials, expiresAt }`，
 * 不返回新 uploadId、不改变对象键、不延长会话过期时间；临时凭证仅保存在内存中。
 */
export function refreshUploadCredentials(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<UploadCredentialsResponse> {
  return post<UploadCredentialsResponse>(
    `${sessionPath(sessionId)}/credentials`,
    undefined,
    uploadConfig(options),
  );
}

export function completeUpload(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<FileItem> {
  return post<FileItem>(`${sessionPath(sessionId)}/complete`, undefined, {
    ...uploadConfig(options),
    timeout: 0,
  });
}

export async function cancelUpload(
  sessionId: string,
  options?: UploadRequestOptions,
): Promise<void> {
  await del<void>(sessionPath(sessionId), uploadConfig(options));
}
