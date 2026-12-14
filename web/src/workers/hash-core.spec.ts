import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { buildFingerprintString, computeBlobMd5, computeFileHashAndFingerprint } from './hash-core';

function makeFile(
  content: string | Buffer,
  name = 'sample.txt',
  lastModified = 1700000000000,
): File {
  const blobPart = typeof content === 'string' ? content : new Uint8Array(content);
  return new File([blobPart], name, { lastModified });
}

describe('文件哈希核心算法', () => {
  it('SHA-256 与指纹公式与约定一致，且同一文件结果稳定', async () => {
    const file = makeFile('hello arkiv');
    const expectedHash = createHash('sha256').update('hello arkiv').digest('hex');
    const result1 = await computeFileHashAndFingerprint(file);
    const result2 = await computeFileHashAndFingerprint(file);
    expect(result1).toEqual(result2);
    expect(result1.fileHash).toBe(expectedHash);
    const expectedFingerprint = createHash('sha256')
      .update(`sample.txt\n11\n1700000000000\n${expectedHash}`)
      .digest('hex');
    expect(result1.fingerprint).toBe(expectedFingerprint);
    expect(buildFingerprintString('sample.txt', 11, 1700000000000, expectedHash)).toBe(
      `sample.txt\n11\n1700000000000\n${expectedHash}`,
    );
  });

  it('内容/文件名/大小/修改时间变化时指纹变化', async () => {
    const base = await computeFileHashAndFingerprint(makeFile('same'));
    const otherContent = await computeFileHashAndFingerprint(makeFile('diff'));
    const otherName = await computeFileHashAndFingerprint(makeFile('same', 'other.txt'));
    const otherTime = await computeFileHashAndFingerprint(
      makeFile('same', 'sample.txt', 1700000000001),
    );
    expect(otherContent.fileHash).not.toBe(base.fileHash);
    expect(otherContent.fingerprint).not.toBe(base.fingerprint);
    expect(otherName.fileHash).toBe(base.fileHash);
    expect(otherName.fingerprint).not.toBe(base.fingerprint);
    expect(otherTime.fileHash).toBe(base.fileHash);
    expect(otherTime.fingerprint).not.toBe(base.fingerprint);
  });

  it('0 字节文件哈希与已知空文件 SHA-256 一致', async () => {
    const result = await computeFileHashAndFingerprint(makeFile(Buffer.alloc(0), 'empty.bin'));
    expect(result.fileHash).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('分块增量读取并上报进度，支持取消', async () => {
    const content = Buffer.alloc(25, 1);
    const progress: Array<[number, number]> = [];
    const result = await computeFileHashAndFingerprint(makeFile(content), {
      chunkSize: 10,
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });
    expect(result.fileHash).toBe(createHash('sha256').update(content).digest('hex'));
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
  });

  it('分片 MD5 与 Node crypto 一致', async () => {
    const blob = new Blob([new Uint8Array(Buffer.from('hello arkiv'))]);
    const checksum = await computeBlobMd5(blob);
    expect(checksum).toBe(createHash('md5').update('hello arkiv').digest('hex'));
    expect(await computeBlobMd5(new Blob([]))).toBe('d41d8cd98f00b204e9800998ecf8427e');
  });
});
