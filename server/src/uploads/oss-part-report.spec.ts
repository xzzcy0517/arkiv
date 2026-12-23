import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import {
  isOssPartRecordCompatible,
  ossPartConflict,
  parseOssPartIndex,
  parseOssPartReport,
  type OssPartReport,
} from './oss-part-report';

const VALID_MD5 = '0123456789abcdef0123456789abcdef';
const VALID_ETAG = 'fedcba9876543210fedcba9876543210';
const VALID_BODY = { size: 4, checksum: VALID_MD5, etag: `"${VALID_ETAG}"` };

function captureError(action: () => unknown): AppException {
  try {
    action();
  } catch (error) {
    if (error instanceof AppException) return error;
    throw error;
  }
  throw new Error('预期抛出 AppException，但未抛出');
}

function expectPartInvalid(error: AppException, field?: string): void {
  expect(error.code).toBe(ErrorCode.OSS_PART_INVALID);
  expect(error.getStatus()).toBe(400);
  if (field !== undefined) {
    expect(error.details).toMatchObject({ field });
  }
}

describe('OSS 分片上报校验工具', () => {
  describe('分片索引解析', () => {
    it('接受 0 起始范围内的合法整数索引', () => {
      expect(parseOssPartIndex('0', 1)).toBe(0);
      expect(parseOssPartIndex('2', 3)).toBe(2);
      expect(parseOssPartIndex('9999', 10000)).toBe(9999);
    });

    it.each(['', 'abc', '-1', '+1', '0.5', '1e2', ' 1', '1 ', '1\n', '9999999999999999'])(
      '非法格式 %j 返回 400 OSS_PART_INVALID',
      (raw) => {
        const error = captureError(() => parseOssPartIndex(raw, 5));
        expectPartInvalid(error, 'index');
      },
    );

    it('越界索引与 0 字节会话返回 400 OSS_PART_INVALID', () => {
      for (const [raw, totalChunks] of [
        ['3', 3],
        ['99', 3],
        ['0', 0],
      ] as const) {
        const error = captureError(() => parseOssPartIndex(raw, totalChunks));
        expectPartInvalid(error, 'index');
        expect(error.message).toContain('超出范围');
      }
    });
  });

  describe('上报请求体校验', () => {
    it('合法请求返回归一化值：checksum 小写、etag 去引号/空白并小写', () => {
      const parsed = parseOssPartReport(
        {
          size: 4,
          checksum: VALID_MD5.toUpperCase(),
          etag: `  "${VALID_ETAG.toUpperCase()}"  `,
        },
        4,
      );
      expect(parsed).toEqual({
        size: 4,
        checksum: VALID_MD5,
        etag: VALID_ETAG,
      });
      expect(parseOssPartReport({ ...VALID_BODY, etag: VALID_ETAG }, 4).etag).toBe(VALID_ETAG);
      expect(
        parseOssPartReport(
          { size: 4, checksum: VALID_MD5.toUpperCase(), etag: VALID_ETAG.toUpperCase() },
          4,
        ),
      ).toEqual({ size: 4, checksum: VALID_MD5, etag: VALID_ETAG });
    });

    it('非对象、数组与未知字段被拒绝', () => {
      for (const payload of [undefined, null, [], 'x', 1, true]) {
        const error = captureError(() => parseOssPartReport(payload, 4));
        expectPartInvalid(error, 'body');
      }
      const extra = captureError(() => parseOssPartReport({ ...VALID_BODY, extra: true }, 4));
      expectPartInvalid(extra, 'body');
      expect(extra.message).toContain('不支持');
    });

    it.each([undefined, null, '4', 4.5, -1, NaN, Infinity, 3, 5])(
      'size=%j 非预期大小被拒绝',
      (size) => {
        const error = captureError(() =>
          parseOssPartReport({ size, checksum: VALID_MD5, etag: VALID_ETAG }, 4),
        );
        expectPartInvalid(error, 'size');
      },
    );

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['short', VALID_MD5.slice(0, 31)],
      ['long', `${VALID_MD5}0`],
      ['non-hex', 'g'.repeat(32)],
      ['quoted', `"${VALID_MD5}"`],
      ['number', 123],
      ['null', null],
    ])('checksum %s 被拒绝', (_label, checksum) => {
      const error = captureError(() =>
        parseOssPartReport({ size: 4, checksum, etag: VALID_ETAG }, 4),
      );
      expectPartInvalid(error, 'checksum');
    });

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['empty quotes', '""'],
      ['quotes only', '"'],
      ['non-hex', `"${'z'.repeat(32)}"`],
      ['short', `"${VALID_ETAG.slice(0, 31)}"`],
      ['long', `"${VALID_ETAG}0"`],
      ['weak', `W/"${VALID_ETAG}"`],
      ['unbalanced quote', `"${VALID_ETAG}`],
      ['extra suffix', `"${VALID_ETAG}"x`],
      ['number', 123],
      ['null', null],
    ])('etag %s 被拒绝', (_label, etag) => {
      const error = captureError(() =>
        parseOssPartReport({ size: 4, checksum: VALID_MD5, etag }, 4),
      );
      expectPartInvalid(error, 'etag');
    });

    it('预期分片大小非法时拒绝（0 字节/异常会话）', () => {
      const error = captureError(() => parseOssPartReport(VALID_BODY, 0));
      expectPartInvalid(error, 'size');
    });
  });

  describe('已有记录兼容性与冲突错误', () => {
    const report: OssPartReport = { size: 4, checksum: VALID_MD5, etag: VALID_ETAG };

    it('归一化后 size/checksum/etag 一致视为兼容；etag 为空允许补齐', () => {
      expect(
        isOssPartRecordCompatible(
          {
            chunkSize: 4,
            checksum: VALID_MD5.toUpperCase(),
            etag: `"${VALID_ETAG.toUpperCase()}"`,
          },
          report,
          4,
        ),
      ).toBe(true);
      expect(
        isOssPartRecordCompatible({ chunkSize: 4, checksum: VALID_MD5, etag: null }, report, 4),
      ).toBe(true);
    });

    it('大小/校验值/ETag 任一不一致即冲突', () => {
      expect(
        isOssPartRecordCompatible(
          { chunkSize: 3, checksum: VALID_MD5, etag: VALID_ETAG },
          report,
          4,
        ),
      ).toBe(false);
      expect(
        isOssPartRecordCompatible(
          { chunkSize: 4, checksum: VALID_ETAG, etag: VALID_ETAG },
          report,
          4,
        ),
      ).toBe(false);
      expect(
        isOssPartRecordCompatible(
          { chunkSize: 4, checksum: VALID_MD5, etag: VALID_MD5 },
          report,
          4,
        ),
      ).toBe(false);
      expect(
        isOssPartRecordCompatible({ chunkSize: 4, checksum: VALID_MD5, etag: '""' }, report, 4),
      ).toBe(false);
    });

    it('冲突错误固定为 409 OSS_PART_INVALID', () => {
      const error = ossPartConflict(2);
      expect(error.code).toBe(ErrorCode.OSS_PART_INVALID);
      expect(error.getStatus()).toBe(409);
      expect(error.details).toEqual({ chunkIndex: 2 });
      expect(error.message).toContain('不一致');
    });
  });
});
