import * as path from 'node:path';
import { PROJECT_ROOT } from './config-paths';
import { OssConfigValidation, parseOssConfig } from './oss-config';

export const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENV_VALUES)[number];

export const LOG_LEVEL_VALUES = ['error', 'warn', 'info', 'debug', 'verbose'] as const;
export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];

export const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024;
export const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024;
export const MIN_CHUNK_SIZE = 1024;
export const MAX_CHUNK_SIZE = 1024 * 1024 * 1024;

/** 环境变量校验后得到的强类型配置（全部字段均已填充默认值）。 */
export interface ValidatedEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  LOG_LEVEL: LogLevel;
  DATABASE_URL: string;
  DB_POOL_SIZE: number;
  DATA_DIR: string;
  MAX_FILE_SIZE: number;
  CHUNK_SIZE: number;
  UPLOAD_MAX_FILES: number;
  UPLOAD_CHUNK_CONCURRENCY: number;
  UPLOAD_CHUNK_RETRY: number;
  AUTH_SESSION_TTL_DAYS: number;
  COOKIE_SECURE: boolean;
  UPLOAD_SESSION_TTL_DAYS: number;
  CLEANUP_CRON: string;
  MERGE_STALE_MINUTES: number;
  PAGE_SIZE: number;
  OSS_REGION: string | undefined;
  OSS_BUCKET: string | undefined;
  OSS_ENDPOINT: string | undefined;
  OSS_INTERNAL_ENDPOINT: string | undefined;
  OSS_USE_INTERNAL_ENDPOINT: boolean;
  OSS_CUSTOM_DOMAIN: string | undefined;
  OSS_CDN_DOMAIN: string | undefined;
  OSS_ACCESS_KEY_ID: string | undefined;
  OSS_ACCESS_KEY_SECRET: string | undefined;
  OSS_ROLE_ARN: string | undefined;
  OSS_UPLOAD_PREFIX: string;
  OSS_STS_DURATION_SECONDS: number;
  OSS_SIGNED_URL_TTL_SECONDS: number;
  /** OSS 配置校验结果（仅变量名与规则，不含配置值）；缺失/非法不阻止应用启动。 */
  OSS_CONFIG_VALIDATION: OssConfigValidation;
}

/**
 * 环境变量校验失败异常。
 * 错误信息仅包含变量名与校验规则，不包含任何配置值，避免泄露密码等敏感信息。
 */
export class EnvironmentValidationError extends Error {
  public readonly issues: string[];

