import { redactSensitiveText } from '../logging/redact';

/** OSS 错误日志/last_error 最大长度（与 storage_deletion_tasks.last_error 字段一致）。 */
export const OSS_ERROR_LOG_MESSAGE_MAX_LENGTH = 512;

const MAX_ERROR_SOURCES = 24;
const MAX_ERROR_SOURCE_DEPTH = 4;
const OSS_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const XML_CODE_PATTERN = /<Code>([^<]+)<\/Code>/i;
const XML_REQUEST_ID_PATTERN = /<RequestId>([^<]+)<\/RequestId>/i;
const LABELLED_REQUEST_ID_PATTERN =
  /(?:x-oss-request-id|requestId|RequestId)\s*[:=]\s*["']?([A-Za-z0-9._:-]+)/;

const GENERIC_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'URIError',
  'EvalError',
  'AggregateError',
  'HttpError',
  'TeaError',
]);

const RETRYABLE_OSS_CODES = new Set([
  'OperationAborted',
  'InternalError',
  'RequestTimeout',
  'ServiceUnavailable',
  'SlowDown',
  'Throttling',
  'TooManyRequests',
]);

const RETRYABLE_ERROR_TOKENS = new Set([
  'ABORT_ERR',
  'ABORTERROR',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ETIMEDOUT',
  'NETWORKERROR',
  'TIMEOUTERROR',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429]);

const NESTED_SOURCE_KEYS = [
  'cause',
  'data',
  'response',
  'body',
  'details',
  'rawResponse',
  '$metadata',
  'headers',
  'error',
] as const;

/** OSS/STS 底层错误的脱敏归一化结果，可安全用于中文提示与日志。 */
export interface NormalizedOssError {
  /** 安全的 OSS/STS 错误码（如 `NoSuchUpload`、`AccessDenied`） */
  ossCode?: string;
  /** 安全的请求 ID（如 OSS `x-oss-request-id`） */
  requestId?: string;
  /** 是否属于可重试的临时性错误（网络/超时/5xx/限流） */
  retryable: boolean;
  /** 脱敏并截断后的错误描述（不含附加的错误码/RequestId 元信息） */
  message: string;
  /** 可直接写入日志的完整脱敏文本（含安全错误码/RequestId） */
  logMessage: string;
}

export interface NormalizeOssErrorOptions {
  /** 底层错误没有消息时使用的兜底中文描述 */
  fallbackMessage?: string;
}

export interface FormatOssErrorTextOptions {
  /** 前缀，如 `OSS_DELETE_FAILED: ` */
  prefix?: string;
  /** 输出最大长度，默认 {@link OSS_ERROR_LOG_MESSAGE_MAX_LENGTH} */
  maxLength?: number;
}

function truncateText(text: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
}

/** 对 OSS/STS 错误文本做脱敏、空白折叠与截断。 */
export function sanitizeOssErrorText(
  text: string,
  maxLength = OSS_ERROR_LOG_MESSAGE_MAX_LENGTH,
): string {
  const cleaned = redactSensitiveText(text).replace(/\s+/g, ' ').trim();
  return truncateText(cleaned, maxLength);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 广度优先收集错误对象及其常见的嵌套响应/数据字段，限制深度与数量避免异常结构拖垮进程。 */
function collectErrorSources(error: unknown): Record<string, unknown>[] {
  const sources: Record<string, unknown>[] = [];
  const seen = new Set<object>();
  const queue: Array<{ value: unknown; depth: number }> = [{ value: error, depth: 0 }];

  while (queue.length > 0 && sources.length < MAX_ERROR_SOURCES) {
    const current = queue.shift();
    if (!current || !isRecord(current.value)) continue;
    const { value, depth } = current;
    if (seen.has(value)) continue;
    seen.add(value);
    const record = value;
    sources.push(record);
    if (depth >= MAX_ERROR_SOURCE_DEPTH) continue;

    for (const key of NESTED_SOURCE_KEYS) {
      const child = record[key];
      if (isRecord(child)) {
        queue.push({ value: child, depth: depth + 1 });
      }
    }
  }

  return sources;
}

function getHeaderValue(record: Record<string, unknown>, headerName: string): string | undefined {
  const headers = record.headers;
  if (!isRecord(headers)) return undefined;

  const maybeGet = (headers as { get?: (name: string) => unknown }).get;
  if (typeof maybeGet === 'function') {
    try {
      const value = maybeGet.call(headers, headerName);
      if (typeof value === 'string' && value.trim().length > 0) return value;
    } catch {
      // 非标准 Headers 实现的 get 可能抛错，忽略后继续按普通对象查找
    }
  }

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== headerName) continue;
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      const first: unknown = value[0];
      if (typeof first === 'string') return first;
    }
  }
  return undefined;
}

