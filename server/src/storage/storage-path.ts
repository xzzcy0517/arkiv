import { createHash, randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { StorageError } from './storage.types';

const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEMP_KEY_PATTERN = /^tmp\/merge-[0-9a-f-]{36}-[0-9a-f]{16}\.part$/i;

/** 校验上传会话 ID 为 UUID，防止路径拼接注入。 */
export function assertSessionId(sessionId: string): string {
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    throw new StorageError('INVALID_PATH', '非法的上传会话标识');
  }
  return sessionId.toLowerCase();
}

/** 校验分片序号为非负安全整数。 */
export function assertChunkIndex(chunkIndex: number): number {
  if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0) {
    throw new StorageError('INVALID_PATH', '非法的分片序号');
  }
  return chunkIndex;
}

/**
 * 清洗文件扩展名：仅保留小写字母与数字，最长 16 位。
 * 空值/非法字符返回空串（存储文件名将不带扩展名）。
 */
export function sanitizeExtension(extension: string): string {
  const cleaned = extension
    .toLowerCase()
    .replace(/^\.+/, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16);
  return cleaned;
}

/** 生成随机最终存储 key：files/<2位hash前缀>/<uuid><.ext>。 */
export function generateFinalStorageKey(extension: string): string {
  const uuid = randomUUID();
  const prefix = createHash('sha256').update(uuid).digest('hex').slice(0, 2);
  const ext = sanitizeExtension(extension);
  return `files/${prefix}/${uuid}${ext ? `.${ext}` : ''}`;
}

/** 生成唯一临时合并文件 key：tmp/merge-<sessionId>-<16位随机hex>.part。 */
export function generateTempMergeKey(sessionId: string): string {
  const safeSessionId = assertSessionId(sessionId);
  const random = randomUUID().replace(/-/g, '').slice(0, 16);
  return `tmp/merge-${safeSessionId}-${random}.part`;
}

/** 校验临时合并 key 格式（必须由 generateTempMergeKey 生成）。 */
export function assertTempMergeKey(tempKey: string): string {
  if (!TEMP_KEY_PATTERN.test(tempKey)) {
    throw new StorageError('INVALID_PATH', '非法的临时文件标识');
  }
  return tempKey;
}

/** 校验最终文件 key 位于 files/ 下且无路径穿越。 */
export function assertFinalStorageKey(storageKey: string): string {
  if (
    typeof storageKey !== 'string' ||
    storageKey.length === 0 ||
    storageKey.includes('\0') ||
    storageKey.includes('\\') ||
    path.posix.isAbsolute(storageKey)
  ) {
    throw new StorageError('INVALID_PATH', '非法的存储文件标识');
  }
  const normalized = path.posix.normalize(storageKey);
  if (normalized !== storageKey || !normalized.startsWith('files/')) {
    throw new StorageError('INVALID_PATH', '非法的存储文件标识');
  }
  const segments = normalized.split('/');
  if (segments.length !== 3 || segments.some((segment) => segment === '' || segment === '..')) {
    throw new StorageError('INVALID_PATH', '非法的存储文件标识');
  }
  return normalized;
}

/**
 * 在存储根目录下解析相对 key，确保结果严格位于根目录内。
 * 拒绝空字符、绝对路径、反斜杠与任何 `..` 片段。
 */
export function resolveWithinRoot(rootDir: string, relativeKey: string): string {
  if (
    typeof relativeKey !== 'string' ||
    relativeKey.length === 0 ||
    relativeKey.includes('\0') ||
    relativeKey.includes('\\') ||
    path.isAbsolute(relativeKey)
  ) {
    throw new StorageError('INVALID_PATH', '非法的存储路径');
  }

  const segments = relativeKey.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new StorageError('INVALID_PATH', '非法的存储路径');
  }

  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, ...segments);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new StorageError('INVALID_PATH', '非法的存储路径');
  }
  return resolved;
}
