import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  CRC64_ECMA_POLYNOMIAL,
  buildFingerprintString,
  computeBlobMd5,
  computeFileHashAndFingerprint,
  crc64HexToDecimalString,
} from './hash-core';

function makeFile(
  content: string | Buffer,
  name = 'sample.txt',
  lastModified = 1700000000000,
): File {
  const blobPart = typeof content === 'string' ? content : new Uint8Array(content);
  return new File([blobPart], name, { lastModified });
}

/**
 * 独立参考实现（不依赖 hash-wasm）：反射多项式 + 全 1 初值/结果异或，即 CRC-64/XZ，
 * 与阿里云 OSS `x-oss-hash-crc64ecma` 及 hash-wasm 默认 CRC64 口径一致。
 */
const CRC64_XZ_POLYNOMIAL = 0xc96c5795d7870f42n;
const CRC64_XZ_INIT = 0xffffffffffffffffn;
const CRC64_XZ_TABLE: readonly bigint[] = Array.from({ length: 256 }, (_, index) => {
  let crc = BigInt(index);
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1n) === 1n ? (crc >> 1n) ^ CRC64_XZ_POLYNOMIAL : crc >> 1n;
  }
  return crc;
});

function referenceCrc64(input: Uint8Array | string): string {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let crc = CRC64_XZ_INIT;
  for (const byte of data) {
    crc = (crc >> 8n) ^ CRC64_XZ_TABLE[Number((crc ^ BigInt(byte)) & 0xffn)];
  }
  crc ^= CRC64_XZ_INIT;
  return crc.toString(10);
}

