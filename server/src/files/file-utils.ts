import { FileCategory } from '@prisma/client';
import { lookup } from 'mime-types';

export const FILENAME_MAX_LENGTH = 255;
export const EXTENSION_MAX_LENGTH = 32;
export const DEFAULT_MIME_TYPE = 'application/octet-stream';

const EXTENSION_CATEGORY: Readonly<Record<string, FileCategory>> = {
  pdf: FileCategory.PDF,
  doc: FileCategory.WORD,
  docx: FileCategory.WORD,
  xls: FileCategory.EXCEL,
  xlsx: FileCategory.EXCEL,
  ppt: FileCategory.PPT,
  pptx: FileCategory.PPT,
  jpg: FileCategory.IMAGE,
  jpeg: FileCategory.IMAGE,
  png: FileCategory.IMAGE,
  gif: FileCategory.IMAGE,
  webp: FileCategory.IMAGE,
  bmp: FileCategory.IMAGE,
  svg: FileCategory.IMAGE,
  mp4: FileCategory.VIDEO,
  webm: FileCategory.VIDEO,
  mov: FileCategory.VIDEO,
  m4v: FileCategory.VIDEO,
  ogv: FileCategory.VIDEO,
  avi: FileCategory.VIDEO,
  mkv: FileCategory.VIDEO,
  mp3: FileCategory.AUDIO,
  wav: FileCategory.AUDIO,
  m4a: FileCategory.AUDIO,
  ogg: FileCategory.AUDIO,
  flac: FileCategory.AUDIO,
  aac: FileCategory.AUDIO,
  opus: FileCategory.AUDIO,
};

/**
 * 提取扩展名：取最后一个点之后的部分，转小写、不含点；无扩展名或点位于开头/结尾返回空串。
 * 最长限制为 32 个字符以匹配数据库字段。
 */
export function extractExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return '';
  }
  return fileName
    .slice(lastDot + 1)
    .toLowerCase()
    .slice(0, EXTENSION_MAX_LENGTH);
}

/** 按扩展名映射文件分类。 */
export function categoryForExtension(extension: string): FileCategory {
  const normalized = extension.toLowerCase().replace(/^\.+/, '');
  return EXTENSION_CATEGORY[normalized] ?? FileCategory.OTHER;
}

/** 按扩展名映射 MIME 类型，未知回退 application/octet-stream。 */
export function mimeTypeForExtension(extension: string): string {
  const normalized = extension.toLowerCase().replace(/^\.+/, '');
  if (!normalized) {
    return DEFAULT_MIME_TYPE;
  }
  const mime = lookup(normalized);
  return typeof mime === 'string' && mime.length > 0 ? mime : DEFAULT_MIME_TYPE;
}

function containsControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * 校验原始文件名：禁止空名/纯空白、控制字符、路径分隔符，长度不超过 255 个 Unicode 字符。
 * 通过时返回 null；不修改原始文件名（保留中文与空格原样）。
 */
export function validateOriginalFileName(fileName: unknown): string | null {
  if (typeof fileName !== 'string') {
    return '文件名必须为字符串';
  }
  if (fileName.length === 0 || fileName.trim().length === 0) {
    return '文件名不能为空';
  }
  if (Array.from(fileName).length > FILENAME_MAX_LENGTH) {
    return `文件名长度不能超过 ${FILENAME_MAX_LENGTH} 个字符`;
  }
  if (fileName === '.' || fileName === '..') {
    return '文件名不合法';
  }
  // 控制字符（含 CR/LF，避免响应头注入）与路径分隔符
  if (containsControlCharacter(fileName)) {
    return '文件名不能包含控制字符';
  }
  if (fileName.includes('/') || fileName.includes('\\')) {
    return '文件名不能包含路径分隔符';
  }
  return null;
}

/** 拆分文件名与最后一个扩展名（保留扩展名的大小写和点）。 */
export function splitFileName(fileName: string): { base: string; ext: string } {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return { base: fileName, ext: '' };
  }
  return {
    base: fileName.slice(0, lastDot),
    ext: fileName.slice(lastDot),
  };
}

/**
 * 生成第 index 个同名候选文件名：
 * index=0 返回原名；index>=1 返回 `base(index)ext`，按最后一个点拆分扩展名。
 * 结果始终不超过 {@link FILENAME_MAX_LENGTH} 个 Unicode 字符：原名已接近上限时优先保留
 * 序号与扩展名并截断文件名主体，避免数据库 VARCHAR(255) 写入失败。
 */
export function dedupeFileName(originalName: string, index: number): string {
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new RangeError('文件重命名序号必须为非负整数');
  }
  if (index === 0) {
    return originalName;
  }
  const { base, ext } = splitFileName(originalName);
  const suffix = `(${index})`;
  const baseChars = Array.from(base);
  const extChars = Array.from(ext);
  const suffixLength = Array.from(suffix).length;
  if (suffixLength > FILENAME_MAX_LENGTH) {
    throw new RangeError('文件重命名序号过大');
  }
  if (baseChars.length + suffixLength + extChars.length <= FILENAME_MAX_LENGTH) {
    return `${base}${suffix}${ext}`;
  }
  const keptExtChars = extChars.slice(
    0,
    Math.max(0, Math.min(extChars.length, FILENAME_MAX_LENGTH - suffixLength)),
  );
  const keptExt = keptExtChars.join('');
  const maxBaseLength = Math.max(
    0,
    FILENAME_MAX_LENGTH - suffixLength - Array.from(keptExt).length,
  );
  return `${baseChars.slice(0, maxBaseLength).join('')}${suffix}${keptExt}`;
}

/**
 * 在给定存在性检查函数下寻找第一个可用文件名（最多尝试 maxAttempts 个）。
 * 并发冲突仍需由数据库唯一约束兜底重试。
 */
export async function findAvailableFileName(
  originalName: string,
  exists: (candidate: string) => Promise<boolean> | boolean,
  maxAttempts = 1000,
): Promise<string> {
  for (let index = 0; index < maxAttempts; index += 1) {
    const candidate = dedupeFileName(originalName, index);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error('同名文件数量过多，无法生成可用文件名');
}

/** 计算总分片数：0 字节文件为 0，其余向上取整。 */
export function calculateTotalChunks(totalSize: number, chunkSize: number): number {
  if (!Number.isSafeInteger(totalSize) || totalSize < 0) {
    throw new RangeError('文件大小必须为非负安全整数');
  }
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError('分片大小必须为正安全整数');
  }
  return totalSize === 0 ? 0 : Math.ceil(totalSize / chunkSize);
}

/** 计算指定分片的预期字节数（校验下标与分片数）。 */
export function getExpectedChunkSize(
  chunkIndex: number,
  totalChunks: number,
  totalSize: number,
  chunkSize: number,
): number {
  if (!Number.isSafeInteger(totalChunks) || totalChunks < 0) {
    throw new RangeError('总分片数不合法');
  }
  if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= totalChunks) {
    throw new RangeError('分片序号超出范围');
  }
  if (
    !Number.isSafeInteger(totalSize) ||
    totalSize < 0 ||
    !Number.isSafeInteger(chunkSize) ||
    chunkSize <= 0
  ) {
    throw new RangeError('分片参数不合法');
  }
  const start = chunkIndex * chunkSize;
  return Math.min(chunkSize, totalSize - start);
}

/** 转义 MySQL LIKE 通配符（使用 ! 作为 ESCAPE 字符），防止用户输入 % _ \ 影响匹配语义。 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[!%_\\]/g, (ch) => `!${ch}`);
}
