// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import type { FileItem } from '../types';

const mocks = vi.hoisted(() => ({
  getFileSignedUrl: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../api/files', () => ({
  getFileContentUrl: (id: string) => `/api/files/${encodeURIComponent(id)}/content`,
  getFileSignedUrl: (...args: unknown[]) => mocks.getFileSignedUrl(...args),
}));
vi.mock('../utils/download', () => ({
  downloadFile: (...args: unknown[]) => mocks.downloadFile(...args),
}));

import ImagePreview from './ImagePreview.vue';

enableAutoUnmount(afterEach);

const ElButton = {
  name: 'ElButton',
  props: ['disabled', 'type', 'size', 'link'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
};

const stubs = {
  ElButton,
  ElButtonGroup: { template: '<div><slot /></div>' },
};

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '示例图片.png',
    extension: 'png',
    category: 'IMAGE',
    mimeType: 'image/png',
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

const SIGNED_URL_V1 = 'https://oss.iwujiang.cc/dev/12/image.png?Signature=v1';
const SIGNED_URL_V2 = 'https://oss.iwujiang.cc/dev/12/image.png?Signature=v2';

function mountImage(file: FileItem) {
  return mount(ImagePreview, {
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

describe('图片预览', () => {
  beforeEach(() => {
    mocks.getFileSignedUrl.mockReset();
    mocks.downloadFile.mockReset();
  });

  it('本地图片直接使用 /content，不请求签名地址', async () => {
    const wrapper = mountImage(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();

    expect(mocks.getFileSignedUrl).not.toHaveBeenCalled();
    const image = wrapper.find('img');
    expect(image.exists()).toBe(true);
    expect(image.attributes('src')).toBe('/api/files/12/content');
  });

  it('OSS 栅格图片通过 signed-url?purpose=preview 获取地址并作为图片资源', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const wrapper = mountImage(makeFile());
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledWith('12', 'preview');
    const image = wrapper.find('img');
    expect(image.exists()).toBe(true);
    expect(image.attributes('src')).toBe(SIGNED_URL_V1);
    expect(wrapper.text()).not.toContain(SIGNED_URL_V1);
  });

  it('OSS SVG 使用 /content 服务端代理，不请求签名地址', async () => {
    const wrapper = mountImage(
      makeFile({
        originalName: '图标.svg',
        extension: 'svg',
        mimeType: 'image/svg+xml',
      }),
    );
    await flushPromises();

    expect(mocks.getFileSignedUrl).not.toHaveBeenCalled();
    const image = wrapper.find('img');
    expect(image.exists()).toBe(true);
    expect(image.attributes('src')).toBe('/api/files/12/content');
  });

  it('服务端返回 409 svg_preview_requires_proxy 时回退 /content 代理', async () => {
    mocks.getFileSignedUrl.mockRejectedValueOnce(
      new ApiError('CONFLICT', 'SVG 文件不支持直连预览', 409, {
        reason: 'svg_preview_requires_proxy',
      }),
    );
    const wrapper = mountImage(makeFile());
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(1);
    expect(wrapper.find('img').attributes('src')).toBe('/api/files/12/content');
    expect(wrapper.text()).not.toContain('图片加载失败');
  });

  it('签名地址获取失败时展示友好提示，支持重试重新获取与下载', async () => {
    mocks.getFileSignedUrl
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', '文件不存在', 404))
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const wrapper = mountImage(makeFile());
    await flushPromises();

    expect(wrapper.text()).toContain('文件不存在或已被删除，无法预览，请下载查看');
    expect(wrapper.find('img').exists()).toBe(false);

    const downloadButton = findButton(wrapper, '下载源文件');
    expect(downloadButton).toBeDefined();
    await downloadButton?.trigger('click');
    expect(mocks.downloadFile).toHaveBeenCalledWith('12');

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.getFileSignedUrl).toHaveBeenLastCalledWith('12', 'preview');
    expect(wrapper.find('img').attributes('src')).toBe(SIGNED_URL_V2);
  });

  it('OSS 图片加载失败展示兜底提示，重试时重新请求签名地址', async () => {
    mocks.getFileSignedUrl
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1))
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const wrapper = mountImage(makeFile());
    await flushPromises();

    await wrapper.find('img').trigger('error');
    expect(wrapper.text()).toContain('无法预览，请下载查看');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(findButton(wrapper, '下载源文件')).toBeDefined();

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    const image = wrapper.find('img');
    expect(image.exists()).toBe(true);
    expect(image.attributes('src')).toBe(SIGNED_URL_V2);
    expect(wrapper.text()).not.toContain('无法预览，请下载查看');
  });

  it('本地图片加载失败保持原兜底提示且不显示重试按钮', async () => {
    const wrapper = mountImage(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();

    await wrapper.find('img').trigger('error');
    expect(wrapper.text()).toContain('图片加载失败，无法预览，请下载查看');
    expect(findButton(wrapper, '重试')).toBeUndefined();
    expect(findButton(wrapper, '下载源文件')).toBeDefined();
  });

  it('文件切换时忽略旧签名地址响应，只应用最新文件地址', async () => {
    let resolveFirst!: (value: ReturnType<typeof makeSignedUrl>) => void;
    const firstPromise = new Promise<ReturnType<typeof makeSignedUrl>>((resolve) => {
      resolveFirst = resolve;
    });
    mocks.getFileSignedUrl
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));

    const wrapper = mountImage(makeFile({ id: '12' }));
    await flushPromises();
    expect(mocks.getFileSignedUrl).toHaveBeenCalledWith('12', 'preview');

    await wrapper.setProps({ file: makeFile({ id: '13' }) });
    await flushPromises();
    expect(mocks.getFileSignedUrl).toHaveBeenLastCalledWith('13', 'preview');
    expect(wrapper.find('img').attributes('src')).toBe(SIGNED_URL_V2);

    resolveFirst(makeSignedUrl('https://oss.iwujiang.cc/dev/12/image.png?Signature=stale'));
    await flushPromises();
    expect(wrapper.find('img').attributes('src')).toBe(SIGNED_URL_V2);
  });
});
