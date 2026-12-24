import { FileCategory } from '@prisma/client';
import { extractExtension } from './file-utils';

/** 文件内联预览（本地流式与 OSS SVG 代理）统一使用的 CSP 响应头。 */
export const FILE_CONTENT_SECURITY_POLICY =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'";

/** 可内联预览的文件分类（与 /content 内联规则一致；SVG 虽属 IMAGE 但需走服务端代理）。 */
export const INLINE_PREVIEW_CATEGORIES: ReadonlySet<FileCategory> = new Set<FileCategory>([
  FileCategory.PDF,
  FileCategory.IMAGE,
  FileCategory.VIDEO,
  FileCategory.AUDIO,
]);

export interface PreviewPolicyFile {
  originalName?: unknown;
  extension?: unknown;
  mimeType?: unknown;
}

/** 文件分类是否允许通过 /content 或 OSS 签名 URL 内联预览。 */
export function isInlinePreviewCategory(category: FileCategory): boolean {
  return INLINE_PREVIEW_CATEGORIES.has(category);
}

function normalizeExtension(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^\.+/, '').toLowerCase();
}

/** 规范化 MIME 为小写 essence（去除参数与空白）。 */
export function normalizeMimeType(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const [essence] = raw.split(';', 1);
  return (essence ?? '').trim().toLowerCase();
}

/**
 * 是否为 SVG 主动内容（需由服务端代理返回并附加 CSP sandbox，禁止直连内联）。
 * 识别规则：记录扩展名或原始文件名扩展名为 svg（不区分大小写），或 MIME essence 为 image/svg+xml；
 * 现有 mime-types 映射会把 svgz 也映射为 image/svg+xml，因此同样会被识别。
 */
export function isSvgFile(file: PreviewPolicyFile): boolean {
  if (normalizeExtension(file.extension) === 'svg') return true;
  const originalName = typeof file.originalName === 'string' ? file.originalName : '';
  if (extractExtension(originalName) === 'svg') return true;
  return normalizeMimeType(file.mimeType) === 'image/svg+xml';
}

/** 预览是否必须走服务端 /content 代理而不得签发 OSS 直连预览 URL。 */
export function requiresServerProxyPreview(file: PreviewPolicyFile): boolean {
  return isSvgFile(file);
}
