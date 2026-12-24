import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  normalizeOssError,
  type NormalizedOssError,
} from '../../common/errors/oss-error-normalizer';
import {
  ossCompleteFailed,
  ossObjectNotFound,
  ossUploadFailed,
} from '../../common/errors/storage-errors';
import type { OssClientOperation } from './oss-client.types';

/** 客户端操作失败映射到的 0.3 错误类别。 */
export type OssStorageErrorKind = 'upload' | 'complete' | 'objectNotFound';

export interface OssClientErrorInfo {
  operation: OssClientOperation;
  ossCode?: string;
  requestId?: string;
  retryable: boolean;
}

/**
 * OSS 客户端统一异常：
 * - 继承 AppException，全局异常过滤器按 0.3 约定输出 `{ code, message, details? }`；
 * - 保留安全分类信息（ossCode/requestId/retryable/operation）供服务端后续任务判断
 *   NoSuchUpload、网络可重试错误与对象缺失，不携带任何请求头、请求体、密钥或签名。
 */
export class OssClientError extends AppException {
  public readonly operation: OssClientOperation;
  public readonly ossCode?: string;
  public readonly requestId?: string;
  public readonly retryable: boolean;

  constructor(base: AppException, info: OssClientErrorInfo) {
    super(base.code, base.message, base.getStatus(), base.details);
    this.name = 'OssClientError';
    this.operation = info.operation;
    this.ossCode = info.ossCode;
    this.requestId = info.requestId;
    this.retryable = info.retryable;
  }
}

export interface CreateOssClientErrorOptions {
  /** 覆盖默认错误类别推断；默认 complete 使用 OSS_COMPLETE_FAILED，其余使用 OSS_UPLOAD_FAILED。 */
  kind?: OssStorageErrorKind;
  /** 覆盖默认中文提示（OSS 错误码/RequestId 仍由 0.3 工厂追加）。 */
  message?: string;
  /** 覆盖归一化得到的 retryable（Fake 场景使用）。 */
  retryable?: boolean;
}

function inferErrorKind(
  operation: OssClientOperation,
  normalized: NormalizedOssError,
  status: number | undefined,
): OssStorageErrorKind {
  if (operation === 'completeMultipartUpload') return 'complete';
  const missingObject =
    normalized.ossCode === 'NoSuchKey' ||
    normalized.ossCode === 'NoSuchUpload' ||
    (status === 404 && normalized.ossCode === undefined);
  if (operation === 'getObject' && missingObject) return 'objectNotFound';
  return 'upload';
}

function readErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const status = (error as { status?: unknown; statusCode?: unknown }).status;
  if (typeof status === 'number' && Number.isInteger(status)) return status;
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  if (typeof statusCode === 'number' && Number.isInteger(statusCode)) return statusCode;
  return undefined;
}

/**
 * 基于 0.3 归一化结果构造 OssClientError。
 * 先通过 0.3 工厂生成统一中文错误体与安全 details，再补充可分类字段；任何异常文本都会脱敏截断。
 */
export function createOssClientError(
  operation: OssClientOperation,
  error: unknown,
  options: CreateOssClientErrorOptions = {},
): OssClientError {
  const normalized = normalizeOssError(error);
  const kind = options.kind ?? inferErrorKind(operation, normalized, readErrorStatus(error));
  const base =
    kind === 'complete'
      ? ossCompleteFailed(error, { message: options.message })
      : kind === 'objectNotFound'
        ? ossObjectNotFound(error, { message: options.message })
        : ossUploadFailed(error, { message: options.message });
  return new OssClientError(base, {
    operation,
    ossCode: normalized.ossCode,
    requestId: normalized.requestId,
    retryable: options.retryable ?? normalized.retryable,
  });
}

/** 构造不含任何凭证/网络细节的超时错误（可被 0.3 归一化为可重试错误）。 */
export function createOssTimeoutError(timeoutMs: number): Error {
  return new Error(`Request timed out after ${timeoutMs}ms`);
}

export function getOssClientErrorInfo(error: unknown): OssClientErrorInfo | undefined {
  if (!(error instanceof OssClientError)) return undefined;
  return {
    operation: error.operation,
    ...(error.ossCode ? { ossCode: error.ossCode } : {}),
    ...(error.requestId ? { requestId: error.requestId } : {}),
    retryable: error.retryable,
  };
}

export function isOssErrorCode(error: unknown, ossCode: string): boolean {
  return error instanceof OssClientError && error.ossCode === ossCode;
}

export function isOssNoSuchUploadError(error: unknown): boolean {
  return isOssErrorCode(error, 'NoSuchUpload');
}

export function isOssObjectNotFoundError(error: unknown): boolean {
  if (!(error instanceof AppException)) return false;
  if (error.code === ErrorCode.OSS_OBJECT_NOT_FOUND) return true;
  return error instanceof OssClientError && error.ossCode === 'NoSuchKey';
}

export function isRetryableOssClientError(error: unknown): boolean {
  return error instanceof OssClientError && error.retryable;
}
