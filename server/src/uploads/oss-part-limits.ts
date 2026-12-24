import { OSS_MAX_PARTS } from '../storage/oss/oss-client.types';

/** OSS 单个分片（最后一个分片除外）的最小大小：100KB。 */
export const OSS_MIN_PART_SIZE = 100 * 1024;
/** OSS 单个分片（含最后一个分片）的最大大小：5GB。 */
export const OSS_MAX_PART_SIZE = 5 * 1024 * 1024 * 1024;
/** OSS 单个分片上传任务允许的最大分片数（与 0.4 客户端限制一致）。 */
export const OSS_MAX_CHUNKS = OSS_MAX_PARTS;

export type OssPartLimitViolationReason =
  'too_many_parts' | 'invalid_part_count' | 'non_last_part_too_small' | 'part_too_large';

export interface OssPartConstraintViolation {
  reason: OssPartLimitViolationReason;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
}

export interface OssPartConstraintInput {
  /** 文件总字节数（非负安全整数）。 */
  totalSize: number;
  /** 服务端配置并返回给前端的分片大小（正安全整数）。 */
  chunkSize: number;
  /** 按现有 calculateTotalChunks 规则计算出的分片数；0 字节文件为 0。 */
  totalChunks: number;
}

/**
 * 校验 OSS 分片上传参数是否满足 OSS 限制：
 * - 0 字节文件特殊处理：totalChunks 必须为 0，不调用分片上传，跳过 Part 大小约束；
 * - 非 0 字节文件：totalChunks 必须在 1–10000 之间；
 * - 非末尾分片大小等于 chunkSize，必须在 100KB–5GB 之间；
 * - 最后一个分片允许小于 100KB，但不得超过 5GB；
 * - 不自动调整分片大小，由调用方拒绝创建会话并返回 OSS_PART_LIMIT_EXCEEDED。
 *
 * 返回 null 表示满足约束；否则返回明确原因，供调用方构造脱敏错误详情。
 */
export function checkOssPartConstraints(
  input: OssPartConstraintInput,
): OssPartConstraintViolation | null {
  const { totalSize, chunkSize, totalChunks } = input;
  if (!Number.isSafeInteger(totalSize) || totalSize < 0) {
    throw new RangeError('文件大小必须为非负安全整数');
  }
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError('分片大小必须为正安全整数');
  }
  if (!Number.isSafeInteger(totalChunks) || totalChunks < 0) {
    throw new RangeError('总分片数必须为非负安全整数');
  }

  const violation = (reason: OssPartLimitViolationReason): OssPartConstraintViolation => ({
    reason,
    totalSize,
    chunkSize,
    totalChunks,
  });

  if (totalSize === 0) {
    return totalChunks === 0 ? null : violation('invalid_part_count');
  }
  if (totalChunks < 1 || totalChunks !== Math.ceil(totalSize / chunkSize)) {
    return violation('invalid_part_count');
  }
  if (totalChunks > OSS_MAX_CHUNKS) {
    return violation('too_many_parts');
  }

  const hasNonLastPart = totalChunks > 1;
  if (hasNonLastPart && chunkSize < OSS_MIN_PART_SIZE) {
    return violation('non_last_part_too_small');
  }
  if (hasNonLastPart && chunkSize > OSS_MAX_PART_SIZE) {
    return violation('part_too_large');
  }

  const lastPartSize = totalSize - (totalChunks - 1) * chunkSize;
  if (lastPartSize <= 0) {
    return violation('invalid_part_count');
  }
  if (lastPartSize > OSS_MAX_PART_SIZE) {
    return violation('part_too_large');
  }
  return null;
}

/** 供错误详情复用的 OSS 分片限制常量快照（不含任何配置值）。 */
export function ossPartConstraintLimits(): Record<string, number> {
  return {
    maxParts: OSS_MAX_CHUNKS,
    minPartSize: OSS_MIN_PART_SIZE,
    maxPartSize: OSS_MAX_PART_SIZE,
  };
}