describe('文件哈希核心算法', () => {
  it('CRC64 标准向量与独立参考实现一致', async () => {
    expect(CRC64_ECMA_POLYNOMIAL).toBe('c96c5795d7870f42');
    expect(referenceCrc64('')).toBe('0');
    expect(referenceCrc64('123456789')).toBe('11051210869376104954');

    const cases = [
      ['空内容', ''],
      ['123456789', '123456789'],
      ['hello arkiv', 'hello arkiv'],
      ['长文本', 'The quick brown fox jumps over the lazy dog'],
      ['中文内容', 'arkiv 文档资源管理系统'],
    ] as const;
    for (const [label, text] of cases) {
      const result = await computeFileHashAndFingerprint(makeFile(text, `${label}.txt`));
      expect(result.fileCrc64, label).toBe(referenceCrc64(text));
    }

    const emptyResult = await computeFileHashAndFingerprint(makeFile(Buffer.alloc(0), 'empty.bin'));
    expect(emptyResult.fileCrc64).toBe('0');
    const checkResult = await computeFileHashAndFingerprint(makeFile('123456789', 'check.txt'));
    // OSS 的 CRC64-ECMA 实际为 CRC-64/XZ：0x995DC9BBDF1939FA（非反射 ECMA-182 的 0x6C40DF5F0B497347）。
    expect(checkResult.fileCrc64).toBe('11051210869376104954');
  });

  it('SHA-256 与指纹公式与约定一致（指纹不含 CRC64），且同一文件结果稳定', async () => {
    const file = makeFile('hello arkiv');
    const expectedHash = createHash('sha256').update('hello arkiv').digest('hex');
    const result1 = await computeFileHashAndFingerprint(file);
    const result2 = await computeFileHashAndFingerprint(file);
    expect(result1).toEqual(result2);
    expect(result1.fileHash).toBe(expectedHash);
    expect(result1.fileCrc64).toBe(referenceCrc64('hello arkiv'));
    const expectedFingerprint = createHash('sha256')
      .update(`sample.txt\n11\n1700000000000\n${expectedHash}`)
      .digest('hex');
    expect(result1.fingerprint).toBe(expectedFingerprint);
    expect(buildFingerprintString('sample.txt', 11, 1700000000000, expectedHash)).toBe(
      `sample.txt\n11\n1700000000000\n${expectedHash}`,
    );
  });

  it('内容/文件名/大小/修改时间变化时指纹变化，CRC64 仅随内容变化', async () => {
    const base = await computeFileHashAndFingerprint(makeFile('same'));
    const otherContent = await computeFileHashAndFingerprint(makeFile('diff'));
    const otherName = await computeFileHashAndFingerprint(makeFile('same', 'other.txt'));
    const otherTime = await computeFileHashAndFingerprint(
      makeFile('same', 'sample.txt', 1700000000001),
    );
    expect(otherContent.fileHash).not.toBe(base.fileHash);
    expect(otherContent.fingerprint).not.toBe(base.fingerprint);
    expect(otherContent.fileCrc64).not.toBe(base.fileCrc64);
    expect(otherName.fileHash).toBe(base.fileHash);
    expect(otherName.fingerprint).not.toBe(base.fingerprint);
    expect(otherName.fileCrc64).toBe(base.fileCrc64);
    expect(otherTime.fileHash).toBe(base.fileHash);
    expect(otherTime.fingerprint).not.toBe(base.fingerprint);
    expect(otherTime.fileCrc64).toBe(base.fileCrc64);
  });

  it('0 字节文件 SHA-256 与 CRC64 均符合算法空内容值', async () => {
    const result = await computeFileHashAndFingerprint(makeFile(Buffer.alloc(0), 'empty.bin'));
    expect(result.fileHash).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(result.fileCrc64).toBe('0');
  });

  it('大文件分块增量计算与一次性计算一致', async () => {
    const content = Buffer.alloc(1024 * 1024 + 123);
    for (let i = 0; i < content.length; i += 1) {
      content[i] = (i * 31 + 7) & 0xff;
    }
    const file = makeFile(content, 'large.bin');
    const chunked = await computeFileHashAndFingerprint(file, { chunkSize: 64 * 1024 });
    const oneShot = await computeFileHashAndFingerprint(file, {
      chunkSize: content.length + 1,
    });
    const expectedHash = createHash('sha256').update(content).digest('hex');
    expect(chunked.fileHash).toBe(expectedHash);
    expect(chunked.fileCrc64).toBe(referenceCrc64(content));
    expect(chunked.fingerprint).toBe(
      createHash('sha256')
        .update(`large.bin\n${content.length}\n1700000000000\n${expectedHash}`)
        .digest('hex'),
    );
    expect(oneShot).toEqual(chunked);
  });

  it('SHA-256 与 CRC64 共用进度回调，支持取消', async () => {
    const content = Buffer.alloc(25, 1);
    const progress: Array<[number, number]> = [];
    const result = await computeFileHashAndFingerprint(makeFile(content), {
      chunkSize: 10,
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });
    expect(result.fileHash).toBe(createHash('sha256').update(content).digest('hex'));
    expect(result.fileCrc64).toBe(referenceCrc64(content));
    expect(progress).toEqual([
      [0, 25],
      [10, 25],
      [20, 25],
      [25, 25],
    ]);

    let checks = 0;
    await expect(
      computeFileHashAndFingerprint(makeFile(content), {
        chunkSize: 5,
        isCancelled: () => {
          checks += 1;
          return checks > 2;
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    await expect(
      computeFileHashAndFingerprint(makeFile(content), { isCancelled: () => true }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('CRC64 十六进制结果转为无符号 64 位十进制字符串且无精度丢失', () => {
    expect(crc64HexToDecimalString('0000000000000000')).toBe('0');
    expect(crc64HexToDecimalString('0000000000000001')).toBe('1');
    expect(crc64HexToDecimalString('7fffffffffffffff')).toBe('9223372036854775807');
    expect(crc64HexToDecimalString('8000000000000000')).toBe('9223372036854775808');
    expect(crc64HexToDecimalString('ffffffffffffffff')).toBe('18446744073709551615');
    expect(crc64HexToDecimalString('995dc9bbdf1939fa')).toBe('11051210869376104954');
    expect(String(Number('11051210869376104954'))).not.toBe('11051210869376104954');
    expect(() => crc64HexToDecimalString('123')).toThrow();
    expect(() => crc64HexToDecimalString('zzzzzzzzzzzzzzzz')).toThrow();
  });

  it('分片 MD5 与 Node crypto 一致', async () => {
    const blob = new Blob([new Uint8Array(Buffer.from('hello arkiv'))]);
    const checksum = await computeBlobMd5(blob);
    expect(checksum).toBe(createHash('md5').update('hello arkiv').digest('hex'));
    expect(await computeBlobMd5(new Blob([]))).toBe('d41d8cd98f00b204e9800998ecf8427e');
  });
});
