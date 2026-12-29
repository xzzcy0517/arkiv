export type UserRole = 'SUPER_ADMIN' | 'SUB_ADMIN';
export type UserStatus = 'ACTIVE' | 'DISABLED';

export type FileCategory = 'PDF' | 'WORD' | 'EXCEL' | 'PPT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER';

/** 文件与上传会话的存储后端类型（创建时固化，不随系统模式切换改变）。 */
export type StorageType = 'LOCAL' | 'OSS';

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
  storageType: StorageType;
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

/** 文件签名地址用途：预览直连或附件下载。 */
export type FileSignedUrlPurpose = 'preview' | 'download';

/** `GET /api/files/:id/signed-url` 响应（仅 OSS 文件；响应 no-store）。 */
export interface FileSignedUrlResponse {
  url: string;
  expiresAt: string;
  storageType: StorageType;
}

export interface AdminUserItem {
  id: string;
  username: string;
  displayName: string | null;
  status: UserStatus;
  createdAt: string;
}

/**
 * OSS 临时凭证（STS AssumeRole 返回，仅短期有效）。
 * 仅用于浏览器直传 OSS 请求签名，不是永久 AccessKey；
 * 禁止持久化到 localStorage/sessionStorage 等长期存储，也不得出现在日志中。
 */
export interface UploadOssCredentials {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  /** 临时凭证过期时间（ISO 8601 UTC）。 */
  expiration: string;
}

/** `POST /api/uploads/init` 响应中的 OSS 直传参数（仅 storageType=OSS 时返回）。 */
export interface UploadInitOssInfo {
  /** 0 字节 OSS 会话不创建分片上传任务，uploadId 为 null。 */
  uploadId: string | null;
  objectKey: string;
  /** 会话的 OSS Bucket 快照；浏览器 V1 签名 CanonicalizedResource 需要，非密钥。 */
  bucket: string;
  /** 浏览器直传使用的 HTTPS 自定义域名（不使用 Bucket 默认域名）。 */
  customDomain: string;
  chunkSize: number;
  totalChunks: number;
  credentials: UploadOssCredentials;
}

export interface UploadInitResponse {
  sessionId: string;
  storageType: StorageType;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  missingChunks: number[];
  status: 'created' | 'resumed';
  expiresAt: string;
  /** 仅 storageType=OSS 时返回；LOCAL 会话不包含该字段。 */
  oss?: UploadInitOssInfo;
}

export interface UploadChunkResult {
  chunkIndex: number;
  size: number;
  checksum: string;
}

/** 浏览器直传 OSS 分片成功后，上报给服务端的分片信息（仅 OSS 会话）。 */
export interface UploadPartReportPayload {
  size: number;
  /** 分片 MD5（32 位十六进制）。 */
  checksum: string;
  /** OSS 返回的 ETag（去引号后 32 位十六进制）。 */
  etag: string;
}

/** `PUT /api/uploads/:sessionId/parts/:index` 响应（服务端归一化后的分片信息）。 */
export interface UploadPartReportResult {
  chunkIndex: number;
  size: number;
  checksum: string;
  etag: string;
}

/**
 * `POST /api/uploads/:sessionId/credentials` 临时凭证续期响应。
 * 与后端续期响应顶层结构对齐：同一 uploadId/objectKey/bucket/customDomain + 新的短期凭证；
 * expiresAt 为上传会话过期时间（续期不延长会话）。不得持久化到长期存储。
 */
export interface UploadCredentialsResponse {
  storageType: StorageType;
  uploadId: string | null;
  objectKey: string;
  /** 会话的 OSS Bucket 快照；浏览器 V1 签名 CanonicalizedResource 需要，非密钥。 */
  bucket: string;
  customDomain: string;
  credentials: UploadOssCredentials;
  /** 上传会话过期时间（ISO 8601 UTC），续期前后保持不变。 */
  expiresAt: string;
}

export type UploadSessionStatus =
  'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

