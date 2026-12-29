import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OssConfigSnapshot,
  StorageConnectionTestResult,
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

import { useStorageStore } from './storage';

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

const LOCAL_SETTINGS: StorageSettingsResponse = {
  mode: 'LOCAL',
  ready: true,
  oss: {
    complete: true,
    valid: true,
    missingVariables: [],
    issues: [],
    snapshot: SNAPSHOT,
  },
  updatedBy: null,
  updatedAt: null,
};

const OSS_SETTINGS: StorageSettingsResponse = {
  mode: 'OSS',
  ready: true,
  oss: {
    complete: true,
    valid: true,
    missingVariables: [],
    issues: [],
    snapshot: SNAPSHOT,
  },
  updatedBy: { id: '1', username: 'admin', displayName: '超级管理员' },
  updatedAt: '2026-12-24T03:00:00.000Z',
};

const TARGET_LOCAL: StorageTargetResponse = { mode: 'LOCAL' };
const TARGET_OSS: StorageTargetResponse = { mode: 'OSS' };
const TEST_SUCCESS: StorageConnectionTestResult = {
  success: true,
  message: 'OSS 连接测试成功',
};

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

function createApiError(code: string, message: string, status?: number, details?: unknown): Error {
  const error = new Error(message) as Error & {
    code: string;
    status?: number;
    details?: unknown;
  };
  error.name = 'ApiError';
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

function collectObjectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectObjectKeys(item));
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) => [key, ...collectObjectKeys(child)]);
}

