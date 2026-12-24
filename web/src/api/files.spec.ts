import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileItem, FileListResponse } from '../types';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  del: vi.fn(),
}));

vi.mock('./http', () => ({
  get: (...args: unknown[]) => mocks.get(...args),
  del: (...args: unknown[]) => mocks.del(...args),
}));

import { deleteFile, getFile, getFileDownloadUrl, getFileSignedUrl, listFiles } from './files';

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '报告.pdf',
    extension: 'pdf',
    category: 'PDF',
    mimeType: 'application/pdf',
    size: 1024,
    storageType: 'LOCAL',
    uploaderId: '1',
    uploaderUsername: 'admin',
    uploadedAt: '2026-12-14T13:00:00.000Z',
    createdAt: '2026-12-14T13:00:00.000Z',
    ...overrides,
  };
}

describe('文件列表 API', () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.del.mockReset();
  });

  it('无参数时请求 /files 且不携带查询参数', async () => {
    const response: FileListResponse = { items: [], nextCursor: null, hasMore: false };
    mocks.get.mockResolvedValueOnce(response);

    await expect(listFiles()).resolves.toEqual(response);
    expect(mocks.get).toHaveBeenCalledWith('/files', { params: {} });
  });

  it('传递 storageType 与 keyword/category/cursor/pageSize 组合参数', async () => {
    const response: FileListResponse = {
      items: [makeFile({ storageType: 'OSS' })],
      nextCursor: 'cursor-2',
      hasMore: true,
    };
    mocks.get.mockResolvedValueOnce(response);

    await expect(
      listFiles({
        keyword: '  年度报告  ',
        category: 'PDF',
        storageType: 'OSS',
        cursor: 'cursor-1',
        pageSize: 50,
      }),
    ).resolves.toEqual(response);

    expect(mocks.get).toHaveBeenCalledWith('/files', {
      params: {
        keyword: '年度报告',
        category: 'PDF',
        storageType: 'OSS',
        cursor: 'cursor-1',
        pageSize: 50,
      },
    });
  });

  it('按 LOCAL 或 OSS 单独筛选时只传 storageType，忽略空白关键字与未选项', async () => {
    mocks.get.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });

    await listFiles({ keyword: '   ', storageType: 'LOCAL' });
    expect(mocks.get).toHaveBeenLastCalledWith('/files', {
      params: { storageType: 'LOCAL' },
    });

    await listFiles({ storageType: 'OSS' });
    expect(mocks.get).toHaveBeenLastCalledWith('/files', {
      params: { storageType: 'OSS' },
    });
  });

  it('获取预览签名地址默认 purpose=preview，使用编码后的文件 ID 并跳过全局错误 Toast', async () => {
    const response = {
      url: 'https://oss.iwujiang.cc/dev/12/report.pdf?Signature=abc',
      expiresAt: '2026-12-24T10:00:00.000Z',
      storageType: 'OSS',
    } as const;
    mocks.get.mockResolvedValueOnce(response);

    await expect(getFileSignedUrl('a/b')).resolves.toEqual(response);
    expect(mocks.get).toHaveBeenCalledWith('/files/a%2Fb/signed-url', {
      params: { purpose: 'preview' },
      skipErrorToast: true,
    });
  });

  it('获取下载签名地址显式传递 purpose=download', async () => {
    mocks.get.mockResolvedValueOnce({
      url: 'https://oss.iwujiang.cc/dev/12/report.pdf?Signature=def',
      expiresAt: '2026-12-24T10:00:00.000Z',
      storageType: 'OSS',
    });

    await getFileSignedUrl('12', 'download');
    expect(mocks.get).toHaveBeenLastCalledWith('/files/12/signed-url', {
      params: { purpose: 'download' },
      skipErrorToast: true,
    });
  });

  it('下载地址始终为同源受鉴权 /api/files/:id/download 并编码文件 ID', () => {
    expect(getFileDownloadUrl('12')).toBe('/api/files/12/download');
    expect(getFileDownloadUrl('a/b')).toBe('/api/files/a%2Fb/download');
  });

  it('详情请求返回包含 storageType 的文件信息，删除使用编码后的文件 ID', async () => {
    const file = makeFile({ id: 'a/b', storageType: 'OSS' });
    mocks.get.mockResolvedValueOnce(file);
    mocks.del.mockResolvedValueOnce(undefined);

    await expect(getFile('a/b')).resolves.toEqual(file);
    expect(mocks.get).toHaveBeenCalledWith('/files/a%2Fb');

    await deleteFile('a/b');
    expect(mocks.del).toHaveBeenCalledWith('/files/a%2Fb');
  });
});
