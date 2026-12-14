export type UserRole = 'SUPER_ADMIN' | 'SUB_ADMIN';
export type UserStatus = 'ACTIVE' | 'DISABLED';

export type FileCategory = 'PDF' | 'WORD' | 'EXCEL' | 'PPT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string | null;
  role: UserRole;
}

export interface PublicConfig {
  maxFileSize: number;
  chunkSize: number;
  uploadMaxFiles: number;
  uploadChunkConcurrency: number;
  uploadChunkRetry: number;
  pageSize: number;
}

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

export interface FileListResponse {
  items: FileItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AdminUserItem {
  id: string;
  username: string;
  displayName: string | null;
  status: UserStatus;
  createdAt: string;
}

export interface UploadInitResponse {
  sessionId: string;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  missingChunks: number[];
  status: 'created' | 'resumed';
  expiresAt: string;
}

export interface UploadChunkResult {
  chunkIndex: number;
  size: number;
  checksum: string;
}

export type UploadSessionStatus =
  'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

export interface UploadSessionInfo {
  sessionId: string;
  status: UploadSessionStatus;
  originalName: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  uploadedChunks: number[];
  missingChunks: number[];
  expiresAt: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}
