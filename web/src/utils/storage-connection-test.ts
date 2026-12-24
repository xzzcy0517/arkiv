import type { StorageConnectionTestStep } from '../types';

/** OSS 连接测试成功但响应未包含 message 时的兜底文案。 */
export const DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE = 'OSS 连接测试成功';

/** OSS 连接测试失败且无法获取接口原因时的兜底文案。 */
export const DEFAULT_STORAGE_TEST_ERROR_MESSAGE = 'OSS 连接测试失败，请稍后重试';

/** 保存存储模式失败且无法获取接口原因时的兜底文案。 */
export const DEFAULT_STORAGE_SAVE_ERROR_MESSAGE = '保存存储模式失败，请稍后重试';

/** 失败展示信息：仅包含经白名单校验与脱敏的安全字段，绝不包含任何密钥或签名。 */
export interface StorageConnectionTestErrorInfo {
  message: string;
  /** 统一错误码（如 STORAGE_NOT_CONFIGURED / OSS_STS_FAILED / TIMEOUT） */
  code?: string;
  /** 失败步骤（仅允许服务端定义的步骤值） */
  step?: StorageConnectionTestStep;
  /** 安全的 OSS 错误码（如 AccessDenied / NoSuchBucket） */
  ossCode?: string;
  /** 安全的 RequestId */
  requestId?: string;
  /** 缺失的 OSS 必填变量名（仅变量名） */
  missingVariables?: string[];
  /** 配置问题（仅变量名与规则） */
  issues?: Array<{ variable: string; rule: string }>;
}

const MAX_MESSAGE_LENGTH = 500;
const MAX_RULE_LENGTH = 200;
const MAX_LIST_ITEMS = 20;

const TEST_STEPS: ReadonlySet<string> = new Set<StorageConnectionTestStep>([
  'config',
  'sts',
  'write',
  'read',
  'delete',
]);

const UNIFIED_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{1,63}$/;
const OSS_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const OSS_VARIABLE_PATTERN = /^OSS_[A-Z0-9_]{1,64}$/;

/**
 * 前端展示前的兜底脱敏：即使服务端异常地回显了凭证/签名，也不在页面中渲染。
 * 与后端日志脱敏规则保持相近的保守策略。
 */
