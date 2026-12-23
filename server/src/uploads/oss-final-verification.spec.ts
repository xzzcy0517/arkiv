import {
  canonicalCrc64,
  compareOssContentType,
  normalizeOssContentType,
  verifyOssCrc64,
} from './oss-final-verification';

describe('oss-final-verification 最终对象校验纯函数', () => {
  describe('canonicalCrc64', () => {
    it.each([
      ['0', '0'],
      ['123456789', '123456789'],
      ['9007199254740993', '9007199254740993'],
      ['18446744073709551615', '18446744073709551615'],
      [' 123 ', '123'],
      ['000123', '123'],
    ])('合法无符号 64 位十进制 "%s" 规范化为 "%s"', (input, expected) => {
      expect(canonicalCrc64(input)).toBe(expected);
    });

    it.each([
      null,
      undefined,
      '',
      '  ',
      '-1',
      '+1',
      '1.5',
      '1e5',
      '0x10',
      '12a',
      '18446744073709551616',
      '99999999999999999999',
    ])('非法值 %p 返回 null', (input) => {
      expect(canonicalCrc64(input)).toBeNull();
    });
  });

  describe('verifyOssCrc64（统一严格策略 + BigInt 安全比较）', () => {
    it('预期与 OSS 返回值一致（含超过 Number.MAX_SAFE_INTEGER 的无符号 64 位值）→ match', () => {
      expect(verifyOssCrc64('18446744073709551614', ['18446744073709551614'])).toEqual({
        status: 'match',
        expected: '18446744073709551614',
        actual: '18446744073709551614',
      });
    });

    it('前导零按数值等价比较；多个候选值全部一致才通过', () => {
      expect(verifyOssCrc64('123456789', ['000123456789', '123456789'])).toEqual({
        status: 'match',
        expected: '123456789',
        actual: '123456789',
      });
      expect(verifyOssCrc64('123456789', ['123456789', '987654321'])).toEqual({
        status: 'mismatch',
        expected: '123456789',
        actual: '123456789',
      });
    });

    it('数值不一致或任一候选非法 → mismatch', () => {
      expect(verifyOssCrc64('123456789', ['123456788'])).toEqual({
        status: 'mismatch',
        expected: '123456789',
        actual: '123456788',
      });
      expect(verifyOssCrc64('123456789', ['not-a-crc64'])).toEqual({
        status: 'mismatch',
        expected: '123456789',
        actual: 'not-a-crc64',
      });
      expect(verifyOssCrc64('not-a-crc64', ['123456789'])).toEqual({
        status: 'mismatch',
        expected: 'not-a-crc64',
      });
    });

    it('严格策略：预期缺失 → expected_missing，OSS 缺失 → actual_missing', () => {
      expect(verifyOssCrc64(null, ['123456789'])).toEqual({ status: 'expected_missing' });
      expect(verifyOssCrc64(undefined, ['123456789'])).toEqual({ status: 'expected_missing' });
      expect(verifyOssCrc64('123456789', [])).toEqual({
        status: 'actual_missing',
        expected: '123456789',
      });
      expect(verifyOssCrc64('123456789', [undefined, null, '  '])).toEqual({
        status: 'actual_missing',
        expected: '123456789',
      });
    });
  });

  describe('Content-Type 比较', () => {
    it('忽略参数、空白与大小写', () => {
      expect(normalizeOssContentType('Application/PDF; charset=binary')).toBe('application/pdf');
      expect(normalizeOssContentType(undefined)).toBeNull();
      expect(normalizeOssContentType('')).toBeNull();
      expect(compareOssContentType('application/pdf', 'application/pdf; charset=UTF-8')).toEqual({
        status: 'match',
        expected: 'application/pdf',
        actual: 'application/pdf',
      });
    });

    it('不一致与缺失', () => {
      expect(compareOssContentType('application/pdf', 'application/octet-stream')).toEqual({
        status: 'mismatch',
        expected: 'application/pdf',
        actual: 'application/octet-stream',
      });
      expect(compareOssContentType('application/pdf', undefined)).toEqual({
        status: 'missing',
        expected: 'application/pdf',
        actual: null,
      });
    });
  });
});
