import type { UploadOssCredentials } from '../types';

/** 临时凭证剩余有效期低于该阈值时，在分片直传前触发续期（约 5 分钟）。 */
export const OSS_CREDENTIAL_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** 解析 OSS 临时凭证 expiration（ISO 8601）；非法或空值返回 null。 */
export function parseOssCredentialExpiration(expiration: unknown): number | null {
  if (typeof expiration !== 'string') {
    return null;
  }
  const trimmed = expiration.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const timestamp = Date.parse(trimmed);
  return Number.isFinite(timestamp) ? timestamp : null;
}

/**
 * 计算临时凭证距过期的剩余毫秒数；expiration 缺失或非法返回 null。
 * 仅用于前端判断是否需要提前续期，不作为 OSS 鉴权的安全依据。
 */
export function getOssCredentialRemainingMs(
  credentials: Pick<UploadOssCredentials, 'expiration'> | null | undefined,
  now: number = Date.now(),
): number | null {
  const expiresAt = parseOssCredentialExpiration(credentials?.expiration);
  if (expiresAt === null) {
    return null;
  }
  return expiresAt - now;
}

/**
 * 是否需要在上传分片前主动续期：
 * - expiration 缺失/非法视为需要续期；
 * - 剩余有效期小于等于阈值（默认 5 分钟）时续期。
 */
export function shouldRefreshOssCredentials(
  credentials: Pick<UploadOssCredentials, 'expiration'> | null | undefined,
  options: { now?: number; marginMs?: number } = {},
): boolean {
  const now = options.now ?? Date.now();
  const marginMs = Math.max(0, options.marginMs ?? OSS_CREDENTIAL_REFRESH_MARGIN_MS);
  const remainingMs = getOssCredentialRemainingMs(credentials, now);
  return remainingMs === null || remainingMs <= marginMs;
}

/** 比较两份临时凭证是否完全一致（仅比较字段值，不记录/输出凭证内容）。 */
export function areOssCredentialsEqual(
  left: UploadOssCredentials | null | undefined,
  right: UploadOssCredentials | null | undefined,
): boolean {
  if (!left || !right) {
    return false;
  }
  return (
    left.accessKeyId === right.accessKeyId &&
    left.accessKeySecret === right.accessKeySecret &&
    left.securityToken === right.securityToken &&
    left.expiration === right.expiration
  );
}

/** 校验续期响应中的临时凭证字段完整且 expiration 可解析（不校验 STS 前缀，由直传模块兜底）。 */
export function isValidOssCredentials(value: unknown): value is UploadOssCredentials {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const credentials = value as Partial<UploadOssCredentials>;
  return (
    typeof credentials.accessKeyId === 'string' &&
    credentials.accessKeyId.trim().length > 0 &&
    typeof credentials.accessKeySecret === 'string' &&
    credentials.accessKeySecret.trim().length > 0 &&
    typeof credentials.securityToken === 'string' &&
    credentials.securityToken.trim().length > 0 &&
    parseOssCredentialExpiration(credentials.expiration) !== null
  );
}

/** 仅保留临时凭证的四个白名单字段，避免把响应中的其他字段写入任务状态。 */
export function pickOssCredentials(credentials: UploadOssCredentials): UploadOssCredentials {
  return {
    accessKeyId: credentials.accessKeyId,
    accessKeySecret: credentials.accessKeySecret,
    securityToken: credentials.securityToken,
    expiration: credentials.expiration,
  };
}
