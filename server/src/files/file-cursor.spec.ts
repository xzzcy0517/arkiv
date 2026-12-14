import { decodeFileCursor, encodeFileCursor } from './file-cursor';

describe('文件列表游标编解码', () => {
  it('编码后可还原时间与 ID', () => {
    const uploadedAt = new Date('2026-12-14T13:00:00.123Z');
    const raw = encodeFileCursor({ uploadedAt, id: 123456789012345n });
    expect(raw).not.toContain('123456789012345');
    const decoded = decodeFileCursor(raw);
    expect(decoded?.uploadedAt.toISOString()).toBe(uploadedAt.toISOString());
    expect(decoded?.id).toBe(123456789012345n);
  });

  it('非法游标返回 null', () => {
    expect(decodeFileCursor('')).toBeNull();
    expect(decodeFileCursor('!!!')).toBeNull();
    expect(decodeFileCursor(Buffer.from('not-json').toString('base64url'))).toBeNull();
    expect(
      decodeFileCursor(Buffer.from(JSON.stringify({ t: 'bad', i: '1' })).toString('base64url')),
    ).toBeNull();
    expect(
      decodeFileCursor(
        Buffer.from(JSON.stringify({ t: '2026-01-01T00:00:00.000Z', i: 'abc' })).toString(
          'base64url',
        ),
      ),
    ).toBeNull();
    expect(decodeFileCursor('a'.repeat(600))).toBeNull();
  });
});
