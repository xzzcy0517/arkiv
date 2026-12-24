// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import type { FileItem } from '../types';

const mocks = vi.hoisted(() => ({
  getFileSignedUrl: vi.fn(),
  getDocument: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../api/files', () => ({
  getFileContentUrl: (id: string) => `/api/files/${encodeURIComponent(id)}/content`,
  getFileSignedUrl: (...args: unknown[]) => mocks.getFileSignedUrl(...args),
}));
vi.mock('../utils/download', () => ({
  downloadFile: (...args: unknown[]) => mocks.downloadFile(...args),
}));
vi.mock('pdfjs-dist', () => {
  class PasswordException extends Error {
    constructor() {
      super('password required');
      this.name = 'PasswordException';
    }
  }
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    getDocument: (...args: unknown[]) => mocks.getDocument(...args),
    PasswordException,
  };
});

import PdfPreview from './PdfPreview.vue';

enableAutoUnmount(afterEach);

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({}) as CanvasRenderingContext2D,
  );
});

const ElButton = {
  name: 'ElButton',
  props: ['disabled', 'type', 'size', 'link'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
};

const stubs = {
  ElButton,
  ElButtonGroup: { template: '<div><slot /></div>' },
  ElProgress: {
    props: ['percentage', 'indeterminate', 'strokeWidth'],
    template: '<div class="progress-stub" />',
  },
  ElInputNumber: true,
};

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '示例文件.pdf',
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

function makeSignedUrl(url: string) {
  return {
    url,
    expiresAt: '2026-12-24T10:00:00.000Z',
    storageType: 'OSS' as const,
  };
}

const SIGNED_URL_V1 = 'https://oss.iwujiang.cc/dev/12/report.pdf?Signature=v1';
const SIGNED_URL_V2 = 'https://oss.iwujiang.cc/dev/12/report.pdf?Signature=v2';

interface FakePdfTaskOptions {
  numPages?: number;
  rejectWith?: unknown;
}

function makePdfTask(options: FakePdfTaskOptions = {}) {
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale,
    })),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
  };
  const doc = {
    numPages: options.numPages ?? 2,
    getPage: vi.fn().mockResolvedValue(page),
  };
  const destroy = vi.fn().mockResolvedValue(undefined);
  const task = {
    promise:
      options.rejectWith !== undefined ? Promise.reject(options.rejectWith) : Promise.resolve(doc),
    destroy,
    onProgress: undefined as undefined | ((params: { loaded: number; total: number }) => void),
  };
  return { task, doc, page, destroy };
}

function mountPdf(file: FileItem) {
  return mount(PdfPreview, {
    props: { file },
    global: {
      stubs,
      directives: { loading: () => undefined },
    },
  });
}

function findButton(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((button) => button.text() === text);
}

