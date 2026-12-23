import { Inject } from '@nestjs/common';
import { Readable } from 'node:stream';

/**
 * 服务端 OSS 客户端注入令牌。
 * 生产环境由 OssModule 提供 AliyunOssClient；测试可替换为 OssFakeClient。
 */
export const OSS_CLIENT = Symbol('OSS_CLIENT');

/** 便于在构造函数中注入服务端 OSS 客户端：`constructor(@InjectOssClient() private readonly oss: OssClient)`。 */
export const InjectOssClient = (): ParameterDecorator => Inject(OSS_CLIENT);

/** OSS 服务端请求默认超时（毫秒）。单个请求独立计时，互不阻塞。 */
export const DEFAULT_OSS_REQUEST_TIMEOUT_MS = 30_000;
/** 幂等操作默认额外重试次数（总尝试次数 = 1 + maxRetries）。 */
export const DEFAULT_OSS_MAX_RETRIES = 2;
export const DEFAULT_OSS_RETRY_BASE_DELAY_MS = 300;
export const DEFAULT_OSS_RETRY_MAX_DELAY_MS = 2_000;
/** OSS ListParts 单页最大返回分片数。 */
export const OSS_LIST_PARTS_PAGE_SIZE = 1000;
/** OSS 单个分片上传任务最大分片数。 */
export const OSS_MAX_PARTS = 10_000;
/** OSS ListMultipartUploads 单页最大返回数。 */
export const OSS_MAX_UPLOADS_PER_PAGE = 1000;

export type OssClientOperation =
  | 'initiateMultipartUpload'
  | 'listParts'
  | 'completeMultipartUpload'
  | 'abortMultipartUpload'
  | 'listMultipartUploads'
  | 'headObject'
  | 'putObject'
  | 'deleteObject'
  | 'getObject';

export type OssHttpMethod = 'GET' | 'PUT' | 'POST' | 'HEAD' | 'DELETE';

export type OssResponseHeaders = Record<string, string | undefined>;

/** 服务端 OSS 客户端日志接口；字段均为脱敏后的安全值，绝不记录请求头、请求体、密钥或签名。 */
export interface OssClientLogger {
  debug?(fields: Record<string, unknown>, message: string): void;
  info?(fields: Record<string, unknown>, message: string): void;
  warn?(fields: Record<string, unknown>, message: string): void;
  error?(fields: Record<string, unknown>, message: string): void;
}

export interface OssInitiateMultipartUploadInput {
  objectKey: string;
  /** 对象 Content-Type，由服务端按扩展名映射决定，不信任客户端。 */
  contentType: string;
}

export interface OssInitiateMultipartUploadResult {
  bucket: string;
  objectKey: string;
  uploadId: string;
  requestId?: string;
}

export interface OssUploadPart {
  /** 1 起始分片编号（与 chunkIndex + 1 对应）。 */
  partNumber: number;
  /** OSS 返回的原始 ETag（保留引号/大小写，比较前使用 normalizeOssEtag 规范化）。 */
  etag: string;
  size: number;
  lastModified?: string;
}

export interface OssListPartsInput {
  objectKey: string;
  uploadId: string;
}

export interface OssListPartsResult {
  bucket: string;
  objectKey: string;
  uploadId: string;
  /** 已按 partNumber 升序聚合的全部分片（内部按 Marker 翻页取完，最多 10000 片）。 */
  parts: OssUploadPart[];
}

export interface OssCompletePartInput {
  partNumber: number;
  etag: string;
}

export interface OssCompleteMultipartUploadInput {
  objectKey: string;
  uploadId: string;
  /** 服务端从 ListParts 获取的分片列表；客户端会按 partNumber 升序写入请求体。 */
  parts: OssCompletePartInput[];
}

export interface OssCompleteMultipartUploadResult {
  bucket?: string;
  objectKey?: string;
  etag?: string;
  location?: string;
  /** 响应头 x-oss-hash-crc64ecma（无符号 64 位十进制字符串）。 */
  hashCrc64Ecma?: string;
  requestId?: string;
}

