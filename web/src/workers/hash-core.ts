import { createMD5, createSHA256 } from 'hash-wasm';
import { createAbortError } from '../utils/abort';

export const HASH_READ_CHUNK_SIZE = 8 * 1024 * 1024;

export interface FileHashResult {
  fileHash: string;
  fingerprint: string;
}

export interface FileHashOptions {
  onProgress?: (loaded: number, total: number) => void;
  isCancelled?: () => boolean;
  chunkSize?: number;
}

/**
 * 按约定公式生成文件指纹：
 * sha256(`${fileName}\n${size}\n${lastModified}\n${fileHash}`)
 */
export function buildFingerprintString(
  fileName: string,
  size: number,
  lastModified: number,
  fileHash: string,
): string {
  return `${fileName}\n${size}\n${lastModified}\n${fileHash}`;
}

/**
 * 增量计算整文件 SHA-256 与文件指纹：按 8MB 分片读取 File.slice().arrayBuffer()，
 * 不将整个文件读入内存；支持进度回调与取消检查。
 */
export async function computeFileHashAndFingerprint(
  file: File,
  options?: FileHashOptions,
): Promise<FileHashResult> {
  const hasher = await createSHA256();
  hasher.init();
  const total = file.size;
  const readSize = Math.max(1, options?.chunkSize ?? HASH_READ_CHUNK_SIZE);
  let loaded = 0;
  options?.onProgress?.(0, total);
  if (options?.isCancelled?.()) {
    throw createAbortError();
  }

  while (loaded < total) {
    const end = Math.min(total, loaded + readSize);
    const buffer = await file.slice(loaded, end).arrayBuffer();
    if (options?.isCancelled?.()) {
      throw createAbortError();
    }
    hasher.update(new Uint8Array(buffer));
    loaded = end;
    options?.onProgress?.(loaded, total);
  }

  const fileHash = hasher.digest('hex') as string;
  if (options?.isCancelled?.()) {
    throw createAbortError();
  }

  const fingerprintHasher = await createSHA256();
  fingerprintHasher.init();
  fingerprintHasher.update(
    new TextEncoder().encode(
      buildFingerprintString(file.name, file.size, file.lastModified, fileHash),
    ),
  );
  const fingerprint = fingerprintHasher.digest('hex') as string;
  return { fileHash, fingerprint };
}

/** 计算单个分片（Blob）的 MD5 十六进制校验值。 */
export async function computeBlobMd5(
  blob: Blob,
  options?: { isCancelled?: () => boolean },
): Promise<string> {
  if (options?.isCancelled?.()) {
    throw createAbortError();
  }
  const buffer = await blob.arrayBuffer();
  if (options?.isCancelled?.()) {
    throw createAbortError();
  }
  const hasher = await createMD5();
  hasher.init();
  hasher.update(new Uint8Array(buffer));
  const checksum = hasher.digest('hex') as string;
  if (options?.isCancelled?.()) {
    throw createAbortError();
  }
  return checksum;
}
