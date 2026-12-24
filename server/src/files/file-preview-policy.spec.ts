import { FileCategory } from '@prisma/client';
import {
  isInlinePreviewCategory,
  isSvgFile,
  normalizeMimeType,
  requiresServerProxyPreview,
} from './file-preview-policy';

describe('文件预览策略工具', () => {
  it('可内联预览分类与 /content 既有规则一致：仅 PDF/图片/视频/音频', () => {
    for (const category of [
      FileCategory.PDF,
      FileCategory.IMAGE,
      FileCategory.VIDEO,
      FileCategory.AUDIO,
    ]) {
      expect(isInlinePreviewCategory(category)).toBe(true);
    }
    for (const category of [
      FileCategory.WORD,
      FileCategory.EXCEL,
      FileCategory.PPT,
      FileCategory.OTHER,
    ]) {
      expect(isInlinePreviewCategory(category)).toBe(false);
    }
  });

  it('识别 SVG：扩展名（不区分大小写/前导点/空白）、原始文件名与 MIME（大小写/参数）', () => {
    expect(isSvgFile({ extension: 'svg' })).toBe(true);
    expect(isSvgFile({ extension: 'SVG' })).toBe(true);
    expect(isSvgFile({ extension: ' .SvG ' })).toBe(true);
    expect(isSvgFile({ extension: 'png', originalName: '图标.SVG' })).toBe(true);
    expect(isSvgFile({ extension: '', originalName: '带点.图标.svg' })).toBe(true);
    expect(isSvgFile({ extension: null, mimeType: 'image/svg+xml' })).toBe(true);
    expect(isSvgFile({ mimeType: 'IMAGE/SVG+XML; charset=utf-8' })).toBe(true);
    expect(isSvgFile({ mimeType: '  image/svg+xml ;charset=UTF-8 ' })).toBe(true);
    // 现有 mime-types 映射会把 svgz 映射为 image/svg+xml，正常上传记录据此识别。
    expect(
      isSvgFile({ extension: 'svgz', originalName: '压缩.svgz', mimeType: 'image/svg+xml' }),
    ).toBe(true);
  });

  it('非 SVG 文件不误判为需代理预览', () => {
    const nonSvgFiles = [
      { extension: 'pdf', originalName: '报告.pdf', mimeType: 'application/pdf' },
      { extension: 'png', originalName: '图片.PNG', mimeType: 'image/png' },
      { extension: 'jpg', originalName: '照片.jpg', mimeType: 'image/jpeg' },
      { extension: 'mp4', originalName: '视频.mp4', mimeType: 'video/mp4' },
      { extension: 'svgz', originalName: '无 MIME.svgz', mimeType: 'application/octet-stream' },
      { extension: 'html', originalName: '页面.html', mimeType: 'text/html' },
      { extension: 'docx', originalName: '文档.docx', mimeType: 'application/octet-stream' },
      { extension: '', originalName: 'README', mimeType: null },
      { extension: null, originalName: null, mimeType: undefined },
      { extension: 'xml', originalName: 'x.xml', mimeType: 'application/xml; charset=utf-8' },
    ];
    for (const file of nonSvgFiles) {
      expect(isSvgFile(file)).toBe(false);
      expect(requiresServerProxyPreview(file)).toBe(false);
    }
  });

  it('SVG 预览必须走服务端代理；normalizeMimeType 仅保留小写 essence', () => {
    expect(requiresServerProxyPreview({ extension: 'svg' })).toBe(true);
    expect(requiresServerProxyPreview({ extension: 'png', mimeType: 'image/svg+xml' })).toBe(true);
    expect(normalizeMimeType('Image/SVG+XML; charset=utf-8')).toBe('image/svg+xml');
    expect(normalizeMimeType('application/pdf')).toBe('application/pdf');
    expect(normalizeMimeType('')).toBe('');
    expect(normalizeMimeType(null)).toBe('');
    expect(normalizeMimeType(123)).toBe('');
  });
});
