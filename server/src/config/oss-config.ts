/**
 * 阿里云 OSS 配置解析与校验。
 * 校验错误仅包含变量名与规则，不包含任何配置值，避免泄露 AccessKey、Secret 等信息。
 */

export type StorageMode = 'LOCAL' | 'OSS';

export const DEFAULT_OSS_UPLOAD_PREFIX = 'dev/';
export const PRODUCTION_OSS_UPLOAD_PREFIX = 'arkiv/';
export const DEFAULT_OSS_STS_DURATION_SECONDS = 3600;
export const MIN_OSS_STS_DURATION_SECONDS = 900;
export const MAX_OSS_STS_DURATION_SECONDS = 3600;
export const DEFAULT_OSS_SIGNED_URL_TTL_SECONDS = 3600;
export const MIN_OSS_SIGNED_URL_TTL_SECONDS = 60;
export const MAX_OSS_SIGNED_URL_TTL_SECONDS = 86400;

/** OSS 模式必填的变量（顺序用于缺失列表输出）。 */
export const OSS_REQUIRED_VARIABLES = [
  'OSS_REGION',
  'OSS_BUCKET',
  'OSS_ENDPOINT',
  'OSS_CUSTOM_DOMAIN',
  'OSS_ACCESS_KEY_ID',
  'OSS_ACCESS_KEY_SECRET',
  'OSS_ROLE_ARN',
] as const;

export type OssRequiredVariable = (typeof OSS_REQUIRED_VARIABLES)[number];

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

export interface OssConfigValidation {
  /** OSS 模式配置完整且全部合法（必填齐全且无非法项）。 */
  complete: boolean;
  /** 已配置项无格式/范围/条件错误（不要求必填齐全）。 */
  valid: boolean;
  /** OSS 模式必填但缺失的变量名。 */
  missingVariables: OssRequiredVariable[];
  /** 已配置但格式/范围/条件非法的问题（仅变量名与规则）。 */
  issues: OssConfigIssue[];
}

export interface OssConfig {
  region: string | undefined;
  bucket: string | undefined;
  endpoint: string | undefined;
  internalEndpoint: string | undefined;
  useInternalEndpoint: boolean;
  customDomain: string | undefined;
  cdnDomain: string | undefined;
  accessKeyId: string | undefined;
  accessKeySecret: string | undefined;
  roleArn: string | undefined;
  uploadPrefix: string;
  stsDurationSeconds: number;
  signedUrlTtlSeconds: number;
}

export interface ParsedOssConfig {
  config: OssConfig;
  validation: OssConfigValidation;
}

export interface ParseOssConfigOptions {
  nodeEnv?: string;
}

export type OssUploadPrefixResult = { ok: true; value: string } | { ok: false; rule: string };

type RawEnv = Record<string, unknown>;

const REGION_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const ROLE_ARN_PATTERN = /^acs:ram::\d{1,20}:role\/[A-Za-z0-9._@-]{1,64}$/;

/** 检测控制字符（含空字符）；不使用控制字符正则，避免不必要的转义歧义。 */
function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function hasWhitespaceOrControl(text: string): boolean {
  return hasControlChars(text) || /\s/.test(text);
}

function readRawText(raw: RawEnv, key: string): string | undefined {
  const value = raw[key];
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const text = value.trim();
  return text === '' ? undefined : text;
}

/**
 * 规范化 OSS 对象键前缀：去掉开头 `/`、补齐结尾 `/`。
 * 拒绝路径穿越 `..`、控制字符/空字符、通配符/路径字符（`*`、`?`、`\`、`#`，
 * 与 STS Session Policy 及 OSS 对象键规则一致）以及规范化后为空的前缀。
 */
export function normalizeOssUploadPrefix(input: string): OssUploadPrefixResult {
  if (hasControlChars(input)) {
    return { ok: false, rule: '不能包含控制字符或空字符' };
  }
  if (input.includes('..')) {
    return { ok: false, rule: '不能包含路径穿越片段 ..' };
  }
  if (/[*?\\#]/.test(input)) {
    return { ok: false, rule: '不能包含通配符或路径字符（*、?、\\、#）' };
  }
  const withoutLeadingSlash = input.replace(/^\/+/, '');
  if (withoutLeadingSlash.length === 0) {
    return { ok: false, rule: '不能为空' };
  }
  const value = withoutLeadingSlash.endsWith('/') ? withoutLeadingSlash : `${withoutLeadingSlash}/`;
  return { ok: true, value };
}

/** 解析并校验 Endpoint/CustomDomain URL；返回规范化 origin，非法返回 null。 */
function parseOriginUrl(text: string, requireHttps: boolean): string | null {
  if (hasWhitespaceOrControl(text) || text.includes('?') || text.includes('#')) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (requireHttps) {
    if (url.protocol !== 'https:') {
      return null;
    }
  } else if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.hostname.length === 0) {
    return null;
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return null;
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    return null;
  }
  return url.origin;
}

