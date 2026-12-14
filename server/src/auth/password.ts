import { randomUUID } from 'node:crypto';
import { Algorithm, hash, verify } from '@node-rs/argon2';

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

/** argon2id 参数（符合 OWASP 推荐的最低实践：m=19MiB, t=2, p=1） */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

/**
 * 校验密码规则：长度 6-128 个字符（按 Unicode 码点计数），不允许全空白。
 * 不裁剪首尾空白，不过度限制字符集（允许中文、符号、Emoji 等）。
 * 返回 null 表示通过，否则返回中文错误提示。
 */
export function validatePasswordRules(password: unknown): string | null {
  if (typeof password !== 'string') {
    return '密码必须为字符串';
  }
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return `密码长度必须为 ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} 个字符`;
  }
  if (password.trim().length === 0) {
    return '密码不能全部为空白字符';
  }
  return null;
}

/** 使用 argon2id 生成密码哈希（自动随机盐）。 */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** 校验明文密码与哈希是否匹配；哈希格式非法时返回 false。 */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  if (
    typeof password !== 'string' ||
    typeof passwordHash !== 'string' ||
    passwordHash.length === 0
  ) {
    return false;
  }
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | undefined;

/**
 * 登录校验辅助：用户不存在（passwordHash 为空）时仍对占位哈希执行一次校验并返回 false，
 * 使「用户不存在」与「密码错误」耗时接近，缓解通过响应时间枚举账号。
 */
export async function verifyPasswordOrDummy(
  password: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  if (!passwordHash) {
    const dummy = await getDummyPasswordHash();
    await verifyPassword(password, dummy);
    return false;
  }
  return verifyPassword(password, passwordHash);
}

/**
 * 获取用于「用户不存在」场景的占位哈希。
 * 登录时对不存在的用户名也执行一次 verifyPassword，使响应耗时与密码错误场景接近，缓解时序枚举。
 */
export function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash(`arkiv-dummy-${randomUUID()}`, ARGON2_OPTIONS);
  }
  return dummyHashPromise;
}
