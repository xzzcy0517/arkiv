import { describe, expect, it } from 'vitest';
import {
  STORAGE_TYPE_LABELS,
  computeAverageUploadSpeed,
  formatUploadDuration,
  formatUploadSpeed,
} from './upload';

describe('上传展示格式化工具', () => {
  it('存储类型标签文案区分本地与 OSS', () => {
    expect(STORAGE_TYPE_LABELS).toEqual({ LOCAL: '本地', OSS: 'OSS' });
  });

  it('耗时格式化覆盖 0ms、极短、秒、分秒与小时', () => {
    expect(formatUploadDuration(null)).toBe('—');
    expect(formatUploadDuration(undefined)).toBe('—');
    expect(formatUploadDuration(Number.NaN)).toBe('—');
    expect(formatUploadDuration(-1)).toBe('—');
    expect(formatUploadDuration(0)).toBe('0ms');
    expect(formatUploadDuration(0.4)).toBe('1ms');
    expect(formatUploadDuration(1)).toBe('1ms');
    expect(formatUploadDuration(850)).toBe('850ms');
    expect(formatUploadDuration(999)).toBe('999ms');
    expect(formatUploadDuration(1000)).toBe('1s');
    expect(formatUploadDuration(1200)).toBe('1.2s');
    expect(formatUploadDuration(12_345)).toBe('12.3s');
    expect(formatUploadDuration(59_949)).toBe('59.9s');
    expect(formatUploadDuration(59_950)).toBe('1分');
    expect(formatUploadDuration(60_000)).toBe('1分');
    expect(formatUploadDuration(90_000)).toBe('1分30秒');
    expect(formatUploadDuration(123_000)).toBe('2分3秒');
    expect(formatUploadDuration(3_600_000)).toBe('1小时');
    expect(formatUploadDuration(3_663_000)).toBe('1小时1分3秒');
  });

  it('平均速度格式化覆盖 B/KB/MB/GB 与非法值', () => {
    expect(formatUploadSpeed(null)).toBe('—');
    expect(formatUploadSpeed(undefined)).toBe('—');
    expect(formatUploadSpeed(Number.NaN)).toBe('—');
    expect(formatUploadSpeed(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatUploadSpeed(-1)).toBe('—');
    expect(formatUploadSpeed(0)).toBe('0 B/s');
    expect(formatUploadSpeed(500)).toBe('500 B/s');
    expect(formatUploadSpeed(1023.6)).toBe('1023.6 B/s');
    expect(formatUploadSpeed(1024)).toBe('1 KB/s');
    expect(formatUploadSpeed(1536)).toBe('1.5 KB/s');
    expect(formatUploadSpeed(2.5 * 1024 * 1024)).toBe('2.5 MB/s');
    expect(formatUploadSpeed(1.25 * 1024 * 1024)).toBe('1.25 MB/s');
    expect(formatUploadSpeed(3 * 1024 * 1024 * 1024)).toBe('3 GB/s');
  });

  it('平均速度计算处理 0 字节、0ms 与正常文件', () => {
    expect(computeAverageUploadSpeed(0, 0)).toBe(0);
    expect(computeAverageUploadSpeed(0, 1200)).toBe(0);
    expect(computeAverageUploadSpeed(1024, 0)).toBeNull();
    expect(computeAverageUploadSpeed(3 * 1024 * 1024, 1200)).toBe(2.5 * 1024 * 1024);
    expect(computeAverageUploadSpeed(10, 1500)).toBeCloseTo(6.6666667, 5);
    expect(computeAverageUploadSpeed(-1, 1000)).toBeNull();
    expect(computeAverageUploadSpeed(10, -1)).toBeNull();
    expect(computeAverageUploadSpeed(Number.NaN, 1000)).toBeNull();
  });
});
