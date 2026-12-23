import { redactSensitiveText, redactSensitiveValue } from '../logging/redact';
import { AppException } from './app.exception';
import { ErrorCode } from './error-codes';
import {
  formatOssErrorText,
  normalizeOssError,
  type NormalizedOssError,
} from './oss-error-normalizer';

export interface StorageErrorDefinition {
  readonly status: number;
  readonly message: string;
}

/** TODO 0.3 / 需求 6.4 中允许通过 HTTP 返回的存储相关错误码。 */
export type StorageErrorCode =
  | 'STORAGE_NOT_CONFIGURED'
  | 'STORAGE_TYPE_MISMATCH'
  | 'OSS_STS_FAILED'
  | 'OSS_UPLOAD_FAILED'
  | 'OSS_COMPLETE_FAILED'
  | 'OSS_OBJECT_NOT_FOUND'
  | 'OSS_SIGN_FAILED'
  | 'OSS_PART_LIMIT_EXCEEDED'
  | 'OSS_PART_INVALID';

/** 需要归一化 OSS/STS 底层错误的错误码。 */
type OssFailureErrorCode =
  | 'OSS_STS_FAILED'
  | 'OSS_UPLOAD_FAILED'
  | 'OSS_COMPLETE_FAILED'
  | 'OSS_OBJECT_NOT_FOUND'
  | 'OSS_SIGN_FAILED';

/**
 * 存储相关错误码的固定 HTTP 状态与默认中文提示（需求 6.4 允许范围内统一选型）：
 * - STORAGE_TYPE_MISMATCH：409（资源状态与接口不匹配）
 * - OSS_STS_FAILED / OSS_UPLOAD_FAILED / OSS_COMPLETE_FAILED：502（上游 OSS/STS 失败）
 * - OSS_OBJECT_NOT_FOUND：404（对象不存在/上传任务已失效）
 * - OSS_SIGN_FAILED：500（服务端签名失败）
 * - OSS_PART_INVALID：400（上报分片信息非法）
 *
 * 内部错误码 `OSS_DELETE_FAILED` 不在本映射中，不直接暴露给删除接口调用方。
 */
export const STORAGE_ERROR_DEFINITIONS = {
  STORAGE_NOT_CONFIGURED: {
    status: 503,
    message: 'OSS 存储配置不完整或无效，请联系超级管理员检查配置',
  },
  STORAGE_TYPE_MISMATCH: {
    status: 409,
    message: '存储类型不匹配，当前操作无法执行',
  },
  OSS_STS_FAILED: {
    status: 502,
    message: '获取 OSS 临时凭证失败，请稍后重试',
  },
  OSS_UPLOAD_FAILED: {
    status: 502,
    message: '访问 OSS 服务失败，请稍后重试',
  },
  OSS_COMPLETE_FAILED: {
    status: 502,
    message: '合并 OSS 文件失败，请稍后重试',
  },
  OSS_OBJECT_NOT_FOUND: {
    status: 404,
    message: '文件内容不存在或已失效',
  },
  OSS_SIGN_FAILED: {
    status: 500,
    message: '生成 OSS 文件访问地址失败，请稍后重试',
  },
  OSS_PART_LIMIT_EXCEEDED: {
    status: 400,
    message: '文件分片参数超出 OSS 限制，请调整分片配置后重试',
  },
  OSS_PART_INVALID: {
    status: 400,
    message: '分片信息不合法，请重新上传该分片',
  },
} as const satisfies Record<StorageErrorCode, StorageErrorDefinition>;

export interface StorageErrorOptions {
  /** 覆盖默认中文提示；OSS 底层错误仍会追加安全的错误码/RequestId */
  message?: string;
  /** 附加结构化详情（输出前统一脱敏） */
  details?: Record<string, unknown>;
}

function buildOssErrorMessage(
  baseMessage: string,
  normalized: Pick<NormalizedOssError, 'ossCode' | 'requestId'>,
): string {
  const hints: string[] = [];
  if (normalized.ossCode) hints.push(`错误码：${normalized.ossCode}`);
  if (normalized.requestId) hints.push(`RequestId：${normalized.requestId}`);
  const message = hints.length > 0 ? `${baseMessage}（${hints.join('，')}）` : baseMessage;
  return redactSensitiveText(message);
}

