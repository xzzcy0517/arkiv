// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import ElementPlus from 'element-plus';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import { useStorageStore } from '../stores/storage';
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

import UploadTargetInfo from './UploadTargetInfo.vue';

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

const SUPER_ADMIN: PublicUser = {
  id: '1',
  username: 'admin',
  displayName: '超级管理员',
  role: 'SUPER_ADMIN',
};

const SUB_ADMIN: PublicUser = {
  id: '2',
  username: 'sub',
  displayName: null,
  role: 'SUB_ADMIN',
};

/** 仅用于断言组件绝不渲染这些模拟泄露的敏感字段值。 */
const SECRET_BUCKET = 'arkiv-secret-target-bucket';
const SECRET_ENDPOINT = 'https://oss-cn-secret-target.aliyuncs.com';
const SECRET_ACCESS_KEY_ID = 'LTAI5tTargetAccessKeyIdMarker123';
const SECRET_ACCESS_KEY_SECRET = 'TargetAccessKeySecretMarker456';
const SECRET_SECURITY_TOKEN = 'target-security-token-marker';
const SECRET_ROLE_ARN = 'acs:ram::1234567890123456:role/secret-target-role';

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

/** 模拟服务端异常多返回了配置字段与密钥字段，组件只应按 mode 展示只读目标。 */
function withLeakedFields(mode: 'LOCAL' | 'OSS'): StorageTargetResponse {
  return {
    mode,
    bucket: SECRET_BUCKET,
    endpoint: SECRET_ENDPOINT,
    customDomain: 'https://oss.secret-target.example',
    accessKeyId: SECRET_ACCESS_KEY_ID,
    accessKeySecret: SECRET_ACCESS_KEY_SECRET,
    securityToken: SECRET_SECURITY_TOKEN,
    roleArn: SECRET_ROLE_ARN,
  } as unknown as StorageTargetResponse;
}

function mountInfo(
  pinia = createPinia(),
  user: PublicUser | null = null,
): ReturnType<typeof mount> {
  setActivePinia(pinia);
  if (user) {
    useUserStore(pinia).setUser(user);
  }
  return mount(UploadTargetInfo, {
    global: {
      plugins: [pinia, ElementPlus],
    },
  });
}

function assertNoSecretsRendered(wrapper: ReturnType<typeof mount>): void {
  const html = wrapper.html();
  const text = wrapper.text();
  for (const marker of [
    SECRET_BUCKET,
    SECRET_ENDPOINT,
    SECRET_ACCESS_KEY_ID,
    SECRET_ACCESS_KEY_SECRET,
    SECRET_SECURITY_TOKEN,
    SECRET_ROLE_ARN,
    'LTAI5t',
  ]) {
    expect(html).not.toContain(marker);
    expect(text).not.toContain(marker);
  }
  for (const field of [
    'Bucket',
    'Endpoint',
    'AccessKey',
    'accessKey',
    'SecurityToken',
    'securityToken',
    'Role ARN',
    '自定义访问域名',
  ]) {
    expect(text).not.toContain(field);
  }
}

