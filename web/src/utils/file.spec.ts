import { describe, expect, it } from 'vitest';
import {
  FILE_CATEGORY_OPTIONS,
  categoryFromFileName,
  extractExtension,
  formatFileSize,
  getCategoryLabel,
} from './file';

describe('文件大小与类型工具', () => {
  it('格式化 B/KB/MB/GB 并去除多余小数', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-1)).toBe('0 B');
    expect(formatFileSize(Number.NaN)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(1024 * 1024)).toBe('1 MB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatFileSize(10 * 1024 * 1024 * 1024)).toBe('10 GB');
    expect(formatFileSize(1.25 * 1024 * 1024)).toBe('1.25 MB');
  });

  it('类型标签与筛选项', () => {
    expect(getCategoryLabel('PDF')).toBe('PDF');
    expect(getCategoryLabel('VIDEO')).toBe('视频');
    expect(getCategoryLabel('OTHER')).toBe('其他');
    expect(categoryFromFileName('报告.PDF')).toBe('PDF');
    expect(categoryFromFileName('a.tar.gz')).toBe('OTHER');
    expect(categoryFromFileName('movie.mp4')).toBe('VIDEO');
    expect(categoryFromFileName('noext')).toBe('OTHER');
    expect(extractExtension('.hidden')).toBe('');
    expect(extractExtension('song.MP3')).toBe('mp3');
    expect(FILE_CATEGORY_OPTIONS.map((item) => item.value)).toEqual([
      'PDF',
      'WORD',
      'EXCEL',
      'PPT',
      'IMAGE',
      'VIDEO',
      'AUDIO',
      'OTHER',
    ]);
  });
});
