// @vitest-environment jsdom
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OssConfigIssue,
  OssConfigSnapshot,
  OssConfigStatus,
  OssRequiredVariable,
  StorageConfigStatus,
  StorageConnectionTestFailureDetails,
  StorageConnectionTestResult,
  StorageSettingUpdater,
  StorageSettingsResponse,
  StorageTargetResponse,
} from '../types';

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
}));

vi.mock('element-plus', () => ({
  ElMessage: (options: unknown) => mocks.message(options),
}));

import {
  getStorageSettings,
  getStorageTarget,
  testStorageConnection,
  updateStorageSettings,
} from './storage';
import { ApiError, http } from './http';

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

const SETTINGS_LOCAL: StorageSettingsResponse = {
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

const SETTINGS_OSS: StorageSettingsResponse = {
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

const MISSING_VARIABLES: OssRequiredVariable[] = [
  'OSS_REGION',
  'OSS_ACCESS_KEY_ID',
  'OSS_ACCESS_KEY_SECRET',
];
const CONFIG_ISSUES: OssConfigIssue[] = [
  { variable: 'OSS_BUCKET', rule: '必须为合法的 Bucket 名称' },
];
const FAILURE_DETAILS: StorageConnectionTestFailureDetails = {
  missingVariables: MISSING_VARIABLES,
  issues: CONFIG_ISSUES,
};
const TEST_SUCCESS: StorageConnectionTestResult = {
  success: true,
  message: 'OSS 连接测试成功',
};
const TARGET_OSS: StorageTargetResponse = { mode: 'OSS' };

const SECRET_MARKERS = [
  'LTAI5tStorageApiTestAccessKeyIdMarker',
  'storage-api-test-access-key-secret-marker',
  'storage-api-test-security-token-marker',
  'storage-api-test-signed-url-signature-marker',
];

const FORBIDDEN_SECRET_KEYS = [
  'accessKeyId',
  'accessKeySecret',
  'secret',
  'secretKey',
  'securityToken',
  'sessionToken',
  'token',
  'signature',
  'signedUrl',
  'authorization',
  'url',
] as const;

type ForbiddenSecretKey =
  | 'accessKeyId'
  | 'accessKeySecret'
  | 'secret'
  | 'secretKey'
  | 'securityToken'
  | 'sessionToken'
  | 'token'
  | 'signature'
  | 'signedUrl'
  | 'authorization'
  | 'url';

type AssertNoForbiddenKeys<T> = Extract<keyof T, ForbiddenSecretKey> extends never ? true : never;

function collectObjectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectObjectKeys(item));
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) => [key, ...collectObjectKeys(child)]);
}

interface CapturedRequest {
  method: string;
  url: string;
  data: unknown;
  skipErrorToast?: boolean;
}

let requests: CapturedRequest[] = [];