  constructor(issues: string[]) {
    super(`环境变量配置校验失败：\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'EnvironmentValidationError';
    this.issues = issues;
    // 校验错误由启动入口输出可读提示，隐藏堆栈与明细属性，避免日志重复输出
    Object.defineProperty(this, 'issues', { enumerable: false });
    this.stack = undefined;
  }
}

type RawEnv = Record<string, unknown>;

interface IntegerRule {
  defaultValue: number;
  min: number;
  max: number;
}

function readText(raw: RawEnv, key: string): string | undefined {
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

function readInteger(raw: RawEnv, key: string, rule: IntegerRule, issues: string[]): number {
  const text = readText(raw, key);
  if (text === undefined) {
    return rule.defaultValue;
  }

  if (!/^-?\d+$/.test(text)) {
    issues.push(`${key} 必须是整数`);
    return rule.defaultValue;
  }

  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    issues.push(`${key} 超出安全整数范围`);
    return rule.defaultValue;
  }

  if (value < rule.min || value > rule.max) {
    issues.push(`${key} 必须在 ${rule.min} 到 ${rule.max} 之间`);
    return rule.defaultValue;
  }

  return value;
}

function readBoolean(raw: RawEnv, key: string, defaultValue: boolean, issues: string[]): boolean {
  const text = readText(raw, key);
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

  issues.push(`${key} 必须为 true 或 false`);
  return defaultValue;
}

function readEnum<T extends string>(
  raw: RawEnv,
  key: string,
  values: readonly T[],
  defaultValue: T,
  issues: string[],
): T {
  const text = readText(raw, key);
  if (text === undefined) {
    return defaultValue;
  }

  if ((values as readonly string[]).includes(text)) {
    return text as T;
  }

  issues.push(`${key} 必须是以下值之一：${values.join(' / ')}`);
  return defaultValue;
}

function validateDatabaseUrl(raw: RawEnv, issues: string[]): string {
  const text = readText(raw, 'DATABASE_URL');
  if (text === undefined) {
    issues.push(
      'DATABASE_URL 为必填项，格式为 mysql://用户:密码@主机:端口/数据库（请检查根目录 .env 或系统环境变量）',
    );
    return '';
  }

  let valid = false;
  try {
    const url = new URL(text);
    valid =
      url.protocol === 'mysql:' &&
      url.hostname.length > 0 &&
      url.pathname.replace(/^\//, '').length > 0;
  } catch {
    valid = false;
  }

  if (!valid) {
    // 注意：不回显原始连接串，避免泄露其中的密码
    issues.push('DATABASE_URL 必须是合法的 MySQL 连接串（mysql://用户:密码@主机:端口/数据库）');
    return '';
  }

  return text;
}

function validateDataDir(raw: RawEnv, issues: string[]): string {
  const text = readText(raw, 'DATA_DIR') ?? './data';

  if (text.includes('\0')) {
    issues.push('DATA_DIR 不能包含空字符');
    return path.resolve(PROJECT_ROOT, 'data');
  }

  return path.isAbsolute(text) ? path.normalize(text) : path.resolve(PROJECT_ROOT, text);
}

function validateCleanupCron(raw: RawEnv, issues: string[]): string {
  const text = readText(raw, 'CLEANUP_CRON') ?? '0 * * * *';
  const fields = text.split(/\s+/);
  const fieldPattern = /^[0-9*/,\-?LW#]+$/i;
  const valid =
    (fields.length === 5 || fields.length === 6) &&
    fields.every((field) => fieldPattern.test(field));

  if (!valid) {
    issues.push('CLEANUP_CRON 必须是合法的 5 段或 6 段 cron 表达式');
  }

  return text;
}

/**
 * 校验并规范化环境变量。
 * 收集全部问题后一次性抛出，报错信息不包含任何原始配置值。
 */
export function validateEnvironment(raw: RawEnv): ValidatedEnv {
  const issues: string[] = [];

  const nodeEnv = readEnum(raw, 'NODE_ENV', NODE_ENV_VALUES, 'development', issues);
  const port = readInteger(raw, 'PORT', { defaultValue: 3000, min: 1, max: 65535 }, issues);
  const logLevel = readEnum(raw, 'LOG_LEVEL', LOG_LEVEL_VALUES, 'info', issues);
  const databaseUrl = validateDatabaseUrl(raw, issues);
  const dbPoolSize = readInteger(
    raw,
    'DB_POOL_SIZE',
    { defaultValue: 10, min: 1, max: 100 },
    issues,
  );
  const dataDir = validateDataDir(raw, issues);
  const maxFileSize = readInteger(
    raw,
    'MAX_FILE_SIZE',
    { defaultValue: DEFAULT_MAX_FILE_SIZE, min: 1, max: Number.MAX_SAFE_INTEGER },
    issues,
  );
  const chunkSize = readInteger(
    raw,
    'CHUNK_SIZE',
    { defaultValue: DEFAULT_CHUNK_SIZE, min: MIN_CHUNK_SIZE, max: MAX_CHUNK_SIZE },
    issues,
  );
  const uploadMaxFiles = readInteger(
    raw,
    'UPLOAD_MAX_FILES',
    { defaultValue: 3, min: 1, max: 32 },
    issues,
  );
  const uploadChunkConcurrency = readInteger(
    raw,
    'UPLOAD_CHUNK_CONCURRENCY',
    { defaultValue: 3, min: 1, max: 32 },
    issues,
  );
  const uploadChunkRetry = readInteger(
    raw,
    'UPLOAD_CHUNK_RETRY',
    { defaultValue: 3, min: 0, max: 10 },
    issues,
  );
  const authSessionTtlDays = readInteger(
    raw,
    'AUTH_SESSION_TTL_DAYS',
    { defaultValue: 7, min: 1, max: 365 },
    issues,
  );
  const cookieSecure = readBoolean(raw, 'COOKIE_SECURE', false, issues);
  const uploadSessionTtlDays = readInteger(
    raw,
    'UPLOAD_SESSION_TTL_DAYS',
    { defaultValue: 7, min: 1, max: 365 },
    issues,
  );
  const cleanupCron = validateCleanupCron(raw, issues);
  const mergeStaleMinutes = readInteger(
    raw,
    'MERGE_STALE_MINUTES',
    { defaultValue: 30, min: 1, max: 1440 },
    issues,
  );
  const pageSize = readInteger(raw, 'PAGE_SIZE', { defaultValue: 20, min: 1, max: 100 }, issues);

  if (issues.length > 0) {
    throw new EnvironmentValidationError(issues);
  }

  // OSS 配置允许缺失或格式非法：不阻止启动，问题记录在 validation 中供启动自检/健康检查/设置页使用
  const { config: ossConfig, validation: ossValidation } = parseOssConfig(raw, { nodeEnv });

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    LOG_LEVEL: logLevel,
    DATABASE_URL: databaseUrl,
    DB_POOL_SIZE: dbPoolSize,
    DATA_DIR: dataDir,
    MAX_FILE_SIZE: maxFileSize,
    CHUNK_SIZE: chunkSize,
    UPLOAD_MAX_FILES: uploadMaxFiles,
    UPLOAD_CHUNK_CONCURRENCY: uploadChunkConcurrency,
    UPLOAD_CHUNK_RETRY: uploadChunkRetry,
    AUTH_SESSION_TTL_DAYS: authSessionTtlDays,
    COOKIE_SECURE: cookieSecure,
    UPLOAD_SESSION_TTL_DAYS: uploadSessionTtlDays,
    CLEANUP_CRON: cleanupCron,
    MERGE_STALE_MINUTES: mergeStaleMinutes,
    PAGE_SIZE: pageSize,
    OSS_REGION: ossConfig.region,
    OSS_BUCKET: ossConfig.bucket,
    OSS_ENDPOINT: ossConfig.endpoint,
    OSS_INTERNAL_ENDPOINT: ossConfig.internalEndpoint,
    OSS_USE_INTERNAL_ENDPOINT: ossConfig.useInternalEndpoint,
    OSS_CUSTOM_DOMAIN: ossConfig.customDomain,
    OSS_CDN_DOMAIN: ossConfig.cdnDomain,
    OSS_ACCESS_KEY_ID: ossConfig.accessKeyId,
    OSS_ACCESS_KEY_SECRET: ossConfig.accessKeySecret,
    OSS_ROLE_ARN: ossConfig.roleArn,
    OSS_UPLOAD_PREFIX: ossConfig.uploadPrefix,
    OSS_STS_DURATION_SECONDS: ossConfig.stsDurationSeconds,
    OSS_SIGNED_URL_TTL_SECONDS: ossConfig.signedUrlTtlSeconds,
    OSS_CONFIG_VALIDATION: ossValidation,
  };
}
