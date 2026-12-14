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
});