function parseRequestData(data: unknown): unknown {
  if (typeof data !== 'string' || data.length === 0) {
    return data;
  }
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

function mockResponse(status: number, data: unknown): void {
  http.defaults.adapter = (config) => {
    const normalized = config as InternalAxiosRequestConfig;
    requests.push({
      method: (normalized.method ?? '').toLowerCase(),
      url: normalized.url ?? '',
      data: parseRequestData(normalized.data),
      skipErrorToast: (normalized as { skipErrorToast?: boolean }).skipErrorToast,
    });
    const response: AxiosResponse = {
      data,
      status,
      statusText: status >= 400 ? 'ERROR' : 'OK',
      headers: {},
      config: normalized,
    };
    if (status >= 400) {
      return Promise.reject(
        new AxiosError('Request failed', 'ERR_BAD_REQUEST', normalized, null, response),
      );
    }
    return Promise.resolve(response);
  };
}

function mockNetworkError(): void {
  http.defaults.adapter = (config) => {
    const normalized = config as InternalAxiosRequestConfig;
    requests.push({
      method: (normalized.method ?? '').toLowerCase(),
      url: normalized.url ?? '',
      data: parseRequestData(normalized.data),
      skipErrorToast: (normalized as { skipErrorToast?: boolean }).skipErrorToast,
    });
    return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', normalized));
  };
}

describe('存储设置 API 客户端', () => {
  const originalAdapter = http.defaults.adapter;

  beforeEach(() => {
    mocks.message.mockReset();
    requests = [];
  });

  afterEach(() => {
    http.defaults.adapter = originalAdapter;
  });

  it('getStorageSettings 请求 GET /settings/storage 并解析设置响应', async () => {
    mockResponse(200, SETTINGS_LOCAL);

    await expect(getStorageSettings()).resolves.toEqual(SETTINGS_LOCAL);
    expect(requests).toEqual([
      {
        method: 'get',
        url: '/settings/storage',
        data: undefined,
        skipErrorToast: undefined,
      },
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('updateStorageSettings 以 PUT 提交 mode 并解析切换后的最新设置', async () => {
    mockResponse(200, SETTINGS_OSS);

    await expect(updateStorageSettings('OSS', { skipErrorToast: true })).resolves.toEqual(
      SETTINGS_OSS,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'put',
      url: '/settings/storage',
      data: { mode: 'OSS' },
      skipErrorToast: true,
    });
    // 请求体仅包含 mode，不携带任何密钥字段
    expect(Object.keys(requests[0]?.data as Record<string, unknown>)).toEqual(['mode']);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('testStorageConnection 请求 POST /settings/storage/test 并解析成功结果', async () => {
    mockResponse(200, TEST_SUCCESS);

    await expect(testStorageConnection()).resolves.toEqual(TEST_SUCCESS);
    expect(requests).toEqual([
      {
        method: 'post',
        url: '/settings/storage/test',
        data: undefined,
        skipErrorToast: undefined,
      },
    ]);
  });

  it('getStorageTarget 请求 GET /storage/target 并解析当前模式', async () => {
    mockResponse(200, TARGET_OSS);

    await expect(getStorageTarget()).resolves.toEqual(TARGET_OSS);
    expect(requests).toEqual([
      {
        method: 'get',
        url: '/storage/target',
        data: undefined,
        skipErrorToast: undefined,
      },
    ]);
  });

  it('统一错误体解析为 ApiError，默认弹出错误 Toast，skipErrorToast 可跳过重复提示', async () => {
    mockResponse(403, { code: 'FORBIDDEN', message: '没有权限执行此操作' });

    await expect(getStorageSettings()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'FORBIDDEN',
      message: '没有权限执行此操作',
      status: 403,
    });
    expect(mocks.message).toHaveBeenCalledTimes(1);
    expect(mocks.message).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', message: '没有权限执行此操作', grouping: true }),
    );

    mocks.message.mockReset();
    const failureBody: {
      code: string;
      message: string;
      details: StorageConnectionTestFailureDetails;
    } = {
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
      details: FAILURE_DETAILS,
    };
    mockResponse(503, failureBody);

    await expect(getStorageSettings({ skipErrorToast: true })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'STORAGE_NOT_CONFIGURED',
      status: 503,
      message: failureBody.message,
      details: failureBody.details,
    });
    expect(mocks.message).not.toHaveBeenCalled();
    expect(requests[1]?.skipErrorToast).toBe(true);
  });

  it('更新设置切 OSS 失败时解析 STORAGE_NOT_CONFIGURED 及缺失变量详情，且不泄露密钥', async () => {
    const errorBody = {
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
      details: FAILURE_DETAILS,
    };
    mockResponse(503, errorBody);

    await expect(updateStorageSettings('OSS', { skipErrorToast: true })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'STORAGE_NOT_CONFIGURED',
      status: 503,
      message: errorBody.message,
      details: {
        missingVariables: MISSING_VARIABLES,
        issues: CONFIG_ISSUES,
      },
    });
    expect(mocks.message).not.toHaveBeenCalled();

    let caught: unknown;
    try {
      await updateStorageSettings('OSS', { skipErrorToast: true });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    const serialized = JSON.stringify({
      code: apiError.code,
      message: apiError.message,
      details: apiError.details,
    });
    expect(serialized).not.toContain('accessKeyId');
    expect(serialized).not.toContain('accessKeySecret');
    for (const marker of SECRET_MARKERS) {
      expect(serialized).not.toContain(marker);
    }
  });

  it('测试连接失败解析 OSS_STS_FAILED 安全错误码/RequestId，可跳过重复 Toast', async () => {
    mockResponse(502, {
      code: 'OSS_STS_FAILED',
      message: '获取 OSS 临时凭证失败（错误码：InvalidAccessKeyId.NotFound，RequestId：req-123）',
      details: { step: 'sts', ossCode: 'InvalidAccessKeyId.NotFound', requestId: 'req-123' },
    });

    await expect(testStorageConnection({ skipErrorToast: true })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'OSS_STS_FAILED',
      status: 502,
      message: '获取 OSS 临时凭证失败（错误码：InvalidAccessKeyId.NotFound，RequestId：req-123）',
      details: { step: 'sts', ossCode: 'InvalidAccessKeyId.NotFound', requestId: 'req-123' },
    });
    expect(mocks.message).not.toHaveBeenCalled();

    mocks.message.mockReset();
    await expect(testStorageConnection()).rejects.toMatchObject({ code: 'OSS_STS_FAILED' });
    expect(mocks.message).toHaveBeenCalledTimes(1);
    expect(mocks.message).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', grouping: true }),
    );
  });

  it('当前上传目标获取失败映射网络错误并提示，caller 可关闭重复 Toast', async () => {
    mockNetworkError();

    await expect(getStorageTarget()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'NETWORK_ERROR',
      message: '网络异常，请检查网络连接后重试',
    });
    expect(mocks.message).toHaveBeenCalledTimes(1);

    mocks.message.mockReset();
    mockNetworkError();
    await expect(getStorageTarget({ skipErrorToast: true })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('存储类型与测试夹具不包含任何密钥字段或密钥值', () => {
    const typeChecks: [
      AssertNoForbiddenKeys<StorageSettingsResponse>,
      AssertNoForbiddenKeys<StorageConfigStatus>,
      AssertNoForbiddenKeys<OssConfigStatus>,
      AssertNoForbiddenKeys<OssConfigSnapshot>,
      AssertNoForbiddenKeys<StorageSettingUpdater>,
      AssertNoForbiddenKeys<StorageTargetResponse>,
      AssertNoForbiddenKeys<StorageConnectionTestResult>,
      AssertNoForbiddenKeys<StorageConnectionTestFailureDetails>,
    ] = [true, true, true, true, true, true, true, true];
    expect(typeChecks.every(Boolean)).toBe(true);

    const serialized = JSON.stringify({
      SETTINGS_LOCAL,
      SETTINGS_OSS,
      TEST_SUCCESS,
      TARGET_OSS,
      FAILURE_DETAILS,
    });
    for (const key of collectObjectKeys({
      SETTINGS_LOCAL,
      SETTINGS_OSS,
      TEST_SUCCESS,
      TARGET_OSS,
      FAILURE_DETAILS,
    })) {
      expect(FORBIDDEN_SECRET_KEYS).not.toContain(key);
    }
    for (const marker of SECRET_MARKERS) {
      expect(serialized).not.toContain(marker);
    }
  });
});
