import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './date';

describe('日期格式化', () => {
  it('按本地时区格式化为 YYYY-MM-DD HH:mm:ss', () => {
    const local = new Date(2026, 11, 14, 9, 5, 7);
    expect(formatDateTime(local.toISOString())).toBe('2026-12-14 09:05:07');
    expect(formatDate(local.toISOString())).toBe('2026-12-14');
  });

  it('非法/空值返回占位符', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDateTime('bad-date')).toBe('—');
    expect(formatDate('')).toBe('—');
  });
});
