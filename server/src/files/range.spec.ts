import { parseRangeHeader } from './range';

describe('Range 请求头解析', () => {
  it('无 Range 返回 none', () => {
    expect(parseRangeHeader(undefined, 10)).toEqual({ kind: 'none' });
    expect(parseRangeHeader('', 10)).toEqual({ kind: 'none' });
  });

  it('解析各类合法单区间并正确截断', () => {
    expect(parseRangeHeader('bytes=0-0', 10)).toEqual({
      kind: 'range',
      start: 0,
      end: 0,
      length: 1,
    });
    expect(parseRangeHeader('bytes=0-3', 10)).toEqual({
      kind: 'range',
      start: 0,
      end: 3,
      length: 4,
    });
    expect(parseRangeHeader('bytes=3-6', 10)).toEqual({
      kind: 'range',
      start: 3,
      end: 6,
      length: 4,
    });
    expect(parseRangeHeader('bytes=7-', 10)).toEqual({
      kind: 'range',
      start: 7,
      end: 9,
      length: 3,
    });
    expect(parseRangeHeader('bytes=0-', 10)).toEqual({
      kind: 'range',
      start: 0,
      end: 9,
      length: 10,
    });
    expect(parseRangeHeader('bytes=-2', 10)).toEqual({
      kind: 'range',
      start: 8,
      end: 9,
      length: 2,
    });
    expect(parseRangeHeader('bytes=-100', 10)).toEqual({
      kind: 'range',
      start: 0,
      end: 9,
      length: 10,
    });
    expect(parseRangeHeader('bytes=5-100', 10)).toEqual({
      kind: 'range',
      start: 5,
      end: 9,
      length: 5,
    });
    expect(parseRangeHeader('bytes=9-9', 10)).toEqual({
      kind: 'range',
      start: 9,
      end: 9,
      length: 1,
    });
    expect(parseRangeHeader('BYTES=2-4', 10)).toEqual({
      kind: 'range',
      start: 2,
      end: 4,
      length: 3,
    });
    expect(parseRangeHeader('bytes=0-', 1)).toEqual({
      kind: 'range',
      start: 0,
      end: 0,
      length: 1,
    });
  });

  it('非法/越界/多区间返回 unsatisfiable', () => {
    for (const header of [
      'bytes=10-',
      'bytes=10-10',
      'bytes=5-2',
      'bytes=-0',
      'bytes=0-1,3-4',
      'bytes=0-1, 3-4',
      'bytes=abc',
      'bytes=0-abc',
      'bytes=abc-1',
      'items=0-1',
      'bytes=',
      'bytes=-',
      'bytes=--',
      'bytes=0--1',
      'bytes=-5-',
      'bytes= 0-1',
      'bytes=0-1 ',
      'bytes=+1-2',
      'bytes=1.5-2',
      'bytes=-1.5',
    ]) {
      expect(parseRangeHeader(header, 10)).toEqual({ kind: 'unsatisfiable' });
    }
  });

  it('0 字节文件任何 Range 均不可满足', () => {
    expect(parseRangeHeader('bytes=0-', 0)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=0-0', 0)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=-1', 0)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader(undefined, 0)).toEqual({ kind: 'none' });
  });
});
