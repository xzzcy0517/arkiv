import { getFileDownloadUrl } from '../api/files';

/** 通过同源受鉴权地址触发浏览器下载（附件响应，不经过内存 Blob）。 */
export function downloadFile(fileId: string): void {
  window.location.assign(getFileDownloadUrl(fileId));
}
