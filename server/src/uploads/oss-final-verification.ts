import { FILE_CRC64_MAX } from './uploads-crc64';

/** 整文件 CRC64-ECMA 最终比对结果（统一用于 0 字节与非 0 字节 OSS 完成校验）。 */
export type OssCrc64VerifyStatus = 'match' | 'mismatch' | 'expected_missing' | 'actual_missing';

export interface OssCrc64VerifyResult {
  status: OssCrc64VerifyStatus;
  /** 规范化后的会话预期值（无符号 64 位十进制字符串）。 */
  expected?: string;
  /** 规范化后的 OSS 返回值；不一致时保留首个候选用于排查。 */
  actual?: string;
}

/** 对象 Content-Type 比对结果。 */
export type OssContentTypeVerifyStatus = 'match' | 'mismatch' | 'missing';

export interface OssContentTypeVerifyResult {
  status: OssContentTypeVerifyStatus;
  expected: string | null;
  actual: string | null;
}

/**
 * 将十进制字符串规范化为无符号 64 位十进制（去前导零，使用 BigInt 避免精度丢失）。
 * 非法格式、负数、超范围或非字符串返回 null。
 */
export function canonicalCrc64(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!/^[0-9]{1,20}$/.test(trimmed)) {
    return null;
  }
  const parsed = BigInt(trimmed);
  if (parsed > FILE_CRC64_MAX) {
    return null;
  }
  return parsed.toString();
}

/**
 * 比对会话记录 file_crc64 与 OSS 返回的 x-oss-hash-crc64ecma（可来自 Complete 响应和/或 HeadObject）：
 * - 预期缺失 → expected_missing；OSS 未返回任何候选 → actual_missing（统一严格策略，不跳过校验）；
 * - 预期非法或任一 OSS 候选非法/数值不一致 → mismatch；
 * - 所有有效候选均与预期数值一致 → match。
 */
export function verifyOssCrc64(
  expectedRaw: string | null | undefined,
  actualRaws: Array<string | null | undefined>,
): OssCrc64VerifyResult {
  if (expectedRaw === null || expectedRaw === undefined) {
    return { status: 'expected_missing' };
  }
  const expected = canonicalCrc64(expectedRaw);
  if (expected === null) {
    return { status: 'mismatch', expected: expectedRaw.trim() };
  }
  const candidates = actualRaws.filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  if (candidates.length === 0) {
    return { status: 'actual_missing', expected };
  }
  const canonicalCandidates = candidates.map((value) => canonicalCrc64(value));
  const firstActual = canonicalCandidates[0] ?? candidates[0];
  const allMatch = canonicalCandidates.every((value) => value !== null && value === expected);
  if (!allMatch) {
    return { status: 'mismatch', expected, actual: firstActual };
  }
  return { status: 'match', expected, actual: firstActual };
}

/** 规范化 Content-Type：去参数、去空白、转小写；空值返回 null。 */
export function normalizeOssContentType(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const normalized = value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return normalized.length > 0 ? normalized : null;
}

/** 比较 OSS 对象 Content-Type 与扩展名映射的预期 MIME（忽略参数与大小写）。 */
export function compareOssContentType(
  expectedMimeType: string,
  actualContentType: string | null | undefined,
): OssContentTypeVerifyResult {
  const expected = normalizeOssContentType(expectedMimeType);
  const actual = normalizeOssContentType(actualContentType);
  if (actual === null) {
    return { status: 'missing', expected, actual: null };
  }
  return {
    status: expected !== null && actual === expected ? 'match' : 'mismatch',
    expected,
    actual,
  };
}
