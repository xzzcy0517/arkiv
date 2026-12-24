import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/http';
import type { FileItem } from '../types';
import {
  SVG_PREVIEW_REQUIRES_PROXY_REASON,
  isSvgProxyConflict,
  resolvePreviewUrlError,
  shouldUseSignedPreviewUrl,
} from './preview-resource';

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '报告.pdf',
    extension: 'pdf',
    category: 'PDF',
    mimeType: 'application/pdf',
    size: 1024,
    storageType: 'OSS',
    uploaderId: '1',
    uploaderUsername: 'admin',
    uploadedAt: '2026-12-24T09:00:00.000Z',
    createdAt: '2026-12-24T09:00:00.000Z',
    ...overrides,
  };
}

describe('预览资源地址策略', () => {
  it('OSS 非 SVG 使用签名 URL，本地与 OSS SVG 使用 /content', () => {
    expect(shouldUseSignedPreviewUrl(makeFile())).toBe(true);
    expect(
      shouldUseSignedPreviewUrl(
        makeFile({
          extension: 'jpg',
          originalName: 'a.jpg',
          category: 'IMAGE',
          mimeType: 'image/jpeg',
        }),
      ),
    ).toBe(true);
    expect(
      shouldUseSignedPreviewUrl(
        makeFile({
          extension: 'mp4',
          originalName: 'a.mp4',
          category: 'VIDEO',
          mimeType: 'video/mp4',
        }),
      ),
    ).toBe(true);
    expect(shouldUseSignedPreviewUrl(makeFile({ storageType: 'LOCAL' }))).toBe(false);
    expect(
      shouldUseSignedPreviewUrl(
        makeFile({
          extension: 'svg',
          originalName: '图标.svg',
          category: 'IMAGE',
          mimeType: 'image/svg+xml',
        }),
      ),
    ).toBe(false);
    expect(
      shouldUseSignedPreviewUrl(
        makeFile({
          extension: 'xml',
          originalName: 'vector.xml',
          category: 'IMAGE',
          mimeType: 'IMAGE/SVG+XML; charset=utf-8',
        }),
      ),
    ).toBe(false);
  });

  it('仅识别 409 + svg_preview_requires_proxy 代理冲突', () => {
    const conflict = new ApiError('CONFLICT', 'SVG 需代理', 409, {
      reason: SVG_PREVIEW_REQUIRES_PROXY_REASON,
      field: 'purpose',
    });
    expect(isSvgProxyConflict(conflict)).toBe(true);
    expect(isSvgProxyConflict(new ApiError('CONFLICT', '其他冲突', 409, { reason: 'other' }))).toBe(
      false,
    );
    expect(isSvgProxyConflict(new ApiError('NOT_FOUND', '文件不存在', 404))).toBe(false);
    expect(isSvgProxyConflict(new Error('network'))).toBe(false);
    expect(isSvgProxyConflict(null)).toBe(false);
  });

  it('将签名地址接口错误转换为友好提示', () => {
    expect(resolvePreviewUrlError(new ApiError('NOT_FOUND', '文件不存在', 404))).toBe(
      '文件不存在或已被删除，无法预览，请下载查看',
    );
    expect(
      resolvePreviewUrlError(new ApiError('OSS_OBJECT_NOT_FOUND', '文件内容不存在或已失效', 404)),
    ).toBe('文件内容不存在或已失效，无法预览，请下载查看');
    expect(
      resolvePreviewUrlError(
        new ApiError('OSS_SIGN_FAILED', '生成 OSS 文件访问地址失败，请稍后重试', 500),
      ),
    ).toBe('生成 OSS 文件访问地址失败，请稍后重试');
    expect(resolvePreviewUrlError(new ApiError('NETWORK_ERROR', '网络异常', undefined))).toBe(
      '网络异常',
    );
    expect(resolvePreviewUrlError(new Error(''))).toBe('获取预览地址失败，请稍后重试');
  });
});
