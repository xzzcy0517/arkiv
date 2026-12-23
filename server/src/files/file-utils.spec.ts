import { FileCategory } from '@prisma/client';
import {
  calculateTotalChunks,
  categoryForExtension,
  dedupeFileName,
  escapeLikePattern,
  extractExtension,
  findAvailableFileName,
  getExpectedChunkSize,
  mimeTypeForExtension,
  splitFileName,
  validateOriginalFileName,
} from './file-utils';

describe('文件元数据与命名工具', () => {
  it('扩展名提取：小写、去点、多点取最后一段', () => {
    expect(extractExtension('报告.PDF')).toBe('pdf');
    expect(extractExtension('a.tar.gz')).toBe('gz');
    expect(extractExtension('README')).toBe('');
    expect(extractExtension('.hidden')).toBe('');
    expect(extractExtension('file.')).toBe('');
    expect(extractExtension('x.' + 'A'.repeat(40))).toHaveLength(32);
  });

  it('文件分类映射覆盖全部类别', () => {
    expect(categoryForExtension('pdf')).toBe(FileCategory.PDF);
    expect(categoryForExtension('doc')).toBe(FileCategory.WORD);
    expect(categoryForExtension('DOCX')).toBe(FileCategory.WORD);
    expect(categoryForExtension('xls')).toBe(FileCategory.EXCEL);
    expect(categoryForExtension('xlsx')).toBe(FileCategory.EXCEL);
    expect(categoryForExtension('ppt')).toBe(FileCategory.PPT);
    expect(categoryForExtension('pptx')).toBe(FileCategory.PPT);
    for (const ext of ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg']) {
      expect(categoryForExtension(ext)).toBe(FileCategory.IMAGE);
    }
    for (const ext of ['mp4', 'webm', 'mov', 'm4v', 'ogv']) {
      expect(categoryForExtension(ext)).toBe(FileCategory.VIDEO);
    }
    for (const ext of ['mp3', 'wav', 'm4a', 'ogg', 'flac']) {
      expect(categoryForExtension(ext)).toBe(FileCategory.AUDIO);
    }
    expect(categoryForExtension('zip')).toBe(FileCategory.OTHER);
    expect(categoryForExtension('')).toBe(FileCategory.OTHER);
  });

  it('MIME 映射与未知回退', () => {
    expect(mimeTypeForExtension('pdf')).toBe('application/pdf');
    expect(mimeTypeForExtension('png')).toBe('image/png');
    expect(mimeTypeForExtension('mp4')).toBe('video/mp4');
    expect(mimeTypeForExtension('mp3')).toBe('audio/mpeg');
    expect(mimeTypeForExtension('unknownext')).toBe('application/octet-stream');
    expect(mimeTypeForExtension('')).toBe('application/octet-stream');
  });

  it('原始文件名安全校验：保留中文与空格，拒绝空名/路径/控制字符', () => {
    expect(validateOriginalFileName('  年度 报告 v2.PDF ')).toBeNull();
    expect(validateOriginalFileName('张'.repeat(255))).toBeNull();
    expect(validateOriginalFileName('')).toContain('不能为空');
    expect(validateOriginalFileName('   ')).toContain('不能为空');
    expect(validateOriginalFileName(123)).toContain('字符串');
    expect(validateOriginalFileName('张'.repeat(256))).toContain('255');
    expect(validateOriginalFileName('a/b.pdf')).toContain('路径分隔符');
    expect(validateOriginalFileName('a\\b.pdf')).toContain('路径分隔符');
    expect(validateOriginalFileName('a\nb.pdf')).toContain('控制字符');
    expect(validateOriginalFileName('a\0b.pdf')).toContain('控制字符');
    expect(validateOriginalFileName('a\rb.pdf')).toContain('控制字符');
    expect(validateOriginalFileName('.')).toContain('不合法');
    expect(validateOriginalFileName('..')).toContain('不合法');
  });

  it('同名自动重命名规则', () => {
    expect(dedupeFileName('报告.pdf', 0)).toBe('报告.pdf');
    expect(dedupeFileName('报告.pdf', 1)).toBe('报告(1).pdf');
    expect(dedupeFileName('报告.pdf', 2)).toBe('报告(2).pdf');
    expect(dedupeFileName('a.tar.gz', 1)).toBe('a.tar(1).gz');
    expect(dedupeFileName('README', 1)).toBe('README(1)');
    expect(dedupeFileName('.env', 1)).toBe('.env(1)');
    expect(dedupeFileName('带 空格 文件.PDF', 3)).toBe('带 空格 文件(3).PDF');
    expect(() => dedupeFileName('a.pdf', -1)).toThrow(RangeError);
    expect(splitFileName('a.tar.gz')).toEqual({ base: 'a.tar', ext: '.gz' });
    expect(splitFileName('README')).toEqual({ base: 'README', ext: '' });
  });

  it('超长文件名同名重命名保持 ≤255 字符并保留序号与扩展名', () => {
    const longName = `${'张'.repeat(251)}.pdf`;
    expect(Array.from(longName)).toHaveLength(255);
    const renamed = dedupeFileName(longName, 1);
    expect(Array.from(renamed)).toHaveLength(255);
    expect(renamed.endsWith('(1).pdf')).toBe(true);
    expect(renamed.startsWith('张')).toBe(true);
    expect(dedupeFileName('张'.repeat(255), 1)).toHaveLength(255);
    expect(dedupeFileName('张'.repeat(255), 1).endsWith('(1)')).toBe(true);
    // 扩展名本身占满上限时仍保留序号，总长度不超过 255 字符。
    const longExtName = `a.${'b'.repeat(253)}`;
    const renamedLongExt = dedupeFileName(longExtName, 1);
    expect(Array.from(renamedLongExt)).toHaveLength(255);
    expect(renamedLongExt.startsWith('(1).')).toBe(true);
    expect(dedupeFileName('name.txt', 12345678901234).length).toBeLessThanOrEqual(255);
  });

  it('findAvailableFileName 递增查找可用名称', async () => {
    const existing = new Set(['报告.pdf', '报告(1).pdf', '报告(3).pdf']);
    const name = await findAvailableFileName('报告.pdf', (candidate) => existing.has(candidate));
    expect(name).toBe('报告(2).pdf');
    await expect(findAvailableFileName('报告.pdf', () => true, 3)).rejects.toThrow(
      '同名文件数量过多',
    );
  });

  it('LIKE 通配符转义', () => {
    expect(escapeLikePattern('100%完成_a\\b!c')).toBe('100!%完成!_a!\\b!!c');
    expect(escapeLikePattern('普通关键字')).toBe('普通关键字');
  });

  it('分片数与分片大小计算边界', () => {
    const MB = 1024 * 1024;
    expect(calculateTotalChunks(0, 5 * MB)).toBe(0);
    expect(calculateTotalChunks(1, 5 * MB)).toBe(1);
    expect(calculateTotalChunks(5 * MB, 5 * MB)).toBe(1);
    expect(calculateTotalChunks(5 * MB + 1, 5 * MB)).toBe(2);
    expect(calculateTotalChunks(10 * MB, 5 * MB)).toBe(2);
    expect(calculateTotalChunks(10 * 1024 * MB, 5 * MB)).toBe(2048);
    expect(() => calculateTotalChunks(-1, 5 * MB)).toThrow(RangeError);
    expect(() => calculateTotalChunks(10, 0)).toThrow(RangeError);

    expect(getExpectedChunkSize(0, 2, 5 * MB + 1, 5 * MB)).toBe(5 * MB);
    expect(getExpectedChunkSize(1, 2, 5 * MB + 1, 5 * MB)).toBe(1);
    expect(getExpectedChunkSize(0, 2, 10 * MB, 5 * MB)).toBe(5 * MB);
    expect(getExpectedChunkSize(1, 2, 10 * MB, 5 * MB)).toBe(5 * MB);
    expect(getExpectedChunkSize(0, 1, 100, 5 * MB)).toBe(100);
    expect(() => getExpectedChunkSize(0, 0, 0, 5 * MB)).toThrow(RangeError);
    expect(() => getExpectedChunkSize(2, 2, 10 * MB, 5 * MB)).toThrow(RangeError);
  });
});
