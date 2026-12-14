/**
 * Prisma 的 BIGINT 字段映射为 JS bigint，JSON.stringify 无法直接序列化。
 * 约定：ID 统一输出字符串；文件大小等数量字段在安全整数范围内输出 number。
 */

/** 将 bigint 转为 JSON 安全的字符串（用于 ID）。 */
export function bigIntToId(value: bigint): string {
  return value.toString();
}

/** 将 bigint 转为 number；超出安全整数范围时抛错，避免精度丢失。 */
export function bigIntToNumber(value: bigint): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const min = BigInt(Number.MIN_SAFE_INTEGER);
  if (value > max || value < min) {
    throw new RangeError('数值超出 JavaScript 安全整数范围');
  }
  return Number(value);
}

/** 将十进制数字字符串解析为 bigint，非法格式返回 null。 */
export function parseBigIntId(value: string): bigint | null {
  if (!/^\d{1,20}$/.test(value)) {
    return null;
  }
  const parsed = BigInt(value);
  return parsed > 0n && parsed <= 18446744073709551615n ? parsed : null;
}
