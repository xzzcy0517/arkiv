import { onBeforeUnmount, ref } from 'vue';
import { getFileContentUrl, getFileSignedUrl } from '../api/files';
import { ApiError, getErrorMessage, isApiError } from '../api/http';
import type { FileItem } from '../types';
import { isSvgFile } from './file';

/** 服务端拒绝 OSS SVG 直连预览时在 409 details.reason 中返回的标识。 */
export const SVG_PREVIEW_REQUIRES_PROXY_REASON = 'svg_preview_requires_proxy';

type PreviewResourceFile = Pick<
  FileItem,
  'id' | 'storageType' | 'extension' | 'originalName' | 'mimeType'
>;

/**
 * 预览资源是否使用 OSS 签名 URL 直连：
 * 仅 OSS 文件且非 SVG（PDF/栅格图片/视频/音频）使用；本地文件与 OSS SVG 使用 /content。
 */
export function shouldUseSignedPreviewUrl(file: PreviewResourceFile): boolean {
  return file.storageType === 'OSS' && !isSvgFile(file);
}

/** 防御性识别服务端 409 SVG 代理回退信号（兼容服务端策略变化或本地判定遗漏）。 */
export function isSvgProxyConflict(error: unknown): boolean {
  if (!isApiError(error) || error.status !== 409) {
    return false;
  }
  const details = error.details;
  if (typeof details !== 'object' || details === null) {
    return false;
  }
  return (details as { reason?: unknown }).reason === SVG_PREVIEW_REQUIRES_PROXY_REASON;
}

/** 将获取签名地址失败转换为页面可读提示（对象缺失/不可达友好提示）。 */
export function resolvePreviewUrlError(error: unknown): string {
  if (isApiError(error)) {
    if (error.status === 404) {
      if (error.code === 'NOT_FOUND') {
        return '文件不存在或已被删除，无法预览，请下载查看';
      }
      return '文件内容不存在或已失效，无法预览，请下载查看';
    }
    const message = error.message.trim();
    if (message.length > 0) {
      return message;
    }
  }
  return getErrorMessage(error, '获取预览地址失败，请稍后重试');
}

/**
 * 预览资源地址解析：
 * - 本地文件、OSS SVG 直接返回 /content（不请求 signed-url）；
 * - OSS 非 SVG 每次调用都会重新请求 signed-url（重试不复用可能过期的旧地址）；
 * - 若服务端返回 409 svg_preview_requires_proxy，则永久回退到 /content 代理；
 * - 通过请求序号与卸载标记忽略竞态响应及组件卸载后的结果。
 */
export function usePreviewResourceUrl(file: () => PreviewResourceFile) {
  const url = ref('');
  const errorMessage = ref('');
  const usingSignedUrl = ref(false);

  let requestSeq = 0;
  let disposed = false;
  let fallbackToContent = false;
  let currentFileId = '';

  async function resolveUrl(): Promise<string | null> {
    const current = file();
    const contentUrl = getFileContentUrl(current.id);

    if (currentFileId !== current.id) {
      currentFileId = current.id;
      fallbackToContent = false;
    }

    if (!shouldUseSignedPreviewUrl(current) || fallbackToContent) {
      requestSeq += 1;
      errorMessage.value = '';
      usingSignedUrl.value = false;
      url.value = contentUrl;
      return contentUrl;
    }

    const seq = ++requestSeq;
    errorMessage.value = '';
    usingSignedUrl.value = false;
    url.value = '';

    try {
      const result = await getFileSignedUrl(current.id, 'preview');
      if (disposed || seq !== requestSeq) {
        return null;
      }
      if (!result || typeof result.url !== 'string' || result.url.trim().length === 0) {
        throw new ApiError('INVALID_SIGNED_URL', '获取预览地址失败，请稍后重试');
      }
      url.value = result.url;
      usingSignedUrl.value = true;
      return result.url;
    } catch (error) {
      if (disposed || seq !== requestSeq) {
        return null;
      }
      if (isSvgProxyConflict(error)) {
        fallbackToContent = true;
        errorMessage.value = '';
        usingSignedUrl.value = false;
        url.value = contentUrl;
        return contentUrl;
      }
      usingSignedUrl.value = false;
      url.value = '';
      errorMessage.value = resolvePreviewUrlError(error);
      return null;
    }
  }

  onBeforeUnmount(() => {
    disposed = true;
    requestSeq += 1;
  });

  return { url, errorMessage, usingSignedUrl, resolveUrl };
}
