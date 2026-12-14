export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 32;
export const USERNAME_PATTERN = /^[A-Za-z0-9_-]+$/;
export const DISPLAY_NAME_MAX_LENGTH = 50;

/** 规范化用户名：去除首尾空白（其他字符保持原样）。 */
export function normalizeUsername(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 校验用户名规则（内部会先去首尾空白）。
 * 注意：MySQL 默认排序规则 utf8mb4_0900_ai_ci 下用户名唯一约束与查询不区分大小写，
 * 因此 `Admin` 与 `admin` 视为同一用户名，登录查询同样大小写不敏感。
 */
export function validateUsernameRules(value: unknown): string | null {
  const username = normalizeUsername(value);
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return `用户名长度必须为 ${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} 个字符`;
  }
  if (!USERNAME_PATTERN.test(username)) {
    return '用户名只能包含字母、数字、下划线和连字符';
  }
  return null;
}

/** 规范化显示名称：可选，去首尾空白，空串视为 null。 */
export function normalizeDisplayName(value: unknown): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** 校验显示名称规则（可选，最大 50 个字符）。 */
export function validateDisplayNameRules(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return '显示名称必须为字符串';
  }
  const trimmed = value.trim();
  if (Array.from(trimmed).length > DISPLAY_NAME_MAX_LENGTH) {
    return `显示名称长度不能超过 ${DISPLAY_NAME_MAX_LENGTH} 个字符`;
  }
  return null;
}