function readOssBoolean(
  raw: RawEnv,
  key: 'OSS_USE_INTERNAL_ENDPOINT',
  defaultValue: boolean,
  issues: OssConfigIssue[],
): boolean {
  const text = readRawText(raw, key);
  if (text === undefined) {
    return defaultValue;
  }
  const normalized = text.toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  issues.push({ variable: key, rule: '必须为 true 或 false' });
  return defaultValue;
}

function readOssInteger(
  raw: RawEnv,
  key: 'OSS_STS_DURATION_SECONDS' | 'OSS_SIGNED_URL_TTL_SECONDS',
  rule: { defaultValue: number; min: number; max: number },
  issues: OssConfigIssue[],
): number {
  const text = readRawText(raw, key);
  if (text === undefined) {
    return rule.defaultValue;
  }
  if (!/^-?\d+$/.test(text)) {
    issues.push({ variable: key, rule: '必须是整数' });
    return rule.defaultValue;
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    issues.push({ variable: key, rule: '超出安全整数范围' });
    return rule.defaultValue;
  }
  if (value < rule.min || value > rule.max) {
    issues.push({ variable: key, rule: `必须在 ${rule.min} 到 ${rule.max} 之间` });
    return rule.defaultValue;
  }
  return value;
}

function readRequiredOssText(
  raw: RawEnv,
  key: OssRequiredVariable,
  rule: string,
  validate: (text: string) => string | null,
  missing: OssRequiredVariable[],
  issues: OssConfigIssue[],
): string | undefined {
  const text = readRawText(raw, key);
  if (text === undefined) {
    missing.push(key);
    return undefined;
  }
  const value = validate(text);
  if (value === null) {
    issues.push({ variable: key, rule });
    return undefined;
  }
  return value;
}

function validatePlainSecret(text: string): string | null {
  if (hasWhitespaceOrControl(text)) {
    return null;
  }
  return text;
}

/**
 * 解析并校验全部 OSS 变量。
 * 本函数不抛出异常：OSS 配置缺失/非法仅体现在 validation 中，由调用方按当前存储模式决定是否可用。
 */