export interface OssAbortMultipartUploadInput {
  objectKey: string;
  uploadId: string;
}

export interface OssListMultipartUploadsInput {
  prefix?: string;
  /** 上一页返回的 NextKeyMarker；首次请求不传。 */
  keyMarker?: string;
  /** 上一页返回的 NextUploadIdMarker；首次请求不传。 */
  uploadIdMarker?: string;
  /** 单页数量 1–1000，默认 1000。 */
  maxUploads?: number;
}

export interface OssMultipartUploadSummary {
  key: string;
  uploadId: string;
  initiated?: string;
}

export interface OssListMultipartUploadsResult {
  uploads: OssMultipartUploadSummary[];
  isTruncated: boolean;
  nextKeyMarker?: string;
  nextUploadIdMarker?: string;
  maxUploads: number;
}

export interface OssHeadObjectInput {
  objectKey: string;
}

export interface OssHeadObjectResult {
  objectKey: string;
  contentLength: number;
  contentType?: string;
  etag?: string;
  lastModified?: string;
  hashCrc64Ecma?: string;
  requestId?: string;
}

export interface OssPutObjectInput {
  objectKey: string;
  body: Buffer | Uint8Array | string;
  contentType: string;
}

export interface OssPutObjectResult {
  etag?: string;
  hashCrc64Ecma?: string;
  requestId?: string;
}

export interface OssDeleteObjectInput {
  objectKey: string;
}

/** 关闭区间，与 HTTP Range / 本地存储读取语义一致。 */
export interface OssReadRange {
  start: number;
  end?: number;
}

export interface OssGetObjectInput {
  objectKey: string;
  range?: OssReadRange;
}

export interface OssGetObjectResult {
  /** OSS 响应流；调用方负责消费或在中断时 destroy。 */
  stream: Readable;
  statusCode: 200 | 206;
  contentLength?: number;
  contentType?: string;
  etag?: string;
  contentRange?: string;
  lastModified?: string;
  hashCrc64Ecma?: string;
  requestId?: string;
}

/**
 * 服务端 OSS 客户端接口。
 * - 仅使用服务端 Endpoint（内网/外网由配置决定）与 RAM 用户永久凭证；浏览器直传/签名不经过本接口；
 * - 配置缺失时抛 STORAGE_NOT_CONFIGURED；OSS 操作失败统一转换为 OssClientError（继承 AppException）；
 * - headObject 对象不存在返回 null；deleteObject/abortMultipartUpload 将对象/上传任务不存在视为成功；
 * - getObject 对象不存在抛 OSS_OBJECT_NOT_FOUND。
 */
export interface OssClient {
  initiateMultipartUpload(
    input: OssInitiateMultipartUploadInput,
  ): Promise<OssInitiateMultipartUploadResult>;

  /** 内部按 NextPartNumberMarker 翻页取完（单页最多 1000、总数最多 10000）。 */
  listParts(input: OssListPartsInput): Promise<OssListPartsResult>;

  completeMultipartUpload(
    input: OssCompleteMultipartUploadInput,
  ): Promise<OssCompleteMultipartUploadResult>;

  abortMultipartUpload(input: OssAbortMultipartUploadInput): Promise<void>;

  /** 返回单页结果，由调用方根据 NextKeyMarker/NextUploadIdMarker 继续翻页。 */
  listMultipartUploads(
    input?: OssListMultipartUploadsInput,
  ): Promise<OssListMultipartUploadsResult>;

  /** 对象不存在返回 null；其他错误抛 OssClientError。 */
  headObject(input: OssHeadObjectInput): Promise<OssHeadObjectResult | null>;

  putObject(input: OssPutObjectInput): Promise<OssPutObjectResult>;

  /** 幂等删除：对象不存在（404/NoSuchKey）视为成功。 */
  deleteObject(input: OssDeleteObjectInput): Promise<void>;

  /** 流式读取对象（支持 Range），用于 SVG 服务端代理等场景。 */
  getObject(input: OssGetObjectInput): Promise<OssGetObjectResult>;
}