/** 校验错误码是否适合展示/记录：仅允许安全字符，拒绝 AccessKey/STS 密钥样式与敏感文本。 */
function sanitizeOssCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  if (!OSS_CODE_PATTERN.test(trimmed)) return undefined;
  if (GENERIC_ERROR_NAMES.has(trimmed)) return undefined;
  if (/^(?:LTAI|STS\.)/i.test(trimmed)) return undefined;
  if (redactSensitiveText(trimmed) !== trimmed) return undefined;
  return trimmed;
}

function sanitizeRequestId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (!REQUEST_ID_PATTERN.test(trimmed)) return undefined;
  if (/^(?:LTAI|STS\.)/i.test(trimmed)) return undefined;
  if (redactSensitiveText(trimmed) !== trimmed) return undefined;
  return trimmed;
}

/** 传输层错误码（如 axios/Node 的 ERR_BAD_RESPONSE、ECONNRESET）优先级低于 OSS 业务错误码。 */
function isTransportErrorCode(code: string): boolean {
  return /^(?:ERR_|ECONN|ETIMEDOUT$|ENOTFOUND$|EAI_AGAIN$|EPIPE$|EHOSTUNREACH$|ENETUNREACH$|UND_ERR_)/i.test(
    code,
  );
}

function extractOssCodeFromSources(sources: Record<string, unknown>[]): string | undefined {
  let fallback: string | undefined;
  for (const source of sources) {
    for (const key of ['code', 'Code', 'errorCode', 'ErrorCode', 'name']) {
      const value = source[key];
      if (key === 'name' && typeof value === 'string' && GENERIC_ERROR_NAMES.has(value)) {
        continue;
      }
      const clean = sanitizeOssCode(value);
      if (!clean) continue;
      if (!isTransportErrorCode(clean)) return clean;
      fallback ??= clean;
    }
  }
  return fallback;
}

function extractRequestIdFromRecord(record: Record<string, unknown>): string | undefined {
  for (const key of [
    'requestId',
    'RequestId',
    'requestID',
    'RequestID',
    'request_id',
    'x-oss-request-id',
  ]) {
    const clean = sanitizeRequestId(record[key]);
    if (clean) return clean;
  }
  for (const [key, value] of Object.entries(record)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey !== 'requestid' && lowerKey !== 'x-oss-request-id') continue;
    const clean = sanitizeRequestId(value);
    if (clean) return clean;
  }
  return undefined;
}

function extractRequestId(
  sources: Record<string, unknown>[],
  rawMessage: string,
): string | undefined {
  for (const source of sources) {
    const direct = extractRequestIdFromRecord(source);
    if (direct) return direct;
    const header = sanitizeRequestId(getHeaderValue(source, 'x-oss-request-id'));
    if (header) return header;
  }
  if (rawMessage) {
    const xmlMatch = XML_REQUEST_ID_PATTERN.exec(rawMessage);
    const xmlRequestId = sanitizeRequestId(xmlMatch?.[1]);
    if (xmlRequestId) return xmlRequestId;
    const labelledMatch = LABELLED_REQUEST_ID_PATTERN.exec(rawMessage);
    const labelledRequestId = sanitizeRequestId(labelledMatch?.[1]);
    if (labelledRequestId) return labelledRequestId;
  }
  return undefined;
}

function extractRawMessage(error: unknown, sources: Record<string, unknown>[]): string {
  if (typeof error === 'string') return error;
  if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') {
    return String(error);
  }
  for (const source of sources) {
    for (const key of ['message', 'Message', 'rawMessage', 'RawMessage', 'msg']) {
      const value = source[key];
      if (typeof value === 'string' && value.trim().length > 0) return value;
    }
  }
  return '';
}

