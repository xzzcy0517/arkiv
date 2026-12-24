import { createCRC64, createMD5, createSHA256 } from 'hash-wasm';
import { createAbortError } from '../utils/abort';

export const HASH_READ_CHUNK_SIZE = 8 * 1024 * 1024;

/**
 * ECMA-182 多项式的反射形式（0x42F0E1EBA9EA3693 按位反转）。
 * hash-wasm 的 CRC64 采用反射算法，初值与结果异或均为全 1，即 CRC-64/XZ，
 * 与阿里云 OSS `x-oss-hash-crc64ecma` 的计算方式一致；显式传入避免依赖默认值变化。
 */
export const CRC64_ECMA_POLYNOMIAL = 'c96c5795d7870f42';

/**
 * 将 hash-wasm CRC64 的 16 位大端十六进制输出转换为无符号 64 位十进制字符串。
 * 使用 BigInt 避免超过 Number.MAX_SAFE_INTEGER 时的精度丢失；0 值输出 "0"（无前导零）。
 */
export function crc64HexToDecimalString(hex: string): string {
  if (!/^[0-9a-fA-F]{16}$/.test(hex)) {
    throw new Error('CRC64 十六进制结果格式无效');
  }
  return BigInt(`0x${hex}`).toString(10);
}

export interface FileHashResult {
  fileHash: string;
  fingerprint: string;
  /** 无符号 64 位十进制字符串，与 OSS `x-oss-hash-crc64ecma` 直接比较。 */
  fileCrc64: string;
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
 * 增量计算整文件 SHA-256、文件指纹与 CRC64-ECMA：按 8MB 分片读取 File.slice().arrayBuffer()，
 * 不将整个文件读入内存；SHA-256 与 CRC64 共用同一分块读取进度，支持进度回调与取消检查。
 */
export async function computeFileHashAndFingerprint(
  file: File,
  options?: FileHashOptions,
): Promise<FileHashResult> {
  const hasher = await createSHA256();
  hasher.init();
  const crc64Hasher = await createCRC64(CRC64_ECMA_POLYNOMIAL);
  crc64Hasher.init();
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
    const bytes = new Uint8Array(buffer);
    hasher.update(bytes);
    crc64Hasher.update(bytes);
    loaded = end;
    options?.onProgress?.(loaded, total);
  }

  const fileHash = hasher.digest('hex') as string;
  const fileCrc64 = crc64HexToDecimalString(crc64Hasher.digest('hex') as string);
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
  return { fileHash, fingerprint, fileCrc64 };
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