export function parseOssConfig(raw: RawEnv, options: ParseOssConfigOptions = {}): ParsedOssConfig {
  const nodeEnv = options.nodeEnv ?? readRawText(raw, 'NODE_ENV') ?? 'development';
  const isProduction = nodeEnv === 'production';
  const issues: OssConfigIssue[] = [];
  const missing: OssRequiredVariable[] = [];

  const region = readRequiredOssText(
    raw,
    'OSS_REGION',
    '必须是合法的 OSS 区域标识（小写字母、数字与短横线）',
    (text) => (REGION_PATTERN.test(text) && text.length <= 64 ? text : null),
    missing,
    issues,
  );
  const bucket = readRequiredOssText(
    raw,
    'OSS_BUCKET',
    '必须符合 OSS Bucket 命名规则（3–63 位小写字母、数字或短横线，且不能以短横线开头或结尾）',
    (text) => (BUCKET_PATTERN.test(text) ? text : null),
    missing,
    issues,
  );
  const endpoint = readRequiredOssText(
    raw,
    'OSS_ENDPOINT',
    '必须是合法的 http/https URL（仅包含协议、主机与可选端口，不包含路径、查询或认证信息）',
    (text) => parseOriginUrl(text, false),
    missing,
    issues,
  );
  const customDomain = readRequiredOssText(
    raw,
    'OSS_CUSTOM_DOMAIN',
    '必须是合法的 HTTPS 地址且不带结尾 /（不包含路径、查询或认证信息）',
    (text) => {
      if (text.endsWith('/')) {
        return null;
      }
      return parseOriginUrl(text, true);
    },
    missing,
    issues,
  );
  const rawCdnDomain = readRawText(raw, 'OSS_CDN_DOMAIN');
  let cdnDomain: string | undefined;
  if (rawCdnDomain !== undefined) {
    const parsedCdnDomain = rawCdnDomain.endsWith('/') ? null : parseOriginUrl(rawCdnDomain, true);
    if (parsedCdnDomain === null) {
      issues.push({
        variable: 'OSS_CDN_DOMAIN',
        rule: '必须是合法的 HTTPS 地址且不带结尾 /（不包含路径、查询或认证信息）',
      });
    } else {
      cdnDomain = parsedCdnDomain;
    }
  }
  const accessKeyId = readRequiredOssText(
    raw,
    'OSS_ACCESS_KEY_ID',
    '不能包含空白或控制字符',
    validatePlainSecret,
    missing,
    issues,
  );
  const accessKeySecret = readRequiredOssText(
    raw,
    'OSS_ACCESS_KEY_SECRET',
    '不能包含空白或控制字符',
    validatePlainSecret,
    missing,
    issues,
  );
  const roleArn = readRequiredOssText(
    raw,
    'OSS_ROLE_ARN',
    '必须是合法的 RAM 角色 ARN（acs:ram::<账号ID>:role/<角色名>）',
    (text) => (ROLE_ARN_PATTERN.test(text) ? text : null),
    missing,
    issues,
  );

  const useInternalEndpoint = readOssBoolean(raw, 'OSS_USE_INTERNAL_ENDPOINT', false, issues);
  const rawInternalEndpoint = readRawText(raw, 'OSS_INTERNAL_ENDPOINT');
  let internalEndpoint: string | undefined;
  if (rawInternalEndpoint !== undefined) {
    const parsed = parseOriginUrl(rawInternalEndpoint, false);
    if (parsed === null) {
      issues.push({
        variable: 'OSS_INTERNAL_ENDPOINT',
        rule: '必须是合法的 http/https URL（仅包含协议、主机与可选端口，不包含路径、查询或认证信息）',
      });
    } else {
      internalEndpoint = parsed;
    }
  } else if (useInternalEndpoint) {
    issues.push({
      variable: 'OSS_INTERNAL_ENDPOINT',
      rule: '启用 OSS_USE_INTERNAL_ENDPOINT 时必须配置合法的内网 Endpoint http/https URL',
    });
  }

  const defaultUploadPrefix = isProduction
    ? PRODUCTION_OSS_UPLOAD_PREFIX
    : DEFAULT_OSS_UPLOAD_PREFIX;
  let uploadPrefix = defaultUploadPrefix;
  const rawUploadPrefix = readRawText(raw, 'OSS_UPLOAD_PREFIX');
  if (rawUploadPrefix !== undefined) {
    const normalized = normalizeOssUploadPrefix(rawUploadPrefix);
    if (!normalized.ok) {
      issues.push({ variable: 'OSS_UPLOAD_PREFIX', rule: normalized.rule });
    } else if (isProduction && normalized.value !== PRODUCTION_OSS_UPLOAD_PREFIX) {
      issues.push({
        variable: 'OSS_UPLOAD_PREFIX',
        rule: `生产环境必须使用 ${PRODUCTION_OSS_UPLOAD_PREFIX} 前缀（本地开发使用 ${DEFAULT_OSS_UPLOAD_PREFIX}）`,
      });
    } else {
      uploadPrefix = normalized.value;
    }
  }

  const stsDurationSeconds = readOssInteger(
    raw,
    'OSS_STS_DURATION_SECONDS',
    {
      defaultValue: DEFAULT_OSS_STS_DURATION_SECONDS,
      min: MIN_OSS_STS_DURATION_SECONDS,
      max: MAX_OSS_STS_DURATION_SECONDS,
    },
    issues,
  );
  const signedUrlTtlSeconds = readOssInteger(
    raw,
    'OSS_SIGNED_URL_TTL_SECONDS',
    {
      defaultValue: DEFAULT_OSS_SIGNED_URL_TTL_SECONDS,
      min: MIN_OSS_SIGNED_URL_TTL_SECONDS,
      max: MAX_OSS_SIGNED_URL_TTL_SECONDS,
    },
    issues,
  );

  const valid = issues.length === 0;
  const complete = valid && missing.length === 0;

  return {
    config: {
      region,
      bucket,
      endpoint,
      internalEndpoint,
      useInternalEndpoint,
      customDomain,
      cdnDomain,
      accessKeyId,
      accessKeySecret,
      roleArn,
      uploadPrefix,
      stsDurationSeconds,
      signedUrlTtlSeconds,
    },
    validation: {
      complete,
      valid,
      missingVariables: missing,
      issues,
    },
  };
}

/** 仅返回校验结果（便于设置页/健康检查复用）。 */
export function validateOssConfig(
  raw: RawEnv,
  options: ParseOssConfigOptions = {},
): OssConfigValidation {
  return parseOssConfig(raw, options).validation;
}

/**
 * 判断当前存储模式下 OSS 配置是否就绪：
 * LOCAL 模式不依赖 OSS 配置，恒为就绪；OSS 模式要求必填齐全且全部合法。
 */
export function isOssConfigReady(validation: OssConfigValidation, mode: StorageMode): boolean {
  return mode === 'LOCAL' ? true : validation.complete;
}
