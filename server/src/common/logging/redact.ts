/** 日志与错误文本统一脱敏占位符。 */
export const REDACTED_VALUE = '[REDACTED]';

/** 可选 `x-oss-` / `oss-` 前缀，同时兼容 `OSSAccessKeyId`、`x-oss-security-token` 等写法。 */
const OSS_KEY_PREFIX = '(?:(?:x[-_])?oss[-_]?)?';

/**
 * 敏感字段名（大小写不敏感）。覆盖 OSS/STS 凭证、签名参数、Authorization、Cookie、密码等；
 * 同时兼容 snake_case、kebab-case、`x-oss-*` 敏感头与常见的 `OSSAccessKeyId` 写法。
 */
const SENSITIVE_KEY_SOURCE = [
  'authorization',
  'proxy-authorization',
  `${OSS_KEY_PREFIX}security[-_]?token`,
  `${OSS_KEY_PREFIX}signature(?:[-_]?version)?`,
  `${OSS_KEY_PREFIX}credential`,
  `${OSS_KEY_PREFIX}access[-_]?key[-_]?(?:id|secret)`,
  'cookie',
  'set[-_]?cookie',
  '(?:access|refresh|id|session|auth|csrf|xsrf)[-_]?token',
  '(?:[a-z0-9]+[-_])*(?:password|passwd|passphrase)(?:[-_]?(?:hash|key|digest|value))?',
  // 兼容 oldPassword/confirmPassword/apiToken/clientSecret 等驼峰键名。
  '[a-z0-9]*(?:password|passwd|passphrase)(?:[-_]?(?:hash|key|digest|value))?',
  '(?:[a-z0-9]+[-_])*(?:secret|token)(?:[-_]?(?:key|id|hash|value))?',
  '[a-z0-9]*(?:secret|token)(?:[-_]?(?:key|id|hash|value))?',
].join('|');

/** 匹配方括号数组值，允许引号内出现 `]`、`[`、转义字符与换行，避免提前截断泄漏尾部。 */
const ARRAY_VALUE_PATTERN = String.raw`\[(?:[^\[\]"']|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')*\]`;

/** 兼容裸键、`key[]`/`key[0]` 以及 `headers["key"]`/`headers['key']`（含转义引号/空格）形式的键后缀。 */
const KEY_SUFFIX_SOURCE = String.raw`(?:\[\d*\]|\\?["']?\s*\](?:\s*\[\d*\])?)?`;

const HEADER_KEY_SOURCE = 'authorization|proxy-authorization|cookie|set[-_]?cookie';

const XML_SENSITIVE_TAG_PATTERN = new RegExp(
  `<(${SENSITIVE_KEY_SOURCE})(\\s[^>]*)?>([\\s\\S]*?)</\\1\\s*>`,
  'gi',
);
const JSON_ARRAY_PAIR_PATTERN = new RegExp(
  `"(${SENSITIVE_KEY_SOURCE})"\\s*:\\s*${ARRAY_VALUE_PATTERN}`,
  'gi',
);
const SINGLE_QUOTED_ARRAY_PAIR_PATTERN = new RegExp(
  `'(${SENSITIVE_KEY_SOURCE})'\\s*:\\s*${ARRAY_VALUE_PATTERN}`,
  'gi',
);
const JSON_PAIR_PATTERN = new RegExp(`"(${SENSITIVE_KEY_SOURCE})"\\s*:\\s*"([^"]*)"`, 'gi');
const SINGLE_QUOTED_PAIR_PATTERN = new RegExp(
  `'(${SENSITIVE_KEY_SOURCE})'\\s*:\\s*'([^']*)'`,
  'gi',
);

/**
 * Authorization / Cookie 等头部值单元：
 * - 支持引号字符串（含反斜杠转义）、数组与其他非换行字符；
 * - 仅在逗号后紧跟下一个 `key:`/`key=` 时停止，避免只脱敏引号内片段而泄漏尾串，
 *   同时不吞掉 JS/JSON 风格对象中的后续字段。
 */
const HEADER_VALUE_UNIT_SOURCE = String.raw`"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(?!,\s*(?:\\?["']?[A-Za-z0-9_.-]+\\?["']?\s*\]?\s*[:=]))[^\r\n]`;
/** Authorization / Cookie 头的值优先整体脱敏到行尾或下一个字段边界。 */
const HEADER_VALUE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9])(${HEADER_KEY_SOURCE})(${KEY_SUFFIX_SOURCE})(\\s*[:=]\\s*)(?!\\[REDACTED\\])((?:${ARRAY_VALUE_PATTERN}|${HEADER_VALUE_UNIT_SOURCE})+)`,
  'gi',
);

/** 查询参数与 logfmt/JSON 风格的 `key=value` / `key: value` 赋值（支持带引号/方括号键与数组值）。 */
const KEY_VALUE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9])((?:${SENSITIVE_KEY_SOURCE})${KEY_SUFFIX_SOURCE})(\\s*[:=]\\s*)(?!\\[REDACTED\\])("[^"]*"|'[^']*'|${ARRAY_VALUE_PATTERN}|[^\\s,;&"'{}<>#]+)`,
  'gi',
);

const SENSITIVE_KEY_ONLY_PATTERN = new RegExp(`^(?:${SENSITIVE_KEY_SOURCE})$`, 'i');

/** 判断结构化字段名是否属于敏感字段（支持 `key[]` / `key[0]` 查询数组写法）。 */
export function isSensitiveKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length === 0) return false;
  if (SENSITIVE_KEY_ONLY_PATTERN.test(trimmed)) return true;
  const withoutIndexes = trimmed.replace(/(?:\[\d*\])+$/, '');
  return withoutIndexes !== trimmed && SENSITIVE_KEY_ONLY_PATTERN.test(withoutIndexes);
}

