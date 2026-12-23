import { Readable } from 'node:stream';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  isOssNoSuchUploadError,
  isOssObjectNotFoundError,
  isRetryableOssClientError,
  OssClientError,
} from './oss-client.errors';
import type { OssCompletePartInput } from './oss-client.types';
import { OssFakeClient } from '../../test-utils/oss-fake.client';

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString('utf8');
}

describe('OssFakeClient（无网络/密钥测试替身）', () => {
  it('支持 >1000 片 ListParts 聚合与完整分片上传生命周期', async () => {
    const fake = new OssFakeClient({ bucket: 'fake-bucket' });
    const seededUploadId = fake.seedMultipartUpload({
      objectKey: 'dev/files/session-1/big.bin',
      uploadId: 'upload-big',
      contentType: 'application/octet-stream',
      parts: Array.from({ length: 1001 }, (_, index) => ({
        partNumber: index + 1,
        etag: `"ETAG-${index + 1}"`,
        size: 100,
      })),
      completeEtag: '"BIG-ETAG"',
      hashCrc64Ecma: '7777777777777777777',
    });

    const listed = await fake.listParts({
      objectKey: 'dev/files/session-1/big.bin',
      uploadId: seededUploadId,
    });
    expect(listed.parts).toHaveLength(1001);
    expect(listed.parts[0]).toMatchObject({ partNumber: 1, etag: '"ETAG-1"', size: 100 });
    expect(listed.parts[1000]).toMatchObject({
      partNumber: 1001,
      etag: '"ETAG-1001"',
      size: 100,
    });

    const parts: OssCompletePartInput[] = listed.parts.map((item) => ({
      partNumber: item.partNumber,
      etag: item.etag,
    }));
    const completed = await fake.completeMultipartUpload({
      objectKey: 'dev/files/session-1/big.bin',
      uploadId: seededUploadId,
      parts,
    });
    expect(completed).toMatchObject({
      bucket: 'fake-bucket',
      objectKey: 'dev/files/session-1/big.bin',
      etag: '"BIG-ETAG"',
      hashCrc64Ecma: '7777777777777777777',
    });
    expect(fake.getMultipartUploads()).toEqual([]);

    const head = await fake.headObject({ objectKey: 'dev/files/session-1/big.bin' });
    expect(head).toMatchObject({
      contentLength: 1001 * 100,
      contentType: 'application/octet-stream',
      etag: '"BIG-ETAG"',
      hashCrc64Ecma: '7777777777777777777',
    });

    // 不存在的 uploadId 在 complete/listParts 中表现为 NoSuchUpload
    await expect(
      fake.listParts({ objectKey: 'dev/files/session-1/big.bin', uploadId: seededUploadId }),
    ).rejects.toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      ossCode: 'NoSuchUpload',
      operation: 'listParts',
      retryable: false,
    });
    expect(fake.calls.map((call) => call.operation)).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'listParts',
    ]);
  });

  it('支持 initiate → 分片 → complete → head/getObject/delete 完整流程与内容拼接', async () => {
    const fake = new OssFakeClient();
    const initiated = await fake.initiateMultipartUpload({
      objectKey: 'dev/files/session-2/text.txt',
      contentType: 'text/plain',
    });
    expect(initiated.uploadId).toBe('fake-upload-1');
    expect(initiated.bucket).toBe('fake-oss-bucket');
    expect(initiated.requestId).toMatch(/^fake-request-/);

    fake.addUploadPart(initiated.uploadId, {
      partNumber: 1,
      etag: '"A"',
      size: 3,
      content: 'hel',
    });
    fake.addUploadPart(initiated.uploadId, {
      partNumber: 2,
      etag: '"B"',
      size: 2,
      content: 'lo',
    });
    const parts = await fake.listParts({
      objectKey: 'dev/files/session-2/text.txt',
      uploadId: initiated.uploadId,
    });
    expect(parts.parts.map((item) => item.partNumber)).toEqual([1, 2]);

    const completed = await fake.completeMultipartUpload({
      objectKey: 'dev/files/session-2/text.txt',
      uploadId: initiated.uploadId,
      parts: [
        { partNumber: 2, etag: '"B"' },
        { partNumber: 1, etag: '"A"' },
      ],
    });
    expect(completed.etag).toMatch(/^"[0-9a-f]{32}"$/);

    const head = await fake.headObject({ objectKey: 'dev/files/session-2/text.txt' });
    expect(head).toMatchObject({
      contentLength: 5,
      contentType: 'text/plain',
    });

    const full = await fake.getObject({ objectKey: 'dev/files/session-2/text.txt' });
    expect(full.statusCode).toBe(200);
    expect(full.contentLength).toBe(5);
    expect(await readAll(full.stream)).toBe('hello');

    const ranged = await fake.getObject({
      objectKey: 'dev/files/session-2/text.txt',
      range: { start: 1, end: 3 },
    });
    expect(ranged).toMatchObject({
      statusCode: 206,
      contentLength: 3,
      contentRange: 'bytes 1-3/5',
    });
    expect(await readAll(ranged.stream)).toBe('ell');

    await fake.deleteObject({ objectKey: 'dev/files/session-2/text.txt' });
    await expect(
      fake.headObject({ objectKey: 'dev/files/session-2/text.txt' }),
    ).resolves.toBeNull();
    expect(fake.hasObject('dev/files/session-2/text.txt')).toBe(false);
    // 幂等删除
    await expect(
      fake.deleteObject({ objectKey: 'dev/files/session-2/text.txt' }),
    ).resolves.toBeUndefined();
  });

  it('对象缺失语义：headObject 返回 null，getObject 抛 OSS_OBJECT_NOT_FOUND，Range 越界抛 InvalidRange', async () => {
    const fake = new OssFakeClient();
    await expect(fake.headObject({ objectKey: 'dev/missing.bin' })).resolves.toBeNull();

    const missingError = await fake
      .getObject({ objectKey: 'dev/missing.bin' })
      .catch((caught: unknown) => caught);
    expect(missingError).toBeInstanceOf(OssClientError);
    expect(missingError).toMatchObject({
      operation: 'getObject',
      code: ErrorCode.OSS_OBJECT_NOT_FOUND,
      ossCode: 'NoSuchKey',
      retryable: false,
    });
    expect((missingError as AppException).getStatus()).toBe(404);
    expect(isOssObjectNotFoundError(missingError)).toBe(true);

    fake.seedObject({
      objectKey: 'dev/empty.bin',
      content: '',
      contentType: 'application/octet-stream',
      hashCrc64Ecma: '0',
    });
    const emptyHead = await fake.headObject({ objectKey: 'dev/empty.bin' });
    expect(emptyHead).toMatchObject({ contentLength: 0, hashCrc64Ecma: '0' });

    const rangeError = await fake
      .getObject({ objectKey: 'dev/empty.bin', range: { start: 0, end: 0 } })
      .catch((caught: unknown) => caught);
    expect(rangeError).toMatchObject({
      operation: 'getObject',
      code: ErrorCode.OSS_UPLOAD_FAILED,
      ossCode: 'InvalidRange',
      retryable: false,
    });
    expect((rangeError as AppException).getStatus()).toBe(502);
  });

  it('ListMultipartUploads 支持前缀与 Marker 分页（同 Key 多 uploadId 正确续页）', async () => {
    const fake = new OssFakeClient({ defaultMaxUploads: 2 });
    fake.seedMultipartUpload({ objectKey: 'dev/a.pdf', uploadId: 'dev-a-1' });
    fake.seedMultipartUpload({ objectKey: 'dev/a.pdf', uploadId: 'dev-a-2' });
    fake.seedMultipartUpload({ objectKey: 'dev/a.pdf', uploadId: 'dev-a-3' });
    fake.seedMultipartUpload({ objectKey: 'dev/b.pdf', uploadId: 'dev-b-1' });
    fake.seedMultipartUpload({ objectKey: 'arkiv/c.pdf', uploadId: 'arkiv-c-1' });

    const collected: string[] = [];
    const seenKeys: string[] = [];
    let keyMarker: string | undefined;
    let uploadIdMarker: string | undefined;
    let pages = 0;
    while (true) {
      const page = await fake.listMultipartUploads({
        prefix: 'dev/',
        ...(keyMarker ? { keyMarker } : {}),
        ...(uploadIdMarker ? { uploadIdMarker } : {}),
      });
      pages += 1;
      expect(page.maxUploads).toBe(2);
      for (const upload of page.uploads) {
        collected.push(upload.uploadId);
        seenKeys.push(upload.key);
      }
      if (!page.isTruncated) break;
      keyMarker = page.nextKeyMarker;
      uploadIdMarker = page.nextUploadIdMarker;
      expect(pages).toBeLessThan(10);
    }

    expect(pages).toBe(2);
    expect(seenKeys).toEqual(['dev/a.pdf', 'dev/a.pdf', 'dev/a.pdf', 'dev/b.pdf']);
    expect(collected).toEqual(['dev-a-1', 'dev-a-2', 'dev-a-3', 'dev-b-1']);

    const secondPage = await fake.listMultipartUploads({
      prefix: 'dev/',
      keyMarker: 'dev/a.pdf',
      uploadIdMarker: 'dev-a-2',
      maxUploads: 10,
    });
    expect(secondPage.uploads.map((upload) => upload.uploadId)).toEqual(['dev-a-3', 'dev-b-1']);
    expect(secondPage.isTruncated).toBe(false);
  });

  it('NoSuchUpload 与对象/上传不存在语义', async () => {
    const fake = new OssFakeClient();
    const listError = await fake
      .listParts({ objectKey: 'dev/a.pdf', uploadId: 'missing' })
      .catch((caught: unknown) => caught);
    expect(listError).toMatchObject({
      operation: 'listParts',
      code: ErrorCode.OSS_UPLOAD_FAILED,
      ossCode: 'NoSuchUpload',
      retryable: false,
    });
    expect(isOssNoSuchUploadError(listError)).toBe(true);

    const completeError = await fake
      .completeMultipartUpload({
        objectKey: 'dev/a.pdf',
        uploadId: 'missing',
        parts: [{ partNumber: 1, etag: '"ETAG-1"' }],
      })
      .catch((caught: unknown) => caught);
    expect(completeError).toMatchObject({
      operation: 'completeMultipartUpload',
      code: ErrorCode.OSS_COMPLETE_FAILED,
      ossCode: 'NoSuchUpload',
      retryable: false,
    });
    expect(isOssNoSuchUploadError(completeError)).toBe(true);

    // abort 对不存在 uploadId 幂等成功
    await expect(
      fake.abortMultipartUpload({ objectKey: 'dev/a.pdf', uploadId: 'missing' }),
    ).resolves.toBeUndefined();
  });

  it('失败注入：超时、网络、重试次数、按对象/上传过滤与持续失败', async () => {
    const fake = new OssFakeClient();
    fake.seedObject({ objectKey: 'dev/a.bin', content: 'a' });
    fake.seedObject({ objectKey: 'dev/b.bin', content: 'b' });
    fake.seedObject({ objectKey: 'dev/c.bin', content: 'c' });

    fake.failNext('headObject', { kind: 'timeout' });
    const timeoutError = await fake
      .headObject({ objectKey: 'dev/a.bin' })
      .catch((caught: unknown) => caught);
    expect(timeoutError).toBeInstanceOf(OssClientError);
    expect(timeoutError).toMatchObject({
      operation: 'headObject',
      code: ErrorCode.OSS_UPLOAD_FAILED,
      retryable: true,
    });
    expect(isRetryableOssClientError(timeoutError)).toBe(true);
    // 只失败一次，后续正常
    await expect(fake.headObject({ objectKey: 'dev/a.bin' })).resolves.toMatchObject({
      contentLength: 1,
    });

    // times 控制连续失败次数，按 objectKey 过滤
    fake.failNext('headObject', { kind: 'network', code: 'ECONNRESET', objectKey: 'dev/b.bin' });
    fake.failNext('headObject', { kind: 'network', code: 'ECONNRESET', objectKey: 'dev/b.bin' });
    await expect(fake.headObject({ objectKey: 'dev/a.bin' })).resolves.toMatchObject({
      contentLength: 1,
    });
    await expect(fake.headObject({ objectKey: 'dev/b.bin' })).rejects.toMatchObject({
      operation: 'headObject',
      retryable: true,
    });
    await expect(fake.headObject({ objectKey: 'dev/b.bin' })).rejects.toBeInstanceOf(
      OssClientError,
    );
    await expect(fake.headObject({ objectKey: 'dev/b.bin' })).resolves.toMatchObject({
      contentLength: 1,
    });

    // 持续失败与显式覆盖 retryable
    fake.setFailure('headObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      requestId: 'fake-req-503',
      retryable: false,
    });
    const persistentError = await fake
      .headObject({ objectKey: 'dev/c.bin' })
      .catch((caught: unknown) => caught);
    expect(persistentError).toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      ossCode: 'ServiceUnavailable',
      requestId: 'fake-req-503',
      retryable: false,
    });
    fake.setFailure('headObject', null);
    await expect(fake.headObject({ objectKey: 'dev/c.bin' })).resolves.toMatchObject({
      contentLength: 1,
    });

    // 按 uploadId 过滤单个 abort 失败，其他上传任务仍可中止
    const uploadA = fake.seedMultipartUpload({ objectKey: 'dev/u1.bin', uploadId: 'u-1' });
    const uploadB = fake.seedMultipartUpload({ objectKey: 'dev/u2.bin', uploadId: 'u-2' });
    fake.failNext('abortMultipartUpload', {
      kind: 'oss-error',
      code: 'AccessDenied',
      uploadId: uploadA,
      requestId: 'fake-abort-denied',
    });
    await expect(
      fake.abortMultipartUpload({ objectKey: 'dev/u1.bin', uploadId: uploadA }),
    ).rejects.toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      ossCode: 'AccessDenied',
      retryable: false,
    });
    await expect(
      fake.abortMultipartUpload({ objectKey: 'dev/u2.bin', uploadId: uploadB }),
    ).resolves.toBeUndefined();
    expect(fake.getMultipartUploads().map((upload) => upload.uploadId)).toEqual([uploadA]);

    // complete 失败按 OSS_COMPLETE_FAILED 映射
    fake.failNext('completeMultipartUpload', {
      kind: 'oss-error',
      code: 'InternalError',
      requestId: 'fake-complete-err',
    });
    await expect(
      fake.completeMultipartUpload({
        objectKey: 'dev/u1.bin',
        uploadId: uploadA,
        parts: [{ partNumber: 1, etag: '"X"' }],
      }),
    ).rejects.toMatchObject({
      operation: 'completeMultipartUpload',
      code: ErrorCode.OSS_COMPLETE_FAILED,
      ossCode: 'InternalError',
      requestId: 'fake-complete-err',
      retryable: true,
    });

    // 敏感错误信息经 0.3 脱敏，不出现在异常体
    fake.failNext('putObject', {
      kind: 'oss-error',
      code: 'AccessDenied',
      message:
        'AccessKeyId=LTAI5tMockAccessKeyId0x4f AccessKeySecret=secret-marker Signature=sig-marker',
    });
    const sensitiveError = await fake
      .putObject({ objectKey: 'dev/x.bin', body: 'x', contentType: 'text/plain' })
      .catch((caught: unknown) => caught);
    const serialized = JSON.stringify({
      message: (sensitiveError as OssClientError).message,
      details: (sensitiveError as OssClientError).details,
    });
    expect(serialized).not.toContain('LTAI5tMockAccessKeyId0x4f');
    expect(serialized).not.toContain('secret-marker');
    expect(serialized).not.toContain('sig-marker');
  });

  it('支持对象元数据预置、reset/clearCalls 与 getObject 流内容', async () => {
    const fake = new OssFakeClient({ now: () => new Date('2026-01-02T03:04:05.000Z') });
    fake.seedObject({
      objectKey: 'dev/icon.svg',
      content: '<svg>ok</svg>',
      contentType: 'image/svg+xml',
      etag: '"SVG-ETAG"',
      hashCrc64Ecma: '424242',
    });
    const head = await fake.headObject({ objectKey: 'dev/icon.svg' });
    expect(head).toMatchObject({
      contentLength: 13,
      contentType: 'image/svg+xml',
      etag: '"SVG-ETAG"',
      hashCrc64Ecma: '424242',
      lastModified: '2026-01-02T03:04:05.000Z',
    });
    const object = await fake.getObject({ objectKey: 'dev/icon.svg' });
    expect(object).toMatchObject({
      statusCode: 200,
      contentLength: 13,
      contentType: 'image/svg+xml',
      etag: '"SVG-ETAG"',
      hashCrc64Ecma: '424242',
      lastModified: '2026-01-02T03:04:05.000Z',
    });
    expect(await readAll(object.stream)).toBe('<svg>ok</svg>');
    expect(fake.getStoredObjectContent('dev/icon.svg')?.toString('utf8')).toBe('<svg>ok</svg>');

    fake.resetCalls();
    expect(fake.calls).toHaveLength(0);
    fake.reset();
    expect(fake.hasObject('dev/icon.svg')).toBe(false);
    expect(fake.getMultipartUploads()).toEqual([]);
  });

  it('putObject 支持通过 putObjectMetadata 模拟 CRC64/ETag 响应头（0 字节等场景）', async () => {
    const fake = new OssFakeClient({
      now: () => new Date('2026-01-02T03:04:05.000Z'),
      putObjectMetadata: () => ({ etag: '"EMPTY-ETAG"', hashCrc64Ecma: '0' }),
    });
    const result = await fake.putObject({
      objectKey: 'dev/empty.txt',
      body: '',
      contentType: 'text/plain',
    });
    expect(result).toMatchObject({ etag: '"EMPTY-ETAG"', hashCrc64Ecma: '0' });
    const head = await fake.headObject({ objectKey: 'dev/empty.txt' });
    expect(head).toMatchObject({
      contentLength: 0,
      contentType: 'text/plain',
      etag: '"EMPTY-ETAG"',
      hashCrc64Ecma: '0',
      lastModified: '2026-01-02T03:04:05.000Z',
    });
    const object = await fake.getObject({ objectKey: 'dev/empty.txt' });
    expect(object).toMatchObject({ statusCode: 200, contentLength: 0, hashCrc64Ecma: '0' });
    expect(await readAll(object.stream)).toBe('');
  });
});