describe('PDF 预览', () => {
  beforeEach(() => {
    mocks.getFileSignedUrl.mockReset();
    mocks.getDocument.mockReset();
    mocks.downloadFile.mockReset();
  });

  it('OSS PDF 通过 signed-url?purpose=preview 获取地址并跨域直连（不携带 Cookie）', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const { task } = makePdfTask();
    mocks.getDocument.mockReturnValueOnce(task);
    const wrapper = mountPdf(makeFile());
    await flushPromises();
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledWith('12', 'preview');
    expect(mocks.getDocument).toHaveBeenCalledWith({
      url: SIGNED_URL_V1,
      withCredentials: false,
    });
    expect(wrapper.text()).toContain('2 页');
  });

  it('本地 PDF 继续使用 /content 并携带同源 Cookie，不请求签名地址', async () => {
    const { task } = makePdfTask();
    mocks.getDocument.mockReturnValueOnce(task);
    const wrapper = mountPdf(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();
    await flushPromises();

    expect(mocks.getFileSignedUrl).not.toHaveBeenCalled();
    expect(mocks.getDocument).toHaveBeenCalledWith({
      url: '/api/files/12/content',
      withCredentials: true,
    });
    expect(wrapper.text()).toContain('2 页');
  });

  it('签名地址获取失败时展示友好提示，重试重新获取签名地址后加载', async () => {
    mocks.getFileSignedUrl
      .mockRejectedValueOnce(
        new ApiError('OSS_SIGN_FAILED', '生成 OSS 文件访问地址失败，请稍后重试', 500),
      )
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const { task } = makePdfTask();
    mocks.getDocument.mockReturnValueOnce(task);
    const wrapper = mountPdf(makeFile());
    await flushPromises();

    expect(wrapper.text()).toContain('生成 OSS 文件访问地址失败，请稍后重试');
    expect(mocks.getDocument).not.toHaveBeenCalled();

    const downloadButton = findButton(wrapper, '下载源文件');
    await downloadButton?.trigger('click');
    expect(mocks.downloadFile).toHaveBeenCalledWith('12');

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.getDocument).toHaveBeenCalledWith({
      url: SIGNED_URL_V2,
      withCredentials: false,
    });
  });

  it('OSS PDF 解析失败沿用兜底文案，重试时重新请求签名地址并销毁旧加载任务', async () => {
    mocks.getFileSignedUrl
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1))
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const failedTask = makePdfTask({ rejectWith: new Error('Invalid PDF') });
    const okTask = makePdfTask();
    mocks.getDocument.mockReturnValueOnce(failedTask.task).mockReturnValueOnce(okTask.task);
    const wrapper = mountPdf(makeFile());
    await flushPromises();
    await flushPromises();

    expect(wrapper.text()).toContain('无法预览，请下载查看');
    expect(failedTask.destroy).toHaveBeenCalled();
    expect(findButton(wrapper, '下载源文件')).toBeDefined();

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.getDocument).toHaveBeenLastCalledWith({
      url: SIGNED_URL_V2,
      withCredentials: false,
    });
    expect(wrapper.text()).toContain('2 页');
  });

  it('本地 PDF 解析失败保持原兜底提示且不显示重试按钮', async () => {
    const failedTask = makePdfTask({ rejectWith: new Error('Invalid PDF') });
    mocks.getDocument.mockReturnValueOnce(failedTask.task);
    const wrapper = mountPdf(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();
    await flushPromises();

    expect(wrapper.text()).toContain('PDF 文件损坏或无法解析，无法预览，请下载查看。');
    expect(findButton(wrapper, '重试')).toBeUndefined();
    expect(findButton(wrapper, '下载源文件')).toBeDefined();
    expect(mocks.getFileSignedUrl).not.toHaveBeenCalled();
  });

  it('服务端返回 409 svg_preview_requires_proxy 时回退 /content 代理并保留 Cookie', async () => {
    mocks.getFileSignedUrl.mockRejectedValueOnce(
      new ApiError('CONFLICT', 'SVG 文件不支持直连预览', 409, {
        reason: 'svg_preview_requires_proxy',
      }),
    );
    const { task } = makePdfTask();
    mocks.getDocument.mockReturnValueOnce(task);
    const wrapper = mountPdf(makeFile());
    await flushPromises();
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(1);
    expect(mocks.getDocument).toHaveBeenCalledWith({
      url: '/api/files/12/content',
      withCredentials: true,
    });
    expect(wrapper.text()).not.toContain('无法预览');
  });

  it('加密 PDF 保持原有提示文案', async () => {
    const passwordError = new Error('password required');
    passwordError.name = 'PasswordException';
    const failedTask = makePdfTask({ rejectWith: passwordError });
    mocks.getDocument.mockReturnValueOnce(failedTask.task);
    const wrapper = mountPdf(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();
    await flushPromises();

    expect(wrapper.text()).toContain('该 PDF 文件已加密，无法在线预览，请下载查看。');
  });

  it('组件卸载后忽略仍在途的签名地址结果，不再加载 PDF', async () => {
    let resolveSigned!: (value: ReturnType<typeof makeSignedUrl>) => void;
    const pendingSigned = new Promise<ReturnType<typeof makeSignedUrl>>((resolve) => {
      resolveSigned = resolve;
    });
    mocks.getFileSignedUrl.mockReturnValueOnce(pendingSigned);
    const wrapper = mountPdf(makeFile());
    await flushPromises();

    wrapper.unmount();
    resolveSigned(makeSignedUrl(SIGNED_URL_V1));
    await flushPromises();

    expect(mocks.getDocument).not.toHaveBeenCalled();
  });

  it('离开预览时销毁 pdf.js 加载任务', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const pendingDoc = new Promise<never>(() => undefined);
    const destroy = vi.fn().mockResolvedValue(undefined);
    mocks.getDocument.mockReturnValueOnce({
      promise: pendingDoc,
      destroy,
      onProgress: undefined,
    });
    const wrapper = mountPdf(makeFile());
    await flushPromises();
    expect(mocks.getDocument).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    expect(destroy).toHaveBeenCalled();
  });
});