export interface UploadSessionInfo {
  sessionId: string;
  storageType: StorageType;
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

// ===== 系统存储设置 =====

/** 系统当前上传目标存储模式；未配置过设置时服务端默认 LOCAL。 */
export type StorageMode = StorageType;

/** OSS 模式必填环境变量名（仅变量名，不包含任何配置值或密钥值）。 */
export type OssRequiredVariable =
  | 'OSS_REGION'
  | 'OSS_BUCKET'
  | 'OSS_ENDPOINT'
  | 'OSS_CUSTOM_DOMAIN'
  | 'OSS_ACCESS_KEY_ID'
  | 'OSS_ACCESS_KEY_SECRET'
  | 'OSS_ROLE_ARN';

/** 可能出现在 OSS 配置问题中的变量名。 */
export type OssVariableName =
  | OssRequiredVariable
  | 'OSS_INTERNAL_ENDPOINT'
  | 'OSS_USE_INTERNAL_ENDPOINT'
  | 'OSS_UPLOAD_PREFIX'
  | 'OSS_STS_DURATION_SECONDS'
  | 'OSS_SIGNED_URL_TTL_SECONDS'
  | 'OSS_CDN_DOMAIN';

export interface OssConfigIssue {
  variable: OssVariableName;
  /** 规则说明，不包含配置值。 */
  rule: string;
}

/** 服务端调用 OSS API 使用的 Endpoint 类型：外网 / 内网。 */
export type OssServerEndpointType = 'EXTERNAL' | 'INTERNAL';

/**
 * OSS 配置非敏感展示快照。
 * 仅包含可展示配置值与“是否已配置”布尔标记；
 * 不包含任何 AccessKey 值、临时凭证或签名 URL。
 */
export interface OssConfigSnapshot {
  region: string | null;
  bucket: string | null;
  serverEndpointType: OssServerEndpointType;
  serverEndpoint: string | null;
  useInternalEndpoint: boolean;
  internalEndpointConfigured: boolean;
  customDomain: string | null;
  /** OSS_CDN_DOMAIN：预览/下载签名加速域名；未配置时为 null。 */
  cdnDomain: string | null;
  /** 实际生效的签名 URL 域名：OSS_CDN_DOMAIN 优先，否则回退 customDomain。 */
  signedUrlDomain: string | null;
  uploadPrefix: string;
  /** 仅表示 AccessKey 是否已配置（不包含 AccessKey ID/Secret 值）。 */
  accessKeyConfigured: boolean;
  roleArn: string | null;
  roleArnConfigured: boolean;
}

/** OSS 配置完整性与合法性检查结果（仅变量名与规则，不包含任何配置值）。 */
export interface OssConfigCheck {
  complete: boolean;
  valid: boolean;
  missingVariables: OssRequiredVariable[];
  issues: OssConfigIssue[];
}

export interface OssConfigStatus extends OssConfigCheck {
  snapshot: OssConfigSnapshot;
}

export interface StorageConfigStatus {
  mode: StorageMode;
  /** 当前模式是否就绪：LOCAL 恒为 true；OSS 要求配置完整且合法。 */
  ready: boolean;
  oss: OssConfigStatus;
}

/** 最后更新存储模式的用户信息（非敏感字段）。 */
export interface StorageSettingUpdater {
  id: string;
  username: string;
  displayName: string | null;
}

/** GET/PUT /api/settings/storage 响应；不包含任何密钥、临时凭证或签名 URL。 */
export interface StorageSettingsResponse extends StorageConfigStatus {
  updatedBy: StorageSettingUpdater | null;
  updatedAt: string | null;
}

/** GET /api/storage/target 响应：仅包含当前上传目标模式。 */
export interface StorageTargetResponse {
  mode: StorageMode;
}

/** POST /api/settings/storage/test 成功响应；失败通过统一错误体（ApiError）抛出。 */
export interface StorageConnectionTestResult {
  success: true;
  message: string;
}

/** 测试连接失败时的执行步骤标识。 */
export type StorageConnectionTestStep = 'config' | 'sts' | 'write' | 'read' | 'delete';

/**
 * 测试连接失败时统一错误体 details 中可能出现的安全字段。
 * 仅用于界面展示错误码/RequestId/缺失变量名，不包含任何密钥或签名。
 */
export interface StorageConnectionTestFailureDetails {
  step?: StorageConnectionTestStep;
  ossCode?: string;
  requestId?: string;
  missingVariables?: OssRequiredVariable[];
  issues?: OssConfigIssue[];
}
