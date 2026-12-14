import { bigIntToId, bigIntToNumber, parseBigIntId } from './bigint';

describe('bigint 序列化约定', () => {
  it('ID 转为字符串', () => {
    expect(bigIntToId(123n)).toBe('123');
    expect(bigIntToId(9007199254740993n)).toBe('9007199254740993');
  });

  it('size 转为安全整数 number', () => {
    expect(bigIntToNumber(0n)).toBe(0);
    expect(bigIntToNumber(10737418240n)).toBe(10737418240);
    expect(() => bigIntToNumber(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toThrow(RangeError);
  });

  it('解析合法 ID 字符串并拒绝非法值', () => {
    expect(parseBigIntId('1')).toBe(1n);
    expect(parseBigIntId('18446744073709551615')).toBe(18446744073709551615n);
    expect(parseBigIntId('0')).toBeNull();
    expect(parseBigIntId('-1')).toBeNull();
    expect(parseBigIntId('12abc')).toBeNull();
    expect(parseBigIntId('18446744073709551616')).toBeNull();
  });
});
