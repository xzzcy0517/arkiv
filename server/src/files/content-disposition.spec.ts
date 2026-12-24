import {
  asciiFallbackFileName,
  buildContentDisposition,
  encodeRfc5987,
} from './content-disposition';

describe('Content-Disposition 文件名编码', () => {
  it('中文与特殊字符按 RFC 5987 编码', () => {
    const header = buildContentDisposition('attachment', '年度 报告(1).pdf');
    expect(header).toContain('attachment; filename="');
    expect(header).toContain("filename*=UTF-8''");
    expect(header).toContain(encodeRfc5987('年度 报告(1).pdf'));
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).not.toMatch(/[^\x20-\x7e]/);
    expect(header).toContain('%E5%B9%B4%E5%BA%A6%20%E6%8A%A5%E5%91%8A%281%29.pdf');
  });

  it('ASCII 回退不含引号/反斜杠且保留可打印字符', () => {
    expect(asciiFallbackFileName('report-2026.pdf')).toBe('report-2026.pdf');
    expect(asciiFallbackFileName('报告.pdf')).toBe('__.pdf');
    expect(asciiFallbackFileName('a"b\\c\n.pdf')).toBe('a_b_c_.pdf');
    expect(asciiFallbackFileName('')).toBe('download');
  });

  it('剔除控制字符避免头注入', () => {
    expect(encodeRfc5987("a'b(c)*!")).toBe('a%27b%28c%29%2A%21');
    const header = buildContentDisposition('inline', 'bad\r\nname.txt');
    expect(header).not.toMatch(/[\r\n]/);
  });

  it('CRLF 与引号/反斜杠在响应头和 OSS 解码参数中均不可注入', () => {
    const header = buildContentDisposition('attachment', '恶意\r\nX-Injected: 1"\\;报告.txt');
    // 头部只允许单行 ASCII；控制字符需在编码前删除（不能以 %0D/%0A 留给 OSS 解码）
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).not.toMatch(/%0D|%0A/i);
    expect(header).not.toMatch(/[^\x20-\x7e]/);
    const match = /^attachment; filename="([^"]*)"; filename\*=UTF-8''(\S+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, fallback, encoded] = match as unknown as [string, string, string];
    expect(fallback).not.toMatch(/["\\\r\n]/);
    expect(encoded).not.toMatch(/%0D|%0A/i);
    expect(encoded).toContain('%E6%8A%A5%E5%91%8A');
    expect(encoded).toContain('X-Injected%3A%201');
    expect(encoded).not.toContain('X-Injected: 1');
  });
});
