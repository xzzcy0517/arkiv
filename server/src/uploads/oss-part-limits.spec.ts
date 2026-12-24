import { calculateTotalChunks } from '../files/file-utils';
import {
  checkOssPartConstraints,
  OSS_MAX_CHUNKS,
  OSS_MAX_PART_SIZE,
  OSS_MIN_PART_SIZE,
  ossPartConstraintLimits,
} from './oss-part-limits';

const MB = 1024 * 1024;
const GB = 1024 * MB;

function check(totalSize: number, chunkSize: number, totalChunks?: number) {
  return checkOssPartConstraints({
    totalSize,
    chunkSize,
    totalChunks: totalChunks ?? calculateTotalChunks(totalSize, chunkSize),
  });
}

describe('OSS 分片约束校验', () => {
  it('默认配置（5MB 分片 / 10GB 上限）与 0 字节特殊规则通过', () => {
    expect(check(10 * GB, 5 * MB)).toBeNull();
    expect(check(0, 5 * MB)).toBeNull();
    expect(checkOssPartConstraints({ totalSize: 0, chunkSize: 5 * MB, totalChunks: 1 })).toEqual({
      reason: 'invalid_part_count',
      totalSize: 0,
      chunkSize: 5 * MB,
      totalChunks: 1,
    });
  });

  it('分片数边界：1 与 10000 通过，超过 10000 被拒', () => {
    expect(check(1, 5 * MB)).toBeNull();
    const exactMaxSize = OSS_MAX_CHUNKS * 102400;
    expect(check(exactMaxSize, 102400)).toBeNull();
    expect(check(10000, 5 * MB)).toBeNull();
    expect(check(exactMaxSize + 1, 102400)).toMatchObject({
      reason: 'too_many_parts',
      totalChunks: OSS_MAX_CHUNKS + 1,
    });
  });

  it('非末尾分片 100KB 边界：等于通过，小于被拒；末尾分片可小于 100KB', () => {
    expect(check(OSS_MIN_PART_SIZE * 2 + 1, OSS_MIN_PART_SIZE)).toBeNull();
    expect(check(OSS_MIN_PART_SIZE + 1, OSS_MIN_PART_SIZE)).toBeNull();
    expect(check(OSS_MIN_PART_SIZE * 3, OSS_MIN_PART_SIZE)).toBeNull();

    expect(check(OSS_MIN_PART_SIZE + 1, OSS_MIN_PART_SIZE - 1)).toMatchObject({
      reason: 'non_last_part_too_small',
      totalChunks: 2,
    });
    expect(check(200 * 1024, 64 * 1024)).toMatchObject({
      reason: 'non_last_part_too_small',
      totalChunks: 4,
    });

    // 只有一个分片时该分片即最后一个分片，允许小于 100KB
    expect(check(1024, 64 * 1024)).toBeNull();
    expect(check(64 * 1024, 64 * 1024)).toBeNull();
    // 一旦超过一个分片，非末尾分片不足 100KB 即拒绝
    expect(check(64 * 1024 + 1, 64 * 1024)).toMatchObject({
      reason: 'non_last_part_too_small',
      totalChunks: 2,
    });
  });

  it('单个 Part 5GB 上限：等于通过，超过被拒（单分片与多分片）', () => {
    expect(check(OSS_MAX_PART_SIZE, OSS_MAX_PART_SIZE)).toBeNull();
    expect(check(OSS_MAX_PART_SIZE + 1, OSS_MAX_PART_SIZE + 1)).toMatchObject({
      reason: 'part_too_large',
      totalChunks: 1,
    });
    expect(check((OSS_MAX_PART_SIZE + 1) * 2, OSS_MAX_PART_SIZE + 1)).toMatchObject({
      reason: 'part_too_large',
      totalChunks: 2,
    });
    // 配置分片大于 5GB 但文件只有一个不超过 5GB 的末尾分片时满足 Part 大小限制
    expect(check(OSS_MAX_PART_SIZE, OSS_MAX_PART_SIZE + 1)).toBeNull();
  });

  it('参数不一致或非法输入被拒/抛错；限制常量快照完整', () => {
    expect(checkOssPartConstraints({ totalSize: 10, chunkSize: 5, totalChunks: 1 })).toMatchObject({
      reason: 'invalid_part_count',
    });
    expect(() => checkOssPartConstraints({ totalSize: -1, chunkSize: 5, totalChunks: 0 })).toThrow(
      RangeError,
    );
    expect(() => checkOssPartConstraints({ totalSize: 10, chunkSize: 0, totalChunks: 0 })).toThrow(
      RangeError,
    );
    expect(() => checkOssPartConstraints({ totalSize: 10, chunkSize: 5, totalChunks: -1 })).toThrow(
      RangeError,
    );

    expect(ossPartConstraintLimits()).toEqual({
      maxParts: 10000,
      minPartSize: 100 * 1024,
      maxPartSize: 5 * GB,
    });
  });
});
