import { ElMessage } from 'element-plus';
import { getFileDownloadUrl } from '../api/files';
import { notifyUnauthorized } from '../api/http';

const NETWORK_ERROR_MESSAGE = '网络异常，请检查网络连接后重试';
const DEFAULT_ERROR_MESSAGE = '下载失败，请稍后重试';

function errorMessageForStatus(status: number, serverMessage: string | null): string {
  if (serverMessage) {
    return serverMessage;
  }
  if (status === 401) {
    return '登录已过期，请重新登录后重试';
  }
  if (status === 403) {
    return '没有权限下载该文件';
  }
  if (status === 404) {
    return '文件不存在或已被删除';
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return '文件暂时无法下载，请稍后重试';
  }
  return DEFAULT_ERROR_MESSAGE;
}

/**
 * HEAD 响应通常不带响应体（Express 对 HEAD 自动省略 body），
 * 因此优先尝试解析统一错误体，失败时由状态码兜底中文文案。
 */
async function readServerMessage(response: Response): Promise<string | null> {
  if (typeof response.json !== 'function') {
    return null;
  }
  try {
    const data: unknown = await response.json();
    if (typeof data === 'object' && data !== null) {
      const message = (data as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim().length > 0) {
        return message.trim();
      }
    }
  } catch {
    // 空响应体/非 JSON 响应：使用状态码兜底文案
  }
  return null;
}

function showDownloadError(message: string): void {
  ElMessage({ type: 'error', message, grouping: true });
}

/**
 * 下载预检：使用同源 HEAD 请求验证登录态、文件存在性与 OSS 签名结果。
 * - 本地文件返回 200（仅响应头，不传输文件体）；
 * - OSS 文件返回 302 到签名地址，redirect: 'manual' 下浏览器返回 opaqueredirect，
 *   不会跟随跳转到 OSS，也不会读取文件体；
 * - 401/404/5xx 等错误可直接读取状态并留在当前页面提示。
 */
async function preflightDownload(url: string): Promise<Response | null> {
  try {
    return await fetch(url, {
      method: 'HEAD',
      credentials: 'include',
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    return null;
  }
}

function isPreflightSuccess(response: Response): boolean {
  return (
    response.type === 'opaqueredirect' ||
    response.status === 0 ||
    response.ok ||
    (response.status >= 300 && response.status < 400)
  );
}

function triggerDownload(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.style.display = 'none';
  anchor.setAttribute('aria-hidden', 'true');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * 通过同源受鉴权地址触发浏览器下载（附件响应，不经过内存 Blob / axios）：
 * 1. 先 HEAD 预检登录态、文件存在与 OSS 签名可用性，失败时留在当前页面并提示；
 * 2. 预检通过后通过下载链接导航到 `/api/files/:id/download`，由浏览器直接保存
 *    Content-Disposition 指定的原始文件名（本地流式或 OSS 302 到签名 URL）；
 * 3. 每次点击都会重新请求 `/download`，不复用签名地址；签名过期后再次点击即可获取新地址。
 *
 * 限制说明：OSS 302 后浏览器直接访问生效签名域名（CDN 或未配置时的 OSS 自定义域名），若对象在 OSS 侧缺失或签名被拒，
 * 跨域导航错误无法被脚本捕获；预检已覆盖登录失效、数据库 404 与服务端签名失败（OSS_STS/SIGN 错误），
 * 浏览器 Range/续传与对象侧错误提示留待阶段 9 真实 OSS 联调确认。
 */
export async function downloadFile(fileId: string): Promise<void> {
  const url = getFileDownloadUrl(fileId);
  const preflight = await preflightDownload(url);
  if (!preflight) {
    showDownloadError(NETWORK_ERROR_MESSAGE);
    return;
  }
  if (isPreflightSuccess(preflight)) {
    triggerDownload(url);
    return;
  }
  const serverMessage = await readServerMessage(preflight);
  showDownloadError(errorMessageForStatus(preflight.status, serverMessage));
  if (preflight.status === 401) {
    notifyUnauthorized();
  }
}
