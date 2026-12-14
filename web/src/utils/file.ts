import type { FileCategory } from '../types';

export const FILE_CATEGORY_LABELS: Record<FileCategory, string> = {
  PDF: 'PDF',
  WORD: 'Word',
  EXCEL: 'Excel',
  PPT: 'PPT',
  IMAGE: '图片',
  VIDEO: '视频',
  AUDIO: '音频',
  OTHER: '其他',
};

export const FILE_CATEGORY_BADGES: Record<FileCategory, string> = {
  PDF: 'PDF',
  WORD: 'W',
  EXCEL: 'X',
  PPT: 'P',
  IMAGE: '图',
  VIDEO: '视',
  AUDIO: '音',
  OTHER: '文',
};

export const FILE_CATEGORY_OPTIONS: Array<{ label: string; value: FileCategory }> = [
  { label: 'PDF', value: 'PDF' },
  { label: 'Word', value: 'WORD' },
  { label: 'Excel', value: 'EXCEL' },
  { label: 'PPT', value: 'PPT' },
  { label: '图片', value: 'IMAGE' },
  { label: '视频', value: 'VIDEO' },
  { label: '音频', value: 'AUDIO' },
  { label: '其他', value: 'OTHER' },
];

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * 文件大小格式化：1024 进制，自动选择 KB/MB/GB，最多保留两位小数并去除多余的 0。
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < SIZE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  if (unitIndex === 0) {
    return `${Math.round(value)} B`;
  }
  const formatted = value.toFixed(2).replace(/\.?0+$/, '');
  return `${formatted} ${SIZE_UNITS[unitIndex]}`;
}

export function getCategoryLabel(category: FileCategory): string {
  return FILE_CATEGORY_LABELS[category] ?? '其他';
}
