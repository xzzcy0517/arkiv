export interface HashFileRequest {
  type: 'hash-file';
  id: number;
  file: File;
}

export interface HashMd5Request {
  type: 'hash-md5';
  id: number;
  blob: Blob;
}

export interface HashCancelRequest {
  type: 'cancel';
  id: number;
}

export type HashWorkerRequest = HashFileRequest | HashMd5Request | HashCancelRequest;

export interface HashProgressResponse {
  type: 'progress';
  id: number;
  loaded: number;
  total: number;
}

export interface HashFileResponse {
  type: 'file-hash';
  id: number;
  fileHash: string;
  fingerprint: string;
  /** 整文件 CRC64-ECMA 无符号 64 位十进制字符串，不得为空或带前导零。 */
  fileCrc64: string;
}

export interface HashMd5Response {
  type: 'md5';
  id: number;
  checksum: string;
}

export interface HashCancelledResponse {
  type: 'cancelled';
  id: number;
}

export interface HashErrorResponse {
  type: 'error';
  id: number;
  message: string;
}

export type HashWorkerResponse =
  | HashProgressResponse
  | HashFileResponse
  | HashMd5Response
  | HashCancelledResponse
  | HashErrorResponse;