function mergeOssDetails(
  normalized: Pick<NormalizedOssError, 'ossCode' | 'requestId'>,
  extra?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const extracted: Record<string, unknown> = {};
  if (normalized.ossCode) extracted.ossCode = normalized.ossCode;
  if (normalized.requestId) extracted.requestId = normalized.requestId;
  const merged = extra ? { ...extra, ...extracted } : extracted;
  if (Object.keys(merged).length === 0) return undefined;
  return redactSensitiveValue(merged);
}

/** 从错误码目录创建业务异常（固定 HTTP 状态与默认中文提示）。 */
export function createStorageError(
  code: StorageErrorCode,
  options: StorageErrorOptions = {},
): AppException {
  const definition: StorageErrorDefinition = STORAGE_ERROR_DEFINITIONS[code];
  const message = redactSensitiveText(options.message ?? definition.message);
  const details = options.details !== undefined ? redactSensitiveValue(options.details) : undefined;
  return new AppException(code, message, definition.status, details);
}

function createOssError(
  code: OssFailureErrorCode,
  error: unknown,
  options: StorageErrorOptions = {},
): AppException {
  const definition: StorageErrorDefinition = STORAGE_ERROR_DEFINITIONS[code];
  const normalized = normalizeOssError(error);
  const message = buildOssErrorMessage(options.message ?? definition.message, normalized);
  const details = mergeOssDetails(normalized, options.details);
  return new AppException(code, message, definition.status, details);
}

export function storageNotConfigured(options: StorageErrorOptions = {}): AppException {
  return createStorageError(ErrorCode.STORAGE_NOT_CONFIGURED, options);
}

export function storageTypeMismatch(options: StorageErrorOptions = {}): AppException {
  return createStorageError(ErrorCode.STORAGE_TYPE_MISMATCH, options);
}

export function ossStsFailed(error?: unknown, options: StorageErrorOptions = {}): AppException {
  return createOssError(ErrorCode.OSS_STS_FAILED, error, options);
}

export function ossUploadFailed(error?: unknown, options: StorageErrorOptions = {}): AppException {
  return createOssError(ErrorCode.OSS_UPLOAD_FAILED, error, options);
}

export function ossCompleteFailed(
  error?: unknown,
  options: StorageErrorOptions = {},
): AppException {
  return createOssError(ErrorCode.OSS_COMPLETE_FAILED, error, options);
}

export function ossObjectNotFound(
  error?: unknown,
  options: StorageErrorOptions = {},
): AppException {
  return createOssError(ErrorCode.OSS_OBJECT_NOT_FOUND, error, options);
}

export function ossSignFailed(error?: unknown, options: StorageErrorOptions = {}): AppException {
  return createOssError(ErrorCode.OSS_SIGN_FAILED, error, options);
}

export function ossPartLimitExceeded(options: StorageErrorOptions = {}): AppException {
  return createStorageError(ErrorCode.OSS_PART_LIMIT_EXCEEDED, options);
}

export function ossPartInvalid(options: StorageErrorOptions = {}): AppException {
  return createStorageError(ErrorCode.OSS_PART_INVALID, options);
}

export const OSS_DELETE_LAST_ERROR_MAX_LENGTH = 512;

export interface OssDeleteFailureRecord {
  /** 仅内部记录/日志使用的错误码，不直接返回给删除接口调用方 */
  code: typeof ErrorCode.OSS_DELETE_FAILED;
  /** 可直接写入 storage_deletion_tasks.last_error 的脱敏文本（≤512 字符） */
  lastError: string;
  ossCode?: string;
  requestId?: string;
  retryable: boolean;
}

/**
 * 为 OSS 删除待办生成内部失败记录（脱敏、截断、保留安全 OSS 错误码/RequestId）。
 * 删除接口本身仍按既有约定返回 204，不因 OSS 删除失败向调用方暴露本错误码。
 */
export function createOssDeleteFailureRecord(
  error: unknown,
  options: { message?: string; maxLength?: number } = {},
): OssDeleteFailureRecord {
  const normalized = normalizeOssError(error, {
    fallbackMessage: options.message ?? '删除 OSS 对象失败',
  });
  const lastError = formatOssErrorText(
    {
      ...normalized,
      message: options.message ?? normalized.message,
    },
    {
      prefix: 'OSS_DELETE_FAILED: ',
      maxLength: options.maxLength ?? OSS_DELETE_LAST_ERROR_MAX_LENGTH,
    },
  );
  return {
    code: ErrorCode.OSS_DELETE_FAILED,
    lastError,
    ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
    ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
    retryable: normalized.retryable,
  };
}
