// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

import MediaPreview from './MediaPreview.vue';

enableAutoUnmount(afterEach);

beforeAll(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});

const ElButton = {
  name: 'ElButton',
  props: ['disabled', 'type', 'size', 'link'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
};

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '示例视频.mp4',
    extension: 'mp4',
    category: 'VIDEO',
    mimeType: 'video/mp4',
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

const SIGNED_URL_V1 = 'https://oss.iwujiang.cc/dev/12/video.mp4?Signature=v1';
const SIGNED_URL_V2 = 'https://oss.iwujiang.cc/dev/12/video.mp4?Signature=v2';

function mountMedia(file: FileItem) {
  return mount(MediaPreview, {
    props: { file },
    global: { stubs: { ElButton } },
  });
}

function findButton(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((button) => button.text() === text);
}

describe('音视频预览', () => {
  beforeEach(() => {
    mocks.getFileSignedUrl.mockReset();
    mocks.downloadFile.mockReset();
    vi.clearAllMocks();
  });

  it('本地视频直接使用 /content，不请求签名地址', async () => {
    const wrapper = mountMedia(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();

    expect(mocks.getFileSignedUrl).not.toHaveBeenCalled();
    const video = wrapper.find('video');
    expect(video.exists()).toBe(true);
    expect(video.attributes('src')).toBe('/api/files/12/content');
  });

  it('OSS 视频通过 signed-url 获取地址作为播放源', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const wrapper = mountMedia(makeFile());
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledWith('12', 'preview');
    const video = wrapper.find('video');
    expect(video.exists()).toBe(true);
    expect(video.attributes('src')).toBe(SIGNED_URL_V1);
    expect(wrapper.text()).not.toContain(SIGNED_URL_V1);
  });

  it('OSS 音频通过 signed-url 获取地址作为播放源', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const wrapper = mountMedia(
      makeFile({
        originalName: '示例音频.mp3',
        extension: 'mp3',
        category: 'AUDIO',
        mimeType: 'audio/mpeg',
      }),
    );
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledWith('12', 'preview');
    const audio = wrapper.find('audio');
    expect(audio.exists()).toBe(true);
    expect(audio.attributes('src')).toBe(SIGNED_URL_V1);
  });

  it('媒体加载完成后隐藏加载提示', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const wrapper = mountMedia(makeFile());
    await flushPromises();
    expect(wrapper.text()).toContain('正在加载媒体信息...');

    await wrapper.find('video').trigger('loadedmetadata');
    expect(wrapper.text()).not.toContain('正在加载媒体信息...');
  });

  it('签名地址获取失败时展示友好提示，重试重新获取签名地址', async () => {
    mocks.getFileSignedUrl
      .mockRejectedValueOnce(
        new ApiError('OSS_UPLOAD_FAILED', '访问 OSS 服务失败，请稍后重试', 502),
      )
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const wrapper = mountMedia(makeFile());
    await flushPromises();

    expect(wrapper.text()).toContain('访问 OSS 服务失败，请稍后重试');
    expect(wrapper.find('video').exists()).toBe(false);
    expect(findButton(wrapper, '下载源文件')).toBeDefined();

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.getFileSignedUrl).toHaveBeenLastCalledWith('12', 'preview');
    expect(wrapper.find('video').attributes('src')).toBe(SIGNED_URL_V2);
  });

  it('OSS 媒体播放失败展示兜底提示，重试时重新请求签名地址并重新挂载媒体', async () => {
    mocks.getFileSignedUrl
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1))
      .mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V2));
    const wrapper = mountMedia(makeFile());
    await flushPromises();

    await wrapper.find('video').trigger('error');
    expect(wrapper.text()).toContain('媒体加载失败');
    expect(wrapper.text()).toContain('无法预览，请下载查看');
    expect(wrapper.find('video').exists()).toBe(false);

    const retryButton = findButton(wrapper, '重试');
    expect(retryButton).toBeDefined();
    await retryButton?.trigger('click');
    await flushPromises();

    expect(mocks.getFileSignedUrl).toHaveBeenCalledTimes(2);
    const video = wrapper.find('video');
    expect(video.exists()).toBe(true);
    expect(video.attributes('src')).toBe(SIGNED_URL_V2);
  });

  it('本地媒体失败保持原兜底提示且不显示重试按钮', async () => {
    const wrapper = mountMedia(makeFile({ storageType: 'LOCAL' }));
    await flushPromises();

    await wrapper.find('video').trigger('error');
    expect(wrapper.text()).toContain('当前格式无法在线预览，请下载查看');
    expect(findButton(wrapper, '重试')).toBeUndefined();
    expect(findButton(wrapper, '下载源文件')).toBeDefined();
  });

  it('离开预览时暂停并释放媒体资源', async () => {
    mocks.getFileSignedUrl.mockResolvedValueOnce(makeSignedUrl(SIGNED_URL_V1));
    const wrapper = mountMedia(makeFile());
    await flushPromises();
    const video = wrapper.find('video').element;

    wrapper.unmount();

    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(video.hasAttribute('src')).toBe(false);
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
  });
});
