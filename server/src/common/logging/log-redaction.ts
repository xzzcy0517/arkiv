import pino from 'pino';
import { REDACTED_VALUE, isSensitiveKey, redactSensitiveText, redactSensitiveUrl } from './redact';

/** 清理任务/错误日志中失败原因的默认最大长度（与 storage_deletion_tasks.last_error 等字段保持一致）。 */
export const LOG_ERROR_REASON_MAX_LENGTH = 512;

const MAX_LOG_VALUE_DEPTH = 32;

/** 请求头、请求体、分片体与 .env 容器字段整体脱敏，避免错误日志输出完整内容。 */
const SENSITIVE_CONTAINER_KEYS = new Set([
  'headers',
  'rawheaders',
  'reqheaders',
  'requestheaders',
  'responseheaders',
  'body',
  'rawbody',
  'requestbody',
  'chunkbody',
  'chunkdata',
  'chunkbuffer',
  'partbody',
  'partdata',
  'partbuffer',
  'env',
  'processenv',
  'envfile',
  'envcontent',
  'dotenv',
  'dotenvcontent',
]);

/** pino 日志对象中交由专用序列化器处理的顶层字段。 */
const SERIALIZED_TOP_LEVEL_KEYS = new Set(['req', 'res', 'err']);

/**
 * pino 内置 redact 规则（纵深防御；实际文本/深层结构脱敏由 formatters/serializers 完成）。
 * 覆盖凭证、签名查询参数、x-oss-* 敏感头、请求头/请求体/环境变量容器等。
 */
const REDACTED_KEYS = [
  'password',
  'oldPassword',
  'newPassword',
  'initialPassword',
  'token',
  'tokenHash',
  'cookie',
  'Cookie',
  'set-cookie',
  'Set-Cookie',
  'authorization',
  'Authorization',
  'proxy-authorization',
  'Proxy-Authorization',
  'accessKeyId',
  'accessKeySecret',
  'securityToken',
  'sessionToken',
  'OSSAccessKeyId',
  'Signature',
  'signature',
  'AccessKeyId',
  'AccessKeySecret',
  'SecurityToken',
  'security-token',
  'x-oss-security-token',
  'x-oss-signature',
  'x-oss-credential',
  'x-oss-access-key-id',
];

const REDACTED_CONTAINER_KEYS = [
  'headers',
  'rawHeaders',
  'body',
  'rawBody',
  'requestBody',
  'chunkBody',
  'chunkData',
  'chunkBuffer',
  'env',
  'processEnv',
  'envFile',
  'envContent',
  'dotenv',
];

function expandRedactPaths(keys: readonly string[]): string[] {
  const paths: string[] = [];
  for (const key of keys) {
    paths.push(key, `*.${key}`, `*.*.${key}`);
  }
  return paths;
}

export const LOG_REDACT_PATHS: readonly string[] = Array.from(
  new Set([
    'req.headers.cookie',
    'req.headers.authorization',
    'req.headers["x-oss-security-token"]',
    'req.headers["x-oss-signature"]',
    'req.headers["x-oss-credential"]',
    'req.headers',
    'res.headers["set-cookie"]',
    'res.headers',
    ...expandRedactPaths(REDACTED_KEYS),
    ...expandRedactPaths(REDACTED_CONTAINER_KEYS),
  ]),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function isLogContainerKey(key: string): boolean {
  return SENSITIVE_CONTAINER_KEYS.has(key.trim().toLowerCase());
}

function isBinaryValue(value: object): boolean {
  return Buffer.isBuffer(value) || value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

function isErrorObject(value: unknown): value is Error {
  if (value instanceof Error) return true;
  return Object.prototype.toString.call(value) === '[object Error]';
}

function redactObjectEntries(
  record: Record<string, unknown>,
  seen: WeakSet<object>,
  depth: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (isLogContainerKey(key) || isSensitiveKey(key)) {
      result[key] = REDACTED_VALUE;
      continue;
    }
    let item: unknown;
    try {
      item = record[key];
    } catch {
      result[key] = REDACTED_VALUE;
      continue;
    }
    result[key] = redactValue(item, seen, depth + 1);
  }
  return result;
}

function serializeErrorValue(error: Error, seen: WeakSet<object>, depth: number): unknown {
  if (seen.has(error)) return REDACTED_VALUE;
  seen.add(error);
  try {
    let serialized: unknown;
    try {
      serialized = pino.stdSerializers.err(error);
    } catch {
      serialized = { name: error.name, message: error.message, stack: error.stack };
    }
    if (seen.has(serialized as object)) return REDACTED_VALUE;
    return redactValue(serialized, seen, depth + 1);
  } finally {
    seen.delete(error);
  }
}

function redactValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_LOG_VALUE_DEPTH || seen.has(value)) {
    return REDACTED_VALUE;
  }

  if (isErrorObject(value)) {
    return serializeErrorValue(value, seen, depth);
  }
  if (value instanceof Date) {
    return value;
  }
  if (value instanceof URL) {
    return redactSensitiveUrl(value.href);
  }
  if (value instanceof URLSearchParams) {
    return redactSensitiveUrl(`?${value.toString()}`).slice(1);
  }
  if (isBinaryValue(value)) {
    return REDACTED_VALUE;
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item: unknown) => redactValue(item, seen, depth + 1));
    }
    if (value instanceof Map) {
      const result: Record<string, unknown> = {};
      for (const [mapKey, mapValue] of value.entries()) {
        const key = String(mapKey);
        result[key] =
          isLogContainerKey(key) || isSensitiveKey(key)
            ? REDACTED_VALUE
            : redactValue(mapValue, seen, depth + 1);
      }
      return result;
    }
    if (value instanceof Set) {
      return Array.from(value, (item: unknown) => redactValue(item, seen, depth + 1));
    }
    if (typeof Headers !== 'undefined' && value instanceof Headers) {
      return REDACTED_VALUE;
    }
    if (isPlainObject(value)) {
      return redactObjectEntries(value, seen, depth);
    }
    // 其他类实例（含错误响应对象、第三方 SDK 对象等）只保留自有可枚举字段并递归脱敏，避免 toJSON 泄漏。
    return redactObjectEntries(value as Record<string, unknown>, seen, depth);
  } finally {
    seen.delete(value);
  }
}

