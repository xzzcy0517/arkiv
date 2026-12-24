// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, Router } from 'vue-router';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileItem } from '../types';

const mocks = vi.hoisted(() => ({
  getFile: vi.fn(),
  deleteFile: vi.fn(),
  confirmDeleteFile: vi.fn(),
}));

vi.mock('../api/files', () => ({
  getFile: (...args: unknown[]) => mocks.getFile(...args),
  deleteFile: (...args: unknown[]) => mocks.deleteFile(...args),
}));
vi.mock('../utils/confirm', () => ({
  confirmDeleteFile: (...args: unknown[]) => mocks.confirmDeleteFile(...args),
}));
vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn() },
}));

import { ApiError } from '../api/http';
import PreviewView from './PreviewView.vue';
import PdfPreview from '../components/PdfPreview.vue';
import ImagePreview from '../components/ImagePreview.vue';
import MediaPreview from '../components/MediaPreview.vue';
import UnsupportedPreview from '../components/UnsupportedPreview.vue';

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '示例文件.pdf',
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

const buttonStub = {
  name: 'ElButton',
  props: ['loading', 'type', 'link'],
  emits: ['click'],
  template: '<button @click="$emit(\'click\')"><slot /></button>',
};

async function mountPreview(
  path = '/files/12/preview',
  options: { backPath?: string } = {},
): Promise<{ wrapper: ReturnType<typeof shallowMount>; router: Router }> {
  setActivePinia(createPinia());
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/files', name: 'files', component: { template: '<div>files</div>' } },
      {
        path: '/files/:id/preview',
        name: 'file-preview',
        component: PreviewView,
      },
    ],
  });
  if (options.backPath) {
    await router.push(options.backPath);
    window.history.replaceState({ back: options.backPath }, '');
  }
  await router.push(path);
  await router.isReady();
  const wrapper = shallowMount(PreviewView, {
    global: {
      plugins: [router],
      stubs: {
        ElButton: buttonStub,
        ElTag: true,
        ElCard: { template: '<div><slot /></div>' },
        ElResult: {
          props: ['title', 'subTitle'],
          template: '<div class="result">{{ title }} {{ subTitle }}<slot name="extra" /></div>',
        },
        ElSkeleton: true,
        PdfPreview: true,
        ImagePreview: true,
        MediaPreview: true,
        UnsupportedPreview: true,
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
}

describe('预览页面', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.history.replaceState(null, '');
  });

  it('按分类渲染对应预览组件并展示文件信息', async () => {
    mocks.getFile.mockResolvedValue(makeFile());
    const { wrapper } = await mountPreview();
    expect(mocks.getFile).toHaveBeenCalledWith('12');
    expect(wrapper.text()).toContain('示例文件.pdf');
    expect(wrapper.text()).toContain('admin');
    expect(wrapper.find('.preview-storage').text()).toBe('存储位置：本地');
    expect(wrapper.findComponent(PdfPreview).exists()).toBe(true);
  });

  it('OSS 文件在信息区展示存储位置「阿里云 OSS」', async () => {
    mocks.getFile.mockResolvedValue(makeFile({ storageType: 'OSS' }));
    const { wrapper } = await mountPreview();
    expect(wrapper.find('.preview-storage').text()).toBe('存储位置：阿里云 OSS');
    expect(wrapper.text()).toContain('类型：PDF');
  });

  it('返回文件列表时使用历史现场，保留筛选 URL query', async () => {
    const backPath = `/files?keyword=${encodeURIComponent('年度报告')}&category=PDF&storageType=OSS&cursor=cursor-2&cursors=,cursor-2`;
    mocks.getFile.mockResolvedValue(makeFile({ storageType: 'OSS' }));
    const { wrapper, router } = await mountPreview('/files/12/preview', { backPath });

    const backButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('返回文件列表'));
    expect(backButton).toBeDefined();
    await backButton?.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe(backPath);
    expect(router.currentRoute.value.query).toMatchObject({
      keyword: '年度报告',
      category: 'PDF',
      storageType: 'OSS',
      cursor: 'cursor-2',
      cursors: ',cursor-2',
    });
  });

  it.each([
    ['IMAGE', 'a.png', ImagePreview],
    ['VIDEO', 'a.mp4', MediaPreview],
    ['AUDIO', 'a.mp3', MediaPreview],
    ['WORD', 'a.docx', UnsupportedPreview],
    ['OTHER', 'a.zip', UnsupportedPreview],
  ] as const)('分类 %s 使用正确预览组件', async (category, name, component) => {
    mocks.getFile.mockResolvedValue(
      makeFile({ category, originalName: name, extension: name.split('.').pop() ?? '' }),
    );
    const { wrapper } = await mountPreview();
    expect(wrapper.findComponent(component).exists()).toBe(true);
  });

  it('文件不存在时展示 404 提示与返回列表按钮', async () => {
    mocks.getFile.mockRejectedValue(new ApiError('NOT_FOUND', '文件不存在', 404));
    const { wrapper } = await mountPreview();
    expect(wrapper.text()).toContain('无法打开预览');
    expect(wrapper.text()).toContain('文件不存在或已被删除');
  });

  it('删除需要二次确认，确认后调用删除接口', async () => {
    mocks.getFile.mockResolvedValue(makeFile());
    mocks.confirmDeleteFile.mockResolvedValue(true);
    mocks.deleteFile.mockResolvedValue(undefined);
    const { wrapper } = await mountPreview();
    const deleteButton = wrapper.findAll('button').find((button) => button.text() === '删除');
    expect(deleteButton).toBeDefined();
    await deleteButton?.trigger('click');
    await flushPromises();
    expect(mocks.confirmDeleteFile).toHaveBeenCalledWith('示例文件.pdf');
    expect(mocks.deleteFile).toHaveBeenCalledWith('12');
  });

  it('取消删除确认时不调用删除接口', async () => {
    mocks.getFile.mockResolvedValue(makeFile());
    mocks.confirmDeleteFile.mockResolvedValue(false);
    const { wrapper } = await mountPreview();
    const deleteButton = wrapper.findAll('button').find((button) => button.text() === '删除');
    await deleteButton?.trigger('click');
    await flushPromises();
    expect(mocks.deleteFile).not.toHaveBeenCalled();
  });
});
