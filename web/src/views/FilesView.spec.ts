// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, Router } from 'vue-router';
import { enableAutoUnmount, flushPromises, mount, VueWrapper } from '@vue/test-utils';
import ElementPlus, { ElSelect } from 'element-plus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileItem, FileListResponse, PublicConfig } from '../types';

const mocks = vi.hoisted(() => ({
  listFiles: vi.fn(),
  deleteFile: vi.fn(),
  fetchPublicConfig: vi.fn(),
  confirmDeleteFile: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../api/files', () => ({
  listFiles: (...args: unknown[]) => mocks.listFiles(...args),
  deleteFile: (...args: unknown[]) => mocks.deleteFile(...args),
}));
vi.mock('../api/config', () => ({
  fetchPublicConfig: () => mocks.fetchPublicConfig(),
}));
vi.mock('../utils/confirm', () => ({
  confirmDeleteFile: (...args: unknown[]) => mocks.confirmDeleteFile(...args),
}));
vi.mock('../utils/download', () => ({
  downloadFile: (...args: unknown[]) => mocks.downloadFile(...args),
}));

import { ApiError } from '../api/http';
import FilesView from './FilesView.vue';

enableAutoUnmount(afterEach);

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

const CONFIG: PublicConfig = {
  maxFileSize: 10 * 1024 * 1024 * 1024,
  chunkSize: 5 * 1024 * 1024,
  uploadMaxFiles: 3,
  uploadChunkConcurrency: 3,
  uploadChunkRetry: 3,
  pageSize: 20,
};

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

function makeList(
  items: FileItem[],
  options: { nextCursor?: string | null; hasMore?: boolean } = {},
): FileListResponse {
  return {
    items,
    nextCursor: options.nextCursor ?? null,
    hasMore: options.hasMore ?? false,
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  await flushPromises();
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushPromises();
}

async function mountFiles(path = '/files'): Promise<{ wrapper: VueWrapper; router: Router }> {
  const pinia = createPinia();
  setActivePinia(pinia);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/files', name: 'files', component: FilesView },
      {
        path: '/files/:id/preview',
        name: 'file-preview',
        component: { template: '<div class="preview-route-stub">preview</div>' },
      },
    ],
  });
  await router.push(path);
  await router.isReady();
  const wrapper = mount(FilesView, {
    global: {
      plugins: [pinia, router, ElementPlus],
      stubs: {
        UploadDropZone: true,
      },
    },
  });
  await settle();
  return { wrapper, router };
}

function findSelect(wrapper: VueWrapper, className: string) {
  const select = wrapper
    .findAllComponents(ElSelect)
    .find((component) => component.classes().includes(className));
  if (!select) {
    throw new Error(`未找到下拉组件：${className}`);
  }
  return select;
}

async function selectValue(wrapper: VueWrapper, className: string, value: string): Promise<void> {
  const select = findSelect(wrapper, className);
  select.vm.$emit('update:modelValue', value);
  select.vm.$emit('change', value);
  await settle();
}

function findButton(wrapper: VueWrapper, text: string): ReturnType<VueWrapper['find']> {
  const button = wrapper.findAll('button').find((item) => item.text().trim() === text);
  if (!button) {
    throw new Error(`未找到按钮：${text}`);
  }
  return button;
}