function isSensitiveQueryKey(rawKey: string): boolean {
  let decoded = rawKey;
  try {
    decoded = decodeURIComponent(rawKey.replace(/\+/g, ' '));
  } catch {
    decoded = rawKey;
  }
  return isSensitiveKey(decoded);
}

/**
 * 对请求 URL 做日志脱敏：保留路径与非敏感查询参数，敏感查询参数值替换为占位符。
 * 同时处理 URL 内嵌的 `user:password@` 与文本形式的凭证/签名。
 */
export function redactSensitiveUrl(url: string): string {
  const withoutCredentials = url.replace(
    /^([a-z][a-z0-9+.-]*:\/\/)([^/@\s:]+):([^/@\s]+)@/i,
    `$1$2:${REDACTED_VALUE}@`,
  );
  const hashIndex = withoutCredentials.indexOf('#');
  const hash = hashIndex >= 0 ? withoutCredentials.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? withoutCredentials.slice(0, hashIndex) : withoutCredentials;
  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex < 0) return redactSensitiveText(`${beforeHash}${hash}`);

  const base = beforeHash.slice(0, queryIndex);
  const query = beforeHash.slice(queryIndex + 1);
  if (query.length === 0) return redactSensitiveText(`${base}?${hash}`);

  const redactedQuery = query
    .split('&')
    .map((segment) => {
      if (segment.length === 0) return segment;
      const equalsIndex = segment.indexOf('=');
      const rawKey = equalsIndex >= 0 ? segment.slice(0, equalsIndex) : segment;
      if (!isSensitiveQueryKey(rawKey)) return segment;
      return `${rawKey}=${REDACTED_VALUE}`;
    })
    .join('&');
  return redactSensitiveText(`${base}?${redactedQuery}${hash}`);
}

/** 阿里云永久/临时 AccessKey ID、STS 凭证及 `AccessKeyId:Signature` 形式的鉴权串。 */
const ACCESS_KEY_TOKEN_PATTERNS: readonly RegExp[] = [
  /\bLTAI[A-Za-z0-9_-]{6,}(?::[^\s,;"'}]+)?/gi,
  /\bSTS\.[A-Za-z0-9._-]{6,}(?::[^\s,;"'}]+)?/gi,
];

function preserveQuotes(value: string): string {
  if (value.length >= 2) {
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote)) {
      return `${quote}${REDACTED_VALUE}${quote}`;
    }
  }
  return REDACTED_VALUE;
}

/** 对日志/错误文本中的 MySQL 连接串与 OSS/STS 敏感信息做脱敏。 */
export function redactSensitiveText(text: string): string {
  let result = text.replace(/mysql:\/\/[^\s"'`]+/gi, 'mysql://***');

  result = result.replace(
    XML_SENSITIVE_TAG_PATTERN,
    (_match: string, tagName: string, attributes: string | undefined) =>
      `<${tagName}${attributes ?? ''}>${REDACTED_VALUE}</${tagName}>`,
  );
  result = result.replace(
    JSON_ARRAY_PAIR_PATTERN,
    (_match: string, key: string) => `"${key}":["${REDACTED_VALUE}"]`,
  );
  result = result.replace(
    SINGLE_QUOTED_ARRAY_PAIR_PATTERN,
    (_match: string, key: string) => `'${key}':['${REDACTED_VALUE}']`,
  );
  result = result.replace(
    JSON_PAIR_PATTERN,
    (_match: string, key: string) => `"${key}":"${REDACTED_VALUE}"`,
  );
  result = result.replace(
    SINGLE_QUOTED_PAIR_PATTERN,
    (_match: string, key: string) => `'${key}':'${REDACTED_VALUE}'`,
  );
  result = result.replace(
    HEADER_VALUE_PATTERN,
    (_match: string, key: string, keySuffix: string, separator: string, value: string) =>
      `${key}${keySuffix}${separator}${preserveQuotes(value)}`,
  );
  result = result.replace(
    KEY_VALUE_PATTERN,
    (_match: string, key: string, separator: string, value: string) =>
      `${key}${separator}${preserveQuotes(value)}`,
  );
  for (const pattern of ACCESS_KEY_TOKEN_PATTERNS) {
    result = result.replace(pattern, REDACTED_VALUE);
  }
  return result;
}

/** 对堆栈文本做敏感信息脱敏。 */
export function redactStack(stack?: string): string | undefined {
  return stack ? redactSensitiveText(stack) : stack;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/** 允许保留结构的最大嵌套深度；超深或循环引用的部分直接脱敏替换，绝不原样返回。 */
const MAX_REDACT_VALUE_DEPTH = 32;

function redactValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (typeof value !== 'object' || value === null) return value;
  if (!Array.isArray(value) && !isPlainObject(value)) return value;
  if (depth >= MAX_REDACT_VALUE_DEPTH || seen.has(value)) {
    return REDACTED_VALUE;
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item: unknown) => redactValue(item, seen, depth + 1));
    }
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_ONLY_PATTERN.test(key)
        ? REDACTED_VALUE
        : redactValue(item, seen, depth + 1);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

/**
 * 递归处理结构化数据（如错误 details）：敏感字段整体替换，普通字符串按文本规则脱敏。
 * 仅遍历数组与普通对象，保留 Date/Buffer 等非普通对象原样；循环引用与超深对象替换为占位符。
 */
export function redactSensitiveValue<T>(value: T): T {
  return redactValue(value, new WeakSet<object>(), 0) as T;
}
