// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import ElementPlus from 'element-plus';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import { useStorageStore } from '../stores/storage';
import { useUploadStore } from '../stores/upload';
import { useUserStore } from '../stores/user';
import type {
  OssConfigSnapshot,
  PublicUser,
  StorageSettingsResponse,
  StorageTargetResponse,
} from '../types';

const mocks = vi.hoisted(() => ({
  getStorageSettings: vi.fn(),
  updateStorageSettings: vi.fn(),
  testStorageConnection: vi.fn(),
  getStorageTarget: vi.fn(),
}));

vi.mock('../api/storage', () => ({
  getStorageSettings: (...args: unknown[]) => mocks.getStorageSettings(...args),
  updateStorageSettings: (...args: unknown[]) => mocks.updateStorageSettings(...args),
  testStorageConnection: (...args: unknown[]) => mocks.testStorageConnection(...args),
  getStorageTarget: (...args: unknown[]) => mocks.getStorageTarget(...args),
}));

import UploadDropZone from './UploadDropZone.vue';

const SNAPSHOT: OssConfigSnapshot = {
  region: 'oss-cn-shenzhen',
  bucket: 'arkiv-test-bucket',
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
  useInternalEndpoint: false,
  internalEndpointConfigured: true,
  customDomain: 'https://oss.iwujiang.cc',
  cdnDomain: null,
  signedUrlDomain: 'https://oss.iwujiang.cc',
  uploadPrefix: 'dev/',
  accessKeyConfigured: true,
  roleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
  roleArnConfigured: true,
};

function makeSettings(mode: 'LOCAL' | 'OSS'): StorageSettingsResponse {
  return {
    mode,
    ready: true,
    oss: {
      complete: true,
      valid: true,
      missingVariables: [],
      issues: [],
      snapshot: { ...SNAPSHOT },
    },
    updatedBy: null,
    updatedAt: null,
  };
}

const SUB_ADMIN: PublicUser = {
  id: '2',
  username: 'sub',
  displayName: null,
  role: 'SUB_ADMIN',
};

const SECRET_MARKERS = [
  'LTAI5tDropZoneAccessKeyIdMarker',
  'DropZoneAccessKeySecretMarker',
  'dropzone-security-token-marker',
  'arkiv-secret-dropzone-bucket',
  'https://oss-cn-secret-dropzone.aliyuncs.com',
];

function leakedTarget(mode: 'LOCAL' | 'OSS'): StorageTargetResponse {
  return {
    mode,
    bucket: SECRET_MARKERS[3],
    endpoint: SECRET_MARKERS[4],
    accessKeyId: SECRET_MARKERS[0],
    accessKeySecret: SECRET_MARKERS[1],
    securityToken: SECRET_MARKERS[2],
  } as unknown as StorageTargetResponse;
}

function mountDropZone(
  pinia = createPinia(),
  user: PublicUser | null = null,
): ReturnType<typeof mount> {
  setActivePinia(pinia);
  if (user) {
    useUserStore(pinia).setUser(user);
  }
  return mount(UploadDropZone, {
    global: {
      plugins: [pinia, ElementPlus],
    },
  });
}

function assertNoSecretRendered(wrapper: ReturnType<typeof mount>): void {
  const html = wrapper.html();
  const text = wrapper.text();
  for (const marker of SECRET_MARKERS) {
    expect(html).not.toContain(marker);
    expect(text).not.toContain(marker);
  }
}

describe('上传区域当前目标展示', () => {
  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it.each([
    ['LOCAL', '本地磁盘'],
    ['OSS', '阿里云 OSS'],
  ] as const)('目标为 %s 时上传区域展示「%s」', async (mode, label) => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode });
    const wrapper = mountDropZone();
    await flushPromises();

    const uploadArea = wrapper.find('.upload-area');
    expect(uploadArea.exists()).toBe(true);
    expect(uploadArea.find('.upload-drop-zone').exists()).toBe(true);
    expect(uploadArea.find('.upload-area-target').exists()).toBe(true);
    expect(wrapper.find('.upload-area-target').text()).toContain('当前上传目标：');
    expect(wrapper.find('.upload-target-tag').text()).toBe(label);
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
    assertNoSecretRendered(wrapper);
  });

  it('切换存储模式成功后，上传区域目标展示自动刷新', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountDropZone();
    await flushPromises();
    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');

    const store = useStorageStore();
    mocks.updateStorageSettings.mockResolvedValueOnce(makeSettings('OSS'));
    await store.updateStorageSettings('OSS');
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.text()).not.toContain('本地磁盘');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
  });

  it('目标获取失败展示兜底提示，不阻断文件选择上传，且重试不误触发文件选择', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const uploadStore = useUploadStore();
    const addFilesSpy = vi
      .spyOn(uploadStore, 'addFiles')
      .mockReturnValue({ addedIds: ['task-1'], rejected: [] });

    mocks.getStorageTarget.mockRejectedValueOnce(
      new ApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试'),
    );
    const wrapper = mountDropZone(pinia);
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').exists()).toBe(false);
    expect(wrapper.find('.upload-target-fallback').text()).toBe('获取失败（不影响上传）');
    expect(wrapper.find('.upload-drop-zone').exists()).toBe(true);

    const fileInput = wrapper.find('input[type="file"]');
    const pickerSpy = vi.spyOn(fileInput.element as HTMLInputElement, 'click');
    const file = new File(['hello'], 'demo.txt', { type: 'text/plain' });
    Object.defineProperty(fileInput.element, 'files', {
      value: [file],
      configurable: true,
    });
    await fileInput.trigger('change');

    expect(addFilesSpy).toHaveBeenCalledTimes(1);
    expect(addFilesSpy).toHaveBeenCalledWith([file]);
    expect(wrapper.find('.upload-drop-zone').exists()).toBe(true);

    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    await wrapper.find('.upload-target-retry').trigger('click');
    await flushPromises();

    expect(pickerSpy).not.toHaveBeenCalled();
    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.find('.upload-target-fallback').exists()).toBe(false);
  });

  it('子管理员可只读看到当前目标，上传区域不出现修改/切换入口', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountDropZone(createPinia(), SUB_ADMIN);
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.findAll('button')).toHaveLength(0);
    expect(wrapper.find('a').exists()).toBe(false);
    for (const action of ['修改', '切换', '保存', '系统设置', '存储设置']) {
      expect(wrapper.text()).not.toContain(action);
    }
    expect(wrapper.html()).not.toContain('/settings');
  });

  it('接口异常多返回敏感字段时，上传区域不渲染任何配置细节或密钥', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce(leakedTarget('OSS'));
    const wrapper = mountDropZone();
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    assertNoSecretRendered(wrapper);
    for (const field of ['Bucket', 'Endpoint', 'AccessKey', 'SecurityToken', 'Role ARN']) {
      expect(wrapper.text()).not.toContain(field);
    }
  });
});