function redactSensitiveText(text: string): string {
  return text
    .replace(
      /https?:\/\/[^\s"'<>，；。、）)\]]*?(?:signature|ossaccesskeyid|security-token|x-oss-credential|x-oss-signature)=[^\s"'<>，；。、）)\]]*/gi,
      '[已隐藏链接]',
    )
    .replace(
      /\b(?:authorization|proxy-authorization|x-oss-security-token|security-token|cookie)\s*[:=]\s*[^\r\n]+/gi,
      '[已隐藏]',
    )
    .replace(
      /["']?(?:accessKeyId|accessKeySecret|securityToken|OSSAccessKeyId|Signature)["']?\s*[:=]\s*["']?[^\s,;&"'，；。、）)\]]+["']?/gi,
      '[已隐藏]',
    )
    .replace(/\bOSS\s+[A-Za-z0-9._-]+:[^\s,;&"'，；。、）)\]]+/g, '[已隐藏]')
    .replace(/\bLTAI[A-Za-z0-9]{8,}\b/g, '[已隐藏]')
    .replace(/\bSTS\.[A-Za-z0-9._-]{6,}\b/g, '[已隐藏]');
}

/** 移除除常规空白外的控制字符，避免异常响应把控制序列渲染到页面。 */
function stripControlCharacters(text: string): string {
  let result = '';
  for (const char of text) {
    const code = char.charCodeAt(0);
    const isControl =
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    if (!isControl) {
      result += char;
    }
  }
  return result;
}

function normalizeDisplayText(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const cleaned = stripControlCharacters(redactSensitiveText(value)).replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return fallback;
  }
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 校验并规范化安全的标识符；若命中脱敏规则（例如误把密钥当错误码）则丢弃。 */
function sanitizeIdentifier(value: unknown, pattern: RegExp): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!pattern.test(trimmed)) {
    return undefined;
  }
  if (redactSensitiveText(trimmed) !== trimmed) {
    return undefined;
  }
  return trimmed;
}

function readIdentifier(
  record: Record<string, unknown>,
  keys: readonly string[],
  pattern: RegExp,
): string | undefined {
  for (const key of keys) {
    const parsed = sanitizeIdentifier(record[key], pattern);
    if (parsed) {
      return parsed;
    }
  }
  return undefined;
}

function parseVariableNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (result.length >= MAX_LIST_ITEMS) {
      break;
    }
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!OSS_VARIABLE_PATTERN.test(trimmed) || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result.length > 0 ? result : undefined;
}

function parseIssues(value: unknown): Array<{ variable: string; rule: string }> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const result: Array<{ variable: string; rule: string }> = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (result.length >= MAX_LIST_ITEMS) {
      break;
    }
    if (!isRecord(item)) {
      continue;
    }
    const variable = typeof item.variable === 'string' ? item.variable.trim() : '';
    if (!OSS_VARIABLE_PATTERN.test(variable)) {
      continue;
    }
    const rule = normalizeDisplayText(item.rule, '', MAX_RULE_LENGTH);
    if (!rule) {
      continue;
    }
    const key = `${variable}:${rule}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({ variable, rule });
  }
  return result.length > 0 ? result : undefined;
}

type ParsedErrorDetails = Pick<
  StorageConnectionTestErrorInfo,
  'step' | 'ossCode' | 'requestId' | 'missingVariables' | 'issues'
>;

function parseDetails(raw: unknown): ParsedErrorDetails {
  if (!isRecord(raw)) {
    return {};
  }
  const rawStep = typeof raw.step === 'string' ? raw.step.trim().toLowerCase() : '';
  const step = TEST_STEPS.has(rawStep) ? (rawStep as StorageConnectionTestStep) : undefined;
  // 兼容服务端 camelCase 与历史/代理可能使用的 PascalCase 字段名
  const ossCode = readIdentifier(raw, ['ossCode', 'OSSCode'], OSS_CODE_PATTERN);
  const requestId = readIdentifier(
    raw,
    ['requestId', 'RequestId', 'requestID'],
    REQUEST_ID_PATTERN,
  );
  const missingVariables = parseVariableNames(raw.missingVariables);
  const issues = parseIssues(raw.issues);
  return {
    ...(step ? { step } : {}),
    ...(ossCode ? { ossCode } : {}),
    ...(requestId ? { requestId } : {}),
    ...(missingVariables ? { missingVariables } : {}),
    ...(issues ? { issues } : {}),
  };
}

/**
 * 解析存储测试连接 / 保存存储模式失败原因（兼容 ApiError 与 `{ code, message, details }` 结构）。
 * 仅提取白名单安全字段并对文案做兜底脱敏，未知字段一律丢弃。
 * 保存失败与测试连接失败共用同一套错误体与探针步骤，可按场景传入不同的兜底文案。
 */
export function parseStorageConnectionTestError(
  error: unknown,
  fallbackMessage = DEFAULT_STORAGE_TEST_ERROR_MESSAGE,
): StorageConnectionTestErrorInfo {
  if (!isRecord(error)) {
    return { message: fallbackMessage };
  }
  const message = normalizeDisplayText(error.message, fallbackMessage, MAX_MESSAGE_LENGTH);
  const code = sanitizeIdentifier(error.code, UNIFIED_CODE_PATTERN);
  const details = parseDetails(error.details);
  return {
    message,
    ...(code ? { code } : {}),
    ...details,
  };
}

/** 对成功提示文案做与失败原因相同的脱敏、空白折叠与长度限制。 */
export function sanitizeStorageConnectionTestMessage(
  value: unknown,
  fallback = DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE,
): string {
  return normalizeDisplayText(value, fallback, MAX_MESSAGE_LENGTH);
}
