import type { FileCategory, StorageType } from '../types';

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

/** 文件列表与预览信息区展示的存储位置文案（与类型标签风格一致）。 */
export const FILE_STORAGE_LABELS: Record<StorageType, string> = {
  LOCAL: '本地',
  OSS: '阿里云 OSS',
};

/** 存储类型筛选项（不含「全部」空值项，由页面按场景提供）。 */
export const FILE_STORAGE_OPTIONS: Array<{ label: string; value: StorageType }> = [
  { label: FILE_STORAGE_LABELS.LOCAL, value: 'LOCAL' },
  { label: FILE_STORAGE_LABELS.OSS, value: 'OSS' },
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

export function getStorageLabel(storageType: StorageType): string {
  return FILE_STORAGE_LABELS[storageType] ?? '—';
}

const EXTENSION_CATEGORY_MAP: Record<string, FileCategory> = {
  pdf: 'PDF',
  doc: 'WORD',
  docx: 'WORD',
  xls: 'EXCEL',
  xlsx: 'EXCEL',
  ppt: 'PPT',
  pptx: 'PPT',
  jpg: 'IMAGE',
  jpeg: 'IMAGE',
  png: 'IMAGE',
  gif: 'IMAGE',
  webp: 'IMAGE',
  bmp: 'IMAGE',
  svg: 'IMAGE',
  mp4: 'VIDEO',
  webm: 'VIDEO',
  mov: 'VIDEO',
  m4v: 'VIDEO',
  ogv: 'VIDEO',
  avi: 'VIDEO',
  mkv: 'VIDEO',
  mp3: 'AUDIO',
  wav: 'AUDIO',
  m4a: 'AUDIO',
  ogg: 'AUDIO',
  flac: 'AUDIO',
  aac: 'AUDIO',
  opus: 'AUDIO',
};

/** 提取文件名扩展名（小写、无点；无扩展名返回空串）。 */
export function extractExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return '';
  }
  return fileName
    .slice(lastDot + 1)
    .toLowerCase()
    .slice(0, 32);
}

/** 根据文件名推断展示用文件分类（仅前端图标/标签使用）。 */
export function categoryFromFileName(fileName: string): FileCategory {
  return EXTENSION_CATEGORY_MAP[extractExtension(fileName)] ?? 'OTHER';
}

function normalizeExtensionValue(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().replace(/^\.+/, '').toLowerCase();
}

function normalizeMimeEssence(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return (raw.split(';', 1)[0] ?? '').trim().toLowerCase();
}

/**
 * 是否为 SVG 主动内容：与后端 file-preview-policy 判定保持一致。
 * 识别扩展名/原始文件名扩展名为 svg（不区分大小写），或 MIME 为 image/svg+xml（含 svgz 映射）。
 * OSS SVG 必须走 /content 服务端代理，不能申请签名 URL 直连。
 */
export function isSvgFile(file: {
  extension?: string | null;
  originalName?: string | null;
  mimeType?: string | null;
}): boolean {
  if (normalizeExtensionValue(file.extension) === 'svg') {
    return true;
  }
  if (extractExtension(file.originalName ?? '') === 'svg') {
    return true;
  }
  return normalizeMimeEssence(file.mimeType) === 'image/svg+xml';
}