describe('存储设置 store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it('loadSettings 成功保存设置并同步当前上传目标，跳过重复 Toast', async () => {
    const pending = deferred<StorageSettingsResponse>();
    mocks.getStorageSettings.mockReturnValueOnce(pending.promise);
    const store = useStorageStore();

    const promise = store.loadSettings();
    expect(store.settingsLoading).toBe(true);

    pending.resolve(LOCAL_SETTINGS);
    await expect(promise).resolves.toEqual(LOCAL_SETTINGS);
    expect(store.settingsLoading).toBe(false);
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(store.targetMode).toBe('LOCAL');
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageSettings).toHaveBeenCalledWith({ skipErrorToast: true });
  });

  it('loadSettings 并发调用共享同一请求', async () => {
    const pending = deferred<StorageSettingsResponse>();
    mocks.getStorageSettings.mockReturnValueOnce(pending.promise);
    const store = useStorageStore();

    const first = store.loadSettings();
    const second = store.loadSettings();
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);

    pending.resolve(OSS_SETTINGS);
    await expect(first).resolves.toEqual(OSS_SETTINGS);
    await expect(second).resolves.toEqual(OSS_SETTINGS);
    expect(store.settings).toEqual(OSS_SETTINGS);
    expect(store.targetMode).toBe('OSS');
  });

  it('loadSettings 失败时保留已有状态并释放加载态，可重试成功', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(LOCAL_SETTINGS);
    const store = useStorageStore();
    await store.loadSettings();

    const error = createApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试');
    mocks.getStorageSettings.mockRejectedValueOnce(error);
    await expect(store.loadSettings()).rejects.toBe(error);
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(store.settingsLoading).toBe(false);

    mocks.getStorageSettings.mockResolvedValueOnce(OSS_SETTINGS);
    await expect(store.loadSettings()).resolves.toEqual(OSS_SETTINGS);
    expect(store.settings).toEqual(OSS_SETTINGS);
    expect(store.targetMode).toBe('OSS');
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(3);
  });

  it('loadSettings 首次失败保持空状态，随后重试成功', async () => {
    const error = createApiError('FORBIDDEN', '没有权限执行此操作', 403);
    mocks.getStorageSettings.mockRejectedValueOnce(error);
    const store = useStorageStore();

    await expect(store.loadSettings()).rejects.toBe(error);
    expect(store.settings).toBeNull();
    expect(store.targetMode).toBeNull();
    expect(store.settingsLoading).toBe(false);

    mocks.getStorageSettings.mockResolvedValueOnce(LOCAL_SETTINGS);
    await store.loadSettings();
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.targetMode).toBe('LOCAL');
  });

  it('loadTarget 首次请求后命中缓存，支持强制刷新与 refreshTarget', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce(TARGET_LOCAL);
    const store = useStorageStore();

    await expect(store.loadTarget()).resolves.toEqual(TARGET_LOCAL);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(store.targetMode).toBe('LOCAL');
    expect(store.targetLoading).toBe(false);

    // 缓存命中：不再请求接口
    await expect(store.loadTarget()).resolves.toEqual(TARGET_LOCAL);
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);

    // force 强制刷新
    mocks.getStorageTarget.mockResolvedValueOnce(TARGET_OSS);
    await expect(store.loadTarget(true)).resolves.toEqual(TARGET_OSS);
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetMode).toBe('OSS');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(2);

    // refreshTarget 等价于强制刷新
    mocks.getStorageTarget.mockResolvedValueOnce(TARGET_LOCAL);
    await expect(store.refreshTarget()).resolves.toEqual(TARGET_LOCAL);
    expect(store.targetMode).toBe('LOCAL');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(3);
    expect(mocks.getStorageTarget).toHaveBeenNthCalledWith(1, { skipErrorToast: true });
    expect(mocks.getStorageTarget).toHaveBeenNthCalledWith(3, { skipErrorToast: true });
  });

  it('loadTarget 并发非强制调用共享同一请求', async () => {
    const pending = deferred<StorageTargetResponse>();
    mocks.getStorageTarget.mockReturnValueOnce(pending.promise);
    const store = useStorageStore();

    const first = store.loadTarget();
    const second = store.loadTarget();
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
    expect(store.targetLoading).toBe(true);

    pending.resolve(TARGET_OSS);
    await expect(first).resolves.toEqual(TARGET_OSS);
    await expect(second).resolves.toEqual(TARGET_OSS);
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetLoading).toBe(false);
  });

  it('loadTarget 失败不写入状态并允许重试，强制刷新失败保留旧目标', async () => {
    const networkError = createApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试');
    mocks.getStorageTarget.mockRejectedValueOnce(networkError);
    const store = useStorageStore();

    await expect(store.loadTarget()).rejects.toBe(networkError);
    expect(store.target).toBeNull();
    expect(store.targetMode).toBeNull();
    expect(store.targetLoading).toBe(false);

    mocks.getStorageTarget.mockResolvedValueOnce(TARGET_LOCAL);
    await store.loadTarget();
    expect(store.targetMode).toBe('LOCAL');

    const serverError = createApiError('HTTP_ERROR', '请求失败（500）', 500);
    mocks.getStorageTarget.mockRejectedValueOnce(serverError);
    await expect(store.loadTarget(true)).rejects.toBe(serverError);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(store.targetMode).toBe('LOCAL');
    expect(store.targetLoading).toBe(false);
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(3);
  });

  it('updateStorageSettings 成功后刷新设置与上传目标，各页面可立即读取新值', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(LOCAL_SETTINGS);
    mocks.getStorageTarget.mockResolvedValueOnce(TARGET_LOCAL);
    const store = useStorageStore();
    await store.loadTarget();
    await store.loadSettings();

    const pending = deferred<StorageSettingsResponse>();
    mocks.updateStorageSettings.mockReturnValueOnce(pending.promise);
    const promise = store.updateStorageSettings('OSS');
    expect(store.settingsSaving).toBe(true);

    pending.resolve(OSS_SETTINGS);
    await expect(promise).resolves.toEqual(OSS_SETTINGS);
    expect(store.settingsSaving).toBe(false);
    expect(store.settings).toEqual(OSS_SETTINGS);
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetMode).toBe('OSS');
    expect(mocks.updateStorageSettings).toHaveBeenCalledWith('OSS', { skipErrorToast: true });
    // 切换响应已包含最新设置，无需额外请求目标接口
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
  });

  it('updateStorageSettings 失败保留原设置与原目标，并可重试成功', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(LOCAL_SETTINGS);
    const store = useStorageStore();
    await store.loadSettings();

    const error = createApiError(
      'STORAGE_NOT_CONFIGURED',
      'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
      503,
      { missingVariables: ['OSS_REGION'] },
    );
    mocks.updateStorageSettings.mockRejectedValueOnce(error);
    await expect(store.updateStorageSettings('OSS')).rejects.toBe(error);
    expect(store.settingsSaving).toBe(false);
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(store.targetMode).toBe('LOCAL');

    mocks.updateStorageSettings.mockResolvedValueOnce(OSS_SETTINGS);
    await expect(store.updateStorageSettings('OSS')).resolves.toEqual(OSS_SETTINGS);
    expect(store.settings).toEqual(OSS_SETTINGS);
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetMode).toBe('OSS');
    expect(mocks.updateStorageSettings).toHaveBeenLastCalledWith('OSS', {
      skipErrorToast: true,
    });
  });

  it('切换成功后忽略更早发出的目标读取响应', async () => {
    const pendingTarget = deferred<StorageTargetResponse>();
    mocks.getStorageTarget.mockReturnValueOnce(pendingTarget.promise);
    mocks.updateStorageSettings.mockResolvedValueOnce(OSS_SETTINGS);
    const store = useStorageStore();

    const targetPromise = store.loadTarget();
    expect(store.targetLoading).toBe(true);

    await store.updateStorageSettings('OSS');
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetMode).toBe('OSS');
    expect(store.targetLoading).toBe(false);

    pendingTarget.resolve(TARGET_LOCAL);
    await expect(targetPromise).resolves.toEqual(TARGET_OSS);
    expect(store.target).toEqual(TARGET_OSS);
    expect(store.targetMode).toBe('OSS');
  });

  it('testStorageConnection 成功/失败均不改变当前设置与上传目标', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(LOCAL_SETTINGS);
    const store = useStorageStore();
    await store.loadSettings();

    const pending = deferred<StorageConnectionTestResult>();
    mocks.testStorageConnection.mockReturnValueOnce(pending.promise);
    const testPromise = store.testStorageConnection();
    expect(store.settingsTesting).toBe(true);
    pending.resolve(TEST_SUCCESS);
    await expect(testPromise).resolves.toEqual(TEST_SUCCESS);
    expect(store.settingsTesting).toBe(false);
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(mocks.testStorageConnection).toHaveBeenCalledWith({ skipErrorToast: true });

    const error = createApiError('OSS_STS_FAILED', '获取 OSS 临时凭证失败，请稍后重试', 502);
    mocks.testStorageConnection.mockRejectedValueOnce(error);
    await expect(store.testStorageConnection()).rejects.toBe(error);
    expect(store.settingsTesting).toBe(false);
    expect(store.settings).toEqual(LOCAL_SETTINGS);
    expect(store.target).toEqual(TARGET_LOCAL);
    expect(store.targetMode).toBe('LOCAL');
  });

  it('reset 清空本地上传目标与设置状态', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(OSS_SETTINGS);
    const store = useStorageStore();
    await store.loadSettings();
    expect(store.settings).toEqual(OSS_SETTINGS);
    expect(store.targetMode).toBe('OSS');

    store.reset();
    expect(store.settings).toBeNull();
    expect(store.target).toBeNull();
    expect(store.targetMode).toBeNull();
    expect(store.settingsLoading).toBe(false);
    expect(store.settingsSaving).toBe(false);
    expect(store.settingsTesting).toBe(false);
    expect(store.targetLoading).toBe(false);
  });

  it('测试夹具不包含密钥字段或密钥值', () => {
    const data = { LOCAL_SETTINGS, OSS_SETTINGS, TARGET_LOCAL, TARGET_OSS, TEST_SUCCESS };
    const serialized = JSON.stringify(data);
    for (const key of collectObjectKeys(data)) {
      expect(['accessKeyId', 'accessKeySecret', 'securityToken', 'signedUrl', 'url']).not.toContain(
        key,
      );
    }
    for (const marker of [
      'store-test-access-key-id-marker',
      'store-test-access-key-secret-marker',
      'store-test-security-token-marker',
    ]) {
      expect(serialized).not.toContain(marker);
    }
  });
});