/**
 * 递归脱敏结构化日志值：敏感键、字符串内容、Error、URL、Buffer、Header/请求体容器等。
 * 保留普通字段（如 storageType/sessionId/fileId/objectKey/requestId）与安全排查字段。
 */
export function redactLogValue<T>(value: T): T {
  return redactValue(value, new WeakSet<object>(), 0) as T;
}

/** 日志对象的 formatter：保留 req/res/err 交给专用序列化器处理，其余字段深度脱敏。 */
export function redactLogRecord(record: Record<string, unknown>): Record<string, unknown> {
  if (isErrorObject(record)) {
    return { err: record };
  }
  if (!isPlainObject(record) && !Array.isArray(record)) {
    return { value: redactLogValue(record) };
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (SERIALIZED_TOP_LEVEL_KEYS.has(key)) {
      result[key] = value;
      continue;
    }
    if (isLogContainerKey(key) || isSensitiveKey(key)) {
      result[key] = REDACTED_VALUE;
      continue;
    }
    result[key] = redactLogValue(value);
  }
  return result;
}

/** pino err 序列化器：对 pino-http 已序列化的错误对象与直接传入的 Error 均做脱敏。 */
export function serializeLogErrorForPino(value: unknown): unknown {
  return redactLogValue(value);
}

/** 日志消息脱敏（支持日志插值后的字符串）。 */
export function redactLogMessage(message: unknown): unknown {
  if (typeof message === 'string') {
    return redactSensitiveText(message);
  }
  return redactLogValue(message);
}

function splitLineEnding(line: string): { body: string; ending: string } {
  if (line.endsWith('\r\n')) return { body: line.slice(0, -2), ending: '\r\n' };
  if (line.endsWith('\n')) return { body: line.slice(0, -1), ending: '\n' };
  return { body: line, ending: '' };
}

/**
 * 最终日志行兜底脱敏：pino child logger 的 bindings 不经过 formatters.bindings，
 * 通过 streamWrite hook 对每行做结构化脱敏。
 * - 合法 JSON 行：JSON.parse 后递归脱敏对象（msg/err/req/嵌套字段/child bindings 等），
 *   再 JSON.stringify，保证输出始终是合法 JSON，且中文/转义字符不会被正则破坏；
 * - 非 JSON 行：按文本规则脱敏原样返回；
 * - JSON 形态但解析失败：包装为安全 JSON 对象并保留脱敏后的原始片段，避免输出坏 JSON。
 */
export function redactLogLine(line: string): string {
  if (line.length === 0) return line;
  const { body, ending } = splitLineEnding(line);
  const trimmed = body.trim();
  if (trimmed.length === 0) return line;

  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return `${redactSensitiveText(body)}${ending}`;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return `${JSON.stringify({
      level: 50,
      msg: '日志行 JSON 解析失败，已安全兜底',
      raw: redactSensitiveText(trimmed),
    })}${ending}`;
  }

  try {
    return `${JSON.stringify(redactLogValue(parsed))}${ending}`;
  } catch {
    return `${JSON.stringify({
      level: 50,
      msg: '日志行序列化失败，已安全兜底',
    })}${ending}`;
  }
}

/**
 * 清理任务/错误日志失败原因：脱敏、折叠空白并截断，避免泄露凭证或输出超长堆栈。
 */
export function sanitizeLogErrorReason(
  error: unknown,
  maxLength = LOG_ERROR_REASON_MAX_LENGTH,
): string {
  let raw: string;
  if (typeof error === 'string') {
    raw = error;
  } else if (error instanceof Error) {
    raw = error.message || error.name;
  } else if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    raw = (error as { message: string }).message;
  } else {
    try {
      raw = String(error);
    } catch {
      raw = '未知错误';
    }
  }

  const cleaned = redactSensitiveText(raw).replace(/\s+/g, ' ').trim();
  const fallback = cleaned.length > 0 ? cleaned : '未知错误';
  if (maxLength <= 0) return '';
  if (fallback.length <= maxLength) return fallback;
  return `${fallback.slice(0, Math.max(0, maxLength - 1))}…`;
}