function extractHttpStatus(sources: Record<string, unknown>[]): number | undefined {
  for (const source of sources) {
    for (const key of ['status', 'statusCode', 'StatusCode', 'httpStatusCode', 'httpStatus']) {
      const value = source[key];
      if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
        return value;
      }
      if (typeof value === 'string' && /^\d{3}$/.test(value.trim())) {
        const parsed = Number(value.trim());
        if (parsed >= 100 && parsed <= 599) return parsed;
      }
    }
  }
  return undefined;
}

function collectErrorTokens(sources: Record<string, unknown>[]): string[] {
  const tokens: string[] = [];
  for (const source of sources) {
    for (const key of ['code', 'Code', 'name', 'type', 'errno', 'errorCode', 'ErrorCode']) {
      const value = source[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        tokens.push(value.trim());
      }
    }
  }
  return tokens;
}

function isRetryableError(
  sources: Record<string, unknown>[],
  ossCode: string | undefined,
  rawMessage: string,
): boolean {
  const status = extractHttpStatus(sources);
  if (status !== undefined && (status >= 500 || RETRYABLE_HTTP_STATUS.has(status))) {
    return true;
  }
  if (ossCode && RETRYABLE_OSS_CODES.has(ossCode)) return true;
  for (const token of collectErrorTokens(sources)) {
    if (RETRYABLE_ERROR_TOKENS.has(token.toUpperCase())) return true;
  }
  return /\b(?:timed? ?out|timeout|socket hang up|network error|temporarily unavailable)\b/i.test(
    rawMessage,
  );
}

function buildOssMeta(normalized: Pick<NormalizedOssError, 'ossCode' | 'requestId'>): string {
  const parts: string[] = [];
  if (normalized.ossCode) parts.push(`ossCode=${normalized.ossCode}`);
  if (normalized.requestId) parts.push(`requestId=${normalized.requestId}`);
  return parts.join(', ');
}

/** 将归一化后的安全信息拼接为脱敏且受长度限制的日志文本。 */
export function formatOssErrorText(
  normalized: Pick<NormalizedOssError, 'ossCode' | 'requestId' | 'message'>,
  options: FormatOssErrorTextOptions = {},
): string {
  const maxLength = options.maxLength ?? OSS_ERROR_LOG_MESSAGE_MAX_LENGTH;
  const safePrefix = redactSensitiveText(options.prefix ?? '');
  const safeBaseMessage = redactSensitiveText(normalized.message || '未知 OSS 错误');
  const meta = buildOssMeta({
    ossCode: sanitizeOssCode(normalized.ossCode),
    requestId: sanitizeRequestId(normalized.requestId),
  });
  const suffix = meta ? ` (${meta})` : '';
  const available = Math.max(1, maxLength - safePrefix.length - suffix.length);
  const candidate = `${safePrefix}${truncateText(safeBaseMessage, available)}${suffix}`;
  return truncateText(candidate, maxLength);
}

/**
 * 归一化 OSS/STS 底层错误：
 * - 仅提取经校验的安全 OSS 错误码与 RequestId；
 * - 移除 AccessKey、AccessKeySecret、SecurityToken、签名参数、Authorization 等敏感信息；
 * - 生成截断后的日志文本并判断是否可重试。
 */
export function normalizeOssError(
  error: unknown,
  options: NormalizeOssErrorOptions = {},
): NormalizedOssError {
  const sources = collectErrorSources(error);
  const rawMessage = extractRawMessage(error, sources);

  let ossCode = extractOssCodeFromSources(sources);
  if (!ossCode && rawMessage) {
    const xmlMatch = XML_CODE_PATTERN.exec(rawMessage);
    ossCode = sanitizeOssCode(xmlMatch?.[1]);
  }
  const requestId = extractRequestId(sources, rawMessage);

  const sanitizedMessage = sanitizeOssErrorText(rawMessage, OSS_ERROR_LOG_MESSAGE_MAX_LENGTH);
  const message = sanitizedMessage || options.fallbackMessage || '未知 OSS 错误';
  const logMessage = formatOssErrorText({ ossCode, requestId, message });
  const retryable = isRetryableError(sources, ossCode, rawMessage);

  return {
    ...(ossCode ? { ossCode } : {}),
    ...(requestId ? { requestId } : {}),
    retryable,
    message,
    logMessage,
  };
}
