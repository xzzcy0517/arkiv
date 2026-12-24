// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileItem } from '../types';

const mocks = vi.hoisted(() => ({
  downloadFile: vi.fn(),
}));

vi.mock('../utils/download', () => ({
  downloadFile: (...args: unknown[]) => mocks.downloadFile(...args),
}));

import UnsupportedPreview from './UnsupportedPreview.vue';

enableAutoUnmount(afterEach);

const ElButton = {
  name: 'ElButton',
  props: ['disabled', 'type', 'size', 'link'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
};

function makeFile(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: '12',
    originalName: '项目方案.docx',
    extension: 'docx',
    category: 'WORD',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    size: 2 * 1024 * 1024,
    storageType: 'OSS',
    uploaderId: '1',
    uploaderUsername: 'admin',
    uploadedAt: '2026-12-24T09:00:00.000Z',
    createdAt: '2026-12-24T09:00:00.000Z',
    ...overrides,
  };
}

describe('不支持在线预览类型信息卡', () => {
  beforeEach(() => {
    mocks.downloadFile.mockReset();
  });

  it('Office/压缩包等类型展示信息卡与下载入口', async () => {
    const wrapper = mount(UnsupportedPreview, {
      props: { file: makeFile() },
      global: { stubs: { ElButton } },
    });

    expect(wrapper.text()).toContain('项目方案.docx');
    expect(wrapper.text()).toContain('Word · 2 MB');
    expect(wrapper.text()).toContain('该文件类型暂不支持在线预览');

    const downloadButton = wrapper.find('button');
    expect(downloadButton.text()).toBe('下载源文件');
    await downloadButton.trigger('click');
    expect(mocks.downloadFile).toHaveBeenCalledWith('12');
  });

  it('压缩包类型展示「其他」信息卡', () => {
    const wrapper = mount(UnsupportedPreview, {
      props: {
        file: makeFile({ originalName: '资料.zip', extension: 'zip', category: 'OTHER' }),
      },
      global: { stubs: { ElButton } },
    });
    expect(wrapper.text()).toContain('资料.zip');
    expect(wrapper.text()).toContain('其他');
    expect(wrapper.text()).toContain('下载源文件');
  });
});