describe('上传目标只读展示组件', () => {
  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it('读取目标中展示加载占位，LOCAL 渲染「本地磁盘」', async () => {
    const pending = deferred<StorageTargetResponse>();
    mocks.getStorageTarget.mockReturnValueOnce(pending.promise);
    const wrapper = mountInfo();

    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageTarget).toHaveBeenCalledWith({ skipErrorToast: true });
    expect(wrapper.text()).toContain('当前上传目标：');
    expect(wrapper.text()).toContain('加载中');
    expect(wrapper.find('.upload-target-tag').exists()).toBe(false);

    pending.resolve({ mode: 'LOCAL' });
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');
    expect(wrapper.text()).not.toContain('加载中');
    expect(wrapper.text()).not.toContain('阿里云 OSS');
    assertNoSecretsRendered(wrapper);
  });

  it('目标为 OSS 时渲染「阿里云 OSS」', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountInfo();
    await flushPromises();

    expect(wrapper.text()).toContain('当前上传目标：');
    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.text()).not.toContain('本地磁盘');
    assertNoSecretsRendered(wrapper);
  });

  it('已缓存的当前目标直接展示，不重复请求接口', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useStorageStore();
    await store.loadTarget();

    const wrapper = mountInfo(pinia);
    await flushPromises();

    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');
  });

  it('切换存储模式成功后状态自动刷新（本地磁盘 ↔ 阿里云 OSS）', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountInfo();
    await flushPromises();
    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');

    const store = useStorageStore();
    mocks.updateStorageSettings.mockResolvedValueOnce(makeSettings('OSS'));
    await store.updateStorageSettings('OSS');
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.text()).not.toContain('本地磁盘');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);

    mocks.updateStorageSettings.mockResolvedValueOnce(makeSettings('LOCAL'));
    await store.updateStorageSettings('LOCAL');
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');
    expect(wrapper.text()).not.toContain('阿里云 OSS');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
  });

  it('目标获取失败展示兜底提示且可重试，不阻断页面其他操作', async () => {
    const error = new ApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试');
    mocks.getStorageTarget.mockRejectedValueOnce(error);
    const wrapper = mountInfo();
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').exists()).toBe(false);
    const fallback = wrapper.find('.upload-target-fallback');
    expect(fallback.exists()).toBe(true);
    expect(fallback.text()).toBe('获取失败（不影响上传）');
    expect(fallback.attributes('title')).toContain('不影响上传');
    expect(wrapper.text()).not.toContain('本地磁盘');
    expect(wrapper.text()).not.toContain('阿里云 OSS');
    expect(wrapper.find('.upload-target-retry').exists()).toBe(true);
    expect(wrapper.find('.upload-target-retry').text()).toBe('重试');

    const retryPending = deferred<StorageTargetResponse>();
    mocks.getStorageTarget.mockReturnValueOnce(retryPending.promise);
    await wrapper.find('.upload-target-retry').trigger('click');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain('加载中');

    retryPending.resolve({ mode: 'OSS' });
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.find('.upload-target-fallback').exists()).toBe(false);
    expect(mocks.getStorageTarget).toHaveBeenNthCalledWith(2, { skipErrorToast: true });
  });

  it('目标获取失败后若切换存储模式成功，展示自动恢复为新目标', async () => {
    mocks.getStorageTarget.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '网络异常'));
    const wrapper = mountInfo();
    await flushPromises();
    expect(wrapper.find('.upload-target-fallback').exists()).toBe(true);

    const store = useStorageStore();
    mocks.updateStorageSettings.mockResolvedValueOnce(makeSettings('OSS'));
    await store.updateStorageSettings('OSS');
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.find('.upload-target-fallback').exists()).toBe(false);
  });

  it.each([
    ['SUB_ADMIN', SUB_ADMIN],
    ['SUPER_ADMIN', SUPER_ADMIN],
  ] as const)('%s 只读可见当前目标，不出现修改/切换入口', async (_role, user) => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountInfo(createPinia(), user);
    await flushPromises();

    expect(wrapper.text()).toContain('当前上传目标：');
    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.findAll('button')).toHaveLength(0);
    expect(wrapper.find('a').exists()).toBe(false);
    expect(wrapper.find('input').exists()).toBe(false);
    for (const action of ['修改', '切换', '保存', '系统设置', '存储设置']) {
      expect(wrapper.text()).not.toContain(action);
    }
    expect(wrapper.html()).not.toContain('/settings');
  });

  it('子管理员在获取失败兜底态也仅显示重试，不出现修改/切换按钮', async () => {
    mocks.getStorageTarget.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '网络异常'));
    const wrapper = mountInfo(createPinia(), SUB_ADMIN);
    await flushPromises();

    expect(wrapper.text()).toContain('获取失败（不影响上传）');
    const buttons = wrapper.findAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.text()).toBe('重试');
    for (const action of ['修改', '切换', '保存', '系统设置', '存储设置']) {
      expect(wrapper.text()).not.toContain(action);
    }
  });

  it('仅展示模式文案，不渲染任何 OSS 配置细节或密钥字段', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce(withLeakedFields('OSS'));
    const wrapper = mountInfo();
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    assertNoSecretsRendered(wrapper);
    expect(wrapper.text().replace(/\s+/g, ' ').trim()).toBe('当前上传目标：阿里云 OSS');
  });

  it('读取失败时标题兜底文案不泄露底层敏感信息', async () => {
    const error = new ApiError(
      'NETWORK_ERROR',
      `请求失败：${SECRET_ACCESS_KEY_ID}/${SECRET_ACCESS_KEY_SECRET}`,
    );
    mocks.getStorageTarget.mockRejectedValueOnce(error);
    const wrapper = mountInfo();
    await flushPromises();

    expect(wrapper.find('.upload-target-fallback').exists()).toBe(true);
    assertNoSecretsRendered(wrapper);
  });
});