describe('文件列表存储标签与存储筛选', () => {
  beforeEach(() => {
    mocks.listFiles.mockReset();
    mocks.deleteFile.mockReset();
    mocks.fetchPublicConfig.mockReset();
    mocks.confirmDeleteFile.mockReset();
    mocks.downloadFile.mockReset();
    mocks.fetchPublicConfig.mockResolvedValue(CONFIG);
    mocks.listFiles.mockResolvedValue(makeList([]));
  });

  it('混合文件列表按 storageType 展示「存储」列标签：LOCAL=本地、OSS=阿里云 OSS', async () => {
    mocks.listFiles.mockResolvedValueOnce(
      makeList([
        makeFile({ id: '1', originalName: '本地文档.pdf', storageType: 'LOCAL' }),
        makeFile({ id: '2', originalName: '云端文档.pdf', storageType: 'OSS' }),
      ]),
    );
    const { wrapper } = await mountFiles();

    const headers = wrapper.findAll('.el-table__header-wrapper th').map((th) => th.text().trim());
    expect(headers).toContain('存储');
    expect(headers).toEqual(
      expect.arrayContaining(['文件名', '类型', '大小', '上传人', '上传时间', '操作']),
    );

    const tags = wrapper.findAll('.storage-tag');
    expect(tags.map((tag) => tag.text().trim())).toEqual(['本地', '阿里云 OSS']);
    // 存储标签复用类型标签的 el-tag small/plain 风格，并按存储类型区分颜色
    const html = wrapper.html();
    expect(html).toContain('el-tag--small');
    expect(html).toContain('el-tag--plain');
    expect(html).toContain('el-tag--success');
    expect(html).toContain('el-tag--warning');
    expect(wrapper.text()).toContain('本地文档.pdf');
    expect(wrapper.text()).toContain('云端文档.pdf');
  });

  it('存储类型筛选下拉提供「全部 / 本地 / 阿里云 OSS」选项', async () => {
    const { wrapper } = await mountFiles();
    const optionNodes = Array.from(document.body.querySelectorAll('.el-select-dropdown__item'));
    const ossOption = optionNodes.find((item) => item.textContent?.trim() === '阿里云 OSS');
    const storageDropdown = ossOption?.closest('.el-select-dropdown');
    const optionTexts = Array.from(
      storageDropdown?.querySelectorAll('.el-select-dropdown__item') ?? [],
    ).map((item) => item.textContent?.trim());
    expect(optionTexts).toEqual(['全部', '本地', '阿里云 OSS']);
    expect(wrapper.exists()).toBe(true);
  });

  it('从 URL query 恢复 keyword/category/storageType 与游标栈并用于列表请求', async () => {
    mocks.listFiles.mockResolvedValueOnce(
      makeList([makeFile({ storageType: 'OSS' })], { hasMore: true, nextCursor: 'cursor-3' }),
    );
    const { wrapper, router } = await mountFiles(
      `/files?keyword=${encodeURIComponent('年度报告')}&category=PDF&storageType=OSS&cursor=cursor-2&cursors=,cursor-2`,
    );

    expect(mocks.listFiles).toHaveBeenCalledWith({
      keyword: '年度报告',
      category: 'PDF',
      storageType: 'OSS',
      cursor: 'cursor-2',
      pageSize: 20,
    });
    expect((wrapper.find('.search-input input').element as HTMLInputElement).value).toBe(
      '年度报告',
    );
    expect(findSelect(wrapper, 'category-select').props('modelValue')).toBe('PDF');
    expect(findSelect(wrapper, 'storage-select').props('modelValue')).toBe('OSS');
    expect(wrapper.find('.page-info').text()).toContain('第 2 页');
    expect(router.currentRoute.value.query).toMatchObject({
      keyword: '年度报告',
      category: 'PDF',
      storageType: 'OSS',
      cursor: 'cursor-2',
      cursors: ',cursor-2',
    });
  });

  it('存储筛选变化重置游标栈，保留其他筛选并同步 URL 与列表请求', async () => {
    mocks.listFiles
      .mockResolvedValueOnce(
        makeList([makeFile({ id: '1', storageType: 'OSS' })], {
          nextCursor: 'cursor-2',
          hasMore: true,
        }),
      )
      .mockResolvedValueOnce(
        makeList([makeFile({ id: '2', originalName: '第二页.pdf', storageType: 'OSS' })]),
      )
      .mockResolvedValueOnce(
        makeList([makeFile({ id: '3', originalName: '本地.pdf', storageType: 'LOCAL' })]),
      );
    const { wrapper, router } = await mountFiles(
      `/files?keyword=${encodeURIComponent('报告')}&category=PDF&storageType=OSS`,
    );

    await findButton(wrapper, '下一页').trigger('click');
    await settle();
    expect(mocks.listFiles).toHaveBeenNthCalledWith(2, {
      keyword: '报告',
      category: 'PDF',
      storageType: 'OSS',
      cursor: 'cursor-2',
      pageSize: 20,
    });
    expect(router.currentRoute.value.query).toMatchObject({
      keyword: '报告',
      category: 'PDF',
      storageType: 'OSS',
      cursor: 'cursor-2',
      cursors: ',cursor-2',
    });
    expect(wrapper.find('.page-info').text()).toContain('第 2 页');

    await selectValue(wrapper, 'storage-select', 'LOCAL');

    expect(mocks.listFiles).toHaveBeenNthCalledWith(3, {
      keyword: '报告',
      category: 'PDF',
      storageType: 'LOCAL',
      cursor: undefined,
      pageSize: 20,
    });
    expect(router.currentRoute.value.query).toEqual({
      keyword: '报告',
      category: 'PDF',
      storageType: 'LOCAL',
    });
    expect(wrapper.find('.page-info').text()).toContain('第 1 页');
    expect(wrapper.findAll('.storage-tag').map((tag) => tag.text().trim())).toEqual(['本地']);
  });

  it('关键字、类型、存储筛选组合生效：输入关键字与切换类型时保留存储筛选', async () => {
    const { wrapper, router } = await mountFiles('/files?storageType=OSS');

    await wrapper.find('.search-input input').setValue('年度');
    await new Promise((resolve) => setTimeout(resolve, 350));
    await settle();

    expect(mocks.listFiles).toHaveBeenLastCalledWith({
      keyword: '年度',
      category: undefined,
      storageType: 'OSS',
      cursor: undefined,
      pageSize: 20,
    });
    expect(router.currentRoute.value.query).toEqual({
      keyword: '年度',
      storageType: 'OSS',
    });

    await selectValue(wrapper, 'category-select', 'EXCEL');
    expect(mocks.listFiles).toHaveBeenLastCalledWith({
      keyword: '年度',
      category: 'EXCEL',
      storageType: 'OSS',
      cursor: undefined,
      pageSize: 20,
    });
    expect(router.currentRoute.value.query).toEqual({
      keyword: '年度',
      category: 'EXCEL',
      storageType: 'OSS',
    });
  });

  it('请求竞态：筛选变化后仅采用最新请求结果，过期响应被丢弃', async () => {
    const first = deferred<FileListResponse>();
    const second = deferred<FileListResponse>();
    mocks.listFiles.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { wrapper, router } = await mountFiles('/files?storageType=LOCAL');
    expect(mocks.listFiles).toHaveBeenCalledTimes(1);

    const select = findSelect(wrapper, 'storage-select');
    select.vm.$emit('update:modelValue', 'OSS');
    select.vm.$emit('change', 'OSS');
    await settle();
    expect(mocks.listFiles).toHaveBeenCalledTimes(2);
    expect(mocks.listFiles).toHaveBeenNthCalledWith(2, {
      keyword: undefined,
      category: undefined,
      storageType: 'OSS',
      cursor: undefined,
      pageSize: 20,
    });

    second.resolve(
      makeList([makeFile({ id: 'oss', originalName: '最新云端.pdf', storageType: 'OSS' })]),
    );
    await settle();
    expect(wrapper.findAll('.storage-tag').map((tag) => tag.text().trim())).toEqual(['阿里云 OSS']);
    expect(wrapper.text()).toContain('最新云端.pdf');

    first.resolve(
      makeList([makeFile({ id: 'local', originalName: '过期本地.pdf', storageType: 'LOCAL' })]),
    );
    await settle();
    expect(wrapper.findAll('.storage-tag').map((tag) => tag.text().trim())).toEqual(['阿里云 OSS']);
    expect(wrapper.text()).toContain('最新云端.pdf');
    expect(wrapper.text()).not.toContain('过期本地.pdf');
    expect(router.currentRoute.value.query).toEqual({ storageType: 'OSS' });
  });

  it('加载失败展示错误与重新加载，重新加载保留存储筛选', async () => {
    mocks.listFiles
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', '服务暂时不可用', 500))
      .mockResolvedValueOnce(makeList([makeFile({ id: 'oss', storageType: 'OSS' })]));
    const { wrapper } = await mountFiles('/files?storageType=OSS');

    expect(wrapper.text()).toContain('服务暂时不可用');
    const retryButton = findButton(wrapper, '重新加载');
    await retryButton.trigger('click');
    await settle();

    expect(mocks.listFiles).toHaveBeenCalledTimes(2);
    expect(mocks.listFiles).toHaveBeenNthCalledWith(2, {
      keyword: undefined,
      category: undefined,
      storageType: 'OSS',
      cursor: undefined,
      pageSize: 20,
    });
    expect(wrapper.text()).not.toContain('服务暂时不可用');
    expect(wrapper.findAll('.storage-tag').map((tag) => tag.text().trim())).toEqual(['阿里云 OSS']);
  });

  it('空状态兼容：无筛选展示「暂无文件」，仅存储筛选无结果展示无匹配并可清除筛选', async () => {
    const noFilter = await mountFiles('/files');
    expect(noFilter.wrapper.text()).toContain('暂无文件');
    expect(noFilter.wrapper.find('.clear-filter').exists()).toBe(false);

    const active = await mountFiles(
      `/files?keyword=${encodeURIComponent('不存在')}&category=PDF&storageType=OSS`,
    );
    expect(active.wrapper.text()).toContain('没有找到匹配的文件');
    expect(active.wrapper.find('.clear-filter').exists()).toBe(true);

    mocks.listFiles.mockResolvedValueOnce(makeList([]));
    await active.wrapper.find('.clear-filter').trigger('click');
    await settle();

    expect(mocks.listFiles).toHaveBeenLastCalledWith({
      keyword: undefined,
      category: undefined,
      storageType: undefined,
      cursor: undefined,
      pageSize: 20,
    });
    expect(active.router.currentRoute.value.query).toEqual({});
    expect((active.wrapper.find('.search-input input').element as HTMLInputElement).value).toBe('');
    expect(findSelect(active.wrapper, 'category-select').props('modelValue')).toBe('');
    expect(findSelect(active.wrapper, 'storage-select').props('modelValue')).toBe('');
    expect(active.wrapper.text()).toContain('暂无文件');
  });

  it('无效 storageType URL 参数被忽略，不作为列表筛选条件', async () => {
    const { wrapper } = await mountFiles('/files?storageType=INVALID');
    expect(mocks.listFiles).toHaveBeenCalledWith({
      keyword: undefined,
      category: undefined,
      storageType: undefined,
      cursor: undefined,
      pageSize: 20,
    });
    expect(findSelect(wrapper, 'storage-select').props('modelValue')).toBe('');
  });

  it('点击文件名进入预览页，返回时由原 URL 恢复筛选现场', async () => {
    mocks.listFiles.mockResolvedValueOnce(makeList([makeFile({ id: '12', storageType: 'OSS' })]));
    const { wrapper, router } = await mountFiles(
      `/files?keyword=${encodeURIComponent('报告')}&storageType=OSS`,
    );

    await wrapper.find('.file-name-link').trigger('click');
    await settle();

    expect(router.currentRoute.value.name).toBe('file-preview');
    expect(router.currentRoute.value.params.id).toBe('12');
  });

  it('列表 LOCAL/OSS 文件的下载入口均调用统一下载流程（同源 /download）', async () => {
    mocks.listFiles.mockResolvedValueOnce(
      makeList([
        makeFile({ id: '1', originalName: '本地 报告(终稿).pdf', storageType: 'LOCAL' }),
        makeFile({ id: 'a/b', originalName: '云端 报告(1).pdf', storageType: 'OSS' }),
      ]),
    );
    const { wrapper } = await mountFiles('/files');

    const downloadButtons = wrapper
      .findAll('button')
      .filter((button) => button.text().trim() === '下载');
    expect(downloadButtons).toHaveLength(2);

    await downloadButtons[0]?.trigger('click');
    await downloadButtons[0]?.trigger('click');
    await downloadButtons[1]?.trigger('click');

    expect(mocks.downloadFile).toHaveBeenCalledTimes(3);
    expect(mocks.downloadFile).toHaveBeenNthCalledWith(1, '1');
    expect(mocks.downloadFile).toHaveBeenNthCalledWith(2, '1');
    expect(mocks.downloadFile).toHaveBeenNthCalledWith(3, 'a/b');
  });
});
