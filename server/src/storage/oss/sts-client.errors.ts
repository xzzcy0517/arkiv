import { AppException } from '../../common/errors/app.exception';
import {
  formatOssErrorText,
  normalizeOssError,
  type NormalizedOssError,
} from '../../common/errors/oss-error-normalizer';
import { ossStsFailed } from '../../common/errors/storage-errors';
import { REDACTED_VALUE } from '../../common/logging/redact';
import type { StsClientOperation } from './sts-client.types';

export interface StsClientErrorInfo {
  operation: StsClientOperation;
  ossCode?: string;
  requestId?: string;
  retryable: boolean;
}

/**
 * STS 客户端统一异常：
 * - 继承 AppException，对 HTTP 调用方输出 `{ code: 'OSS_STS_FAILED', message, details? }`；
 * - 保留安全的 stsCode/requestId/retryable 供服务端决定重试/恢复；
 * - 不携带永久 AccessKey/Secret、临时凭证、SecurityToken、签名或原始响应体。
 */
export class StsClientError extends AppException {
  public readonly operation: StsClientOperation;
  public readonly ossCode?: string;
  public readonly requestId?: string;
  public readonly retryable: boolean;

  constructor(base: AppException, info: StsClientErrorInfo) {
    super(base.code, base.message, base.getStatus(), base.details);
    this.name = 'StsClientError';
    this.operation = info.operation;
    this.ossCode = info.ossCode;
    this.requestId = info.requestId;
    this.retryable = info.retryable;
  }
}

function scrubKnownValues(
  text: string,
  sensitiveValues: readonly (string | undefined)[] | undefined,
): string {
  if (!sensitiveValues) return text;
  let result = text;
  for (const value of sensitiveValues) {
    if (typeof value !== 'string' || value.length < 4) continue;
    result = result.split(value).join(REDACTED_VALUE);
  }
  return result;
}

function scrubOptionalValue(
  value: string | undefined,
  sensitiveValues: readonly (string | undefined)[] | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  const scrubbed = scrubKnownValues(value, sensitiveValues);
  if (scrubbed.length === 0 || scrubbed === REDACTED_VALUE) return undefined;
  return scrubbed;
}

export interface NormalizeStsErrorOptions {
  /** 已知的敏感值（如服务端永久 AccessKey/Secret）；即使错误文本中未带标签也会被替换。 */
  sensitiveValues?: readonly (string | undefined)[];
}

/**
 * 归一化 STS 底层错误：在 0.3 规则基础上再精确擦除调用方已知的永久凭证值。
 * 结果可直接用于日志与错误构造，绝不含永久密钥、签名参数或临时凭证。
 */
export function normalizeStsError(
  error: unknown,
  options: NormalizeStsErrorOptions = {},
): NormalizedOssError {
  const normalized = normalizeOssError(error);
  const ossCode = scrubOptionalValue(normalized.ossCode, options.sensitiveValues);
  const requestId = scrubOptionalValue(normalized.requestId, options.sensitiveValues);
  const message = scrubKnownValues(normalized.message, options.sensitiveValues);
  const logMessage = formatOssErrorText(
    {
      ...(ossCode ? { ossCode } : {}),
      ...(requestId ? { requestId } : {}),
      message,
    },
    {},
  );
  return {
    ...(ossCode ? { ossCode } : {}),
    ...(requestId ? { requestId } : {}),
    retryable: normalized.retryable,
    message,
    logMessage,
  };
}

export interface CreateStsClientErrorOptions extends NormalizeStsErrorOptions {
  /** 覆盖默认中文提示（OSS 安全错误码/RequestId 仍会追加）。 */
  message?: string;
  /** 覆盖归一化得到的 retryable。 */
  retryable?: boolean;
}

/**
 * 基于 0.3 归一化结果构造 OSS_STS_FAILED 异常。
 * 原始错误先经过归一化与已知敏感值擦除，再重建最小错误信息，确保异常体与 details 脱敏。
 */
export function createStsClientError(
  error: unknown,
  options: CreateStsClientErrorOptions = {},
): StsClientError {
  const normalized = normalizeStsError(error, options);
  const synthetic = new Error(normalized.message || 'AssumeRole failed') as Error & {
    code?: string;
    requestId?: string;
  };
  if (normalized.ossCode) synthetic.code = normalized.ossCode;
  if (normalized.requestId) synthetic.requestId = normalized.requestId;
  const base = ossStsFailed(synthetic, {
    ...(options.message !== undefined ? { message: options.message } : {}),
  });
  return new StsClientError(base, {
    operation: 'assumeRole',
    ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
    ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
    retryable: options.retryable ?? normalized.retryable,
  });
}

export function getStsClientErrorInfo(error: unknown): StsClientErrorInfo | undefined {
  if (!(error instanceof StsClientError)) return undefined;
  return {
    operation: error.operation,
    ...(error.ossCode ? { ossCode: error.ossCode } : {}),
    ...(error.requestId ? { requestId: error.requestId } : {}),
    retryable: error.retryable,
  };
}

export function isRetryableStsClientError(error: unknown): boolean {
  return error instanceof StsClientError && error.retryable;
}
