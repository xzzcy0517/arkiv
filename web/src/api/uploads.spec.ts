// @vitest-environment jsdom
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FileItem,
  UploadChunkResult,
  UploadCredentialsResponse,
  UploadInitOssInfo,
  UploadInitResponse,
  UploadOssCredentials,
  UploadPartReportPayload,
  UploadPartReportResult,
  UploadSessionInfo,
} from '../types';

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
}));

vi.mock('element-plus', () => ({
  ElMessage: (options: unknown) => mocks.message(options),
}));

import {
  cancelUpload,
  completeUpload,
  getUploadSession,
  initUpload,
  putUploadChunk,
  refreshUploadCredentials,
  reportUploadPart,
} from './uploads';
import { ApiError, http } from './http';

const EXPIRES_AT = '2026-12-31T00:00:00.000Z';
const OSS_BUCKET = 'arkiv-files-prod-7k2m';

/** 仅用于测试的 STS 临时凭证占位值（非真实密钥，也不是永久 AccessKey）。 */
const TEMP_CREDENTIALS: UploadOssCredentials = {
  accessKeyId: 'STS.temp-upload-api-access-key-id',
  accessKeySecret: 'temp-upload-api-credential-secret',
  securityToken: 'temp-upload-api-security-token',
  expiration: '2026-12-24T15:00:00.000Z',
};

const LOCAL_INIT_RESPONSE: UploadInitResponse = {
  sessionId: 'session-local-1',
  storageType: 'LOCAL',
  chunkSize: 10,
  totalChunks: 3,
  uploadedChunks: [],
  missingChunks: [0, 1, 2],
  status: 'created',
  expiresAt: EXPIRES_AT,
};

const OSS_INFO: UploadInitOssInfo = {
  uploadId: 'upload-oss-123',
  objectKey: 'dev/files/session-oss-1/uuid-report.pdf',
  bucket: OSS_BUCKET,
  customDomain: 'https://oss.iwujiang.cc',
  chunkSize: 5,
  totalChunks: 2,
  credentials: TEMP_CREDENTIALS,
};

const OSS_INIT_RESPONSE: UploadInitResponse = {
  sessionId: 'session-oss-1',
  storageType: 'OSS',
  chunkSize: 5,
  totalChunks: 2,
  uploadedChunks: [],
  missingChunks: [0, 1],
  status: 'created',
  expiresAt: EXPIRES_AT,
  oss: OSS_INFO,
};

const OSS_ZERO_BYTE_INIT_RESPONSE: UploadInitResponse = {
  sessionId: 'session-oss-empty',
  storageType: 'OSS',
  chunkSize: 5,
  totalChunks: 0,
  uploadedChunks: [],
  missingChunks: [],
  status: 'created',
  expiresAt: EXPIRES_AT,
  oss: {
    ...OSS_INFO,
    uploadId: null,
    objectKey: 'dev/files/session-oss-empty/uuid-empty.txt',
    totalChunks: 0,
  },
};

const OSS_SESSION_RESPONSE: UploadSessionInfo = {
  sessionId: 'session/特殊 id',
  storageType: 'OSS',
  status: 'ACTIVE',
  originalName: '报告.pdf',
  totalSize: 10,
  chunkSize: 5,
  totalChunks: 2,
  fileHash: 'a'.repeat(64),
  uploadedChunks: [0],
  missingChunks: [1],
  expiresAt: EXPIRES_AT,
};

const PART_REPORT_PAYLOAD: UploadPartReportPayload = {
  size: 5,
  checksum: 'd'.repeat(32),
  etag: 'e'.repeat(32),
};

const PART_REPORT_RESULT: UploadPartReportResult = {
  chunkIndex: 1,
  ...PART_REPORT_PAYLOAD,
};

const CREDENTIALS_RESPONSE: UploadCredentialsResponse = {
  storageType: 'OSS',
  uploadId: 'upload-oss-123',
  objectKey: 'dev/files/session-oss-1/uuid-report.pdf',
  bucket: OSS_BUCKET,
  customDomain: 'https://oss.iwujiang.cc',
  credentials: {
    ...TEMP_CREDENTIALS,
    expiration: '2026-12-24T16:00:00.000Z',
  },
  expiresAt: EXPIRES_AT,
};

const COMPLETED_FILE: FileItem = {
  id: 'file-1',
  originalName: '报告.pdf',
  extension: 'pdf',
  category: 'PDF',
  mimeType: 'application/pdf',
  size: 10,
  storageType: 'OSS',
  uploaderId: '1',
  uploaderUsername: 'admin',
  uploadedAt: '2026-12-24T06:00:00.000Z',
  createdAt: '2026-12-24T06:00:00.000Z',
};

const CHUNK_RESULT: UploadChunkResult = {
  chunkIndex: 1,
  size: 5,
  checksum: 'c'.repeat(32),
};

/**
 * 永久密钥/内部配置字段绝不能出现在上传相关的任何前端类型或响应夹具中。
 * 注：bucket 允许出现在 OSS init/credentials 响应（浏览器 V1 签名必需，非密钥）；
 * 文件列表/会话查询/分片上报/完成结果仍禁止暴露（见 FORBIDDEN_INTERNAL_KEYS）。
 */
const FORBIDDEN_PERMANENT_KEYS = [
  'OSS_ACCESS_KEY_ID',
  'OSS_ACCESS_KEY_SECRET',
  'permanentAccessKeyId',
  'permanentAccessKeySecret',
  'secretKey',
  'endpoint',
  'roleArn',
  'uploadPrefix',
  'storageKey',
  'signedUrl',
] as const;

/** 会话查询、分片上报、完成结果等类型不得暴露 OBJECT 键、凭证或存储内部字段。 */
const FORBIDDEN_INTERNAL_KEYS = [
  'oss',
  'credentials',
  'accessKeyId',
  'accessKeySecret',
  'securityToken',
  'uploadId',
  'objectKey',
  'customDomain',
  'bucket',
  'endpoint',
  'roleArn',
  'storageKey',
] as const;

type AssertNoKeys<T, K extends PropertyKey> = Extract<keyof T, K> extends never ? true : never;

type AssertExactKeys<T, K extends PropertyKey> = [
  Exclude<keyof T, K>,
  Exclude<K, keyof T>,
] extends [never, never]
  ? true
  : never;

type AssertNoPermanentKeys<T> = AssertNoKeys<T, (typeof FORBIDDEN_PERMANENT_KEYS)[number]>;

type AssertNoInternalKeys<T> = AssertNoKeys<T, (typeof FORBIDDEN_INTERNAL_KEYS)[number]>;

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
  timeout?: number;
  headers: Record<string, unknown>;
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

function readHeaders(config: InternalAxiosRequestConfig): Record<string, unknown> {
  const headers = config.headers as unknown as
    { toJSON?: () => Record<string, unknown> } | undefined;
  if (headers && typeof headers.toJSON === 'function') {
    return headers.toJSON();
  }
  return { ...(config.headers as unknown as Record<string, unknown>) };
}

function capture(config: InternalAxiosRequestConfig): void {
  requests.push({
    method: (config.method ?? '').toLowerCase(),
    url: config.url ?? '',
    data: parseRequestData(config.data),
    skipErrorToast: (config as { skipErrorToast?: boolean }).skipErrorToast,
    timeout: config.timeout,
    headers: readHeaders(config),
  });
}

function headerValue(headers: Record<string, unknown>, name: string): unknown {
  const target = name.toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === target);
  return entry?.[1];
}

function mockResponse(status: number, data: unknown): void {
  http.defaults.adapter = (config) => {
    const normalized = config as InternalAxiosRequestConfig;
    capture(normalized);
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

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ApiError);
  return caught as ApiError;
}

describe('上传 API 客户端', () => {
  const originalAdapter = http.defaults.adapter;

  beforeEach(() => {
    mocks.message.mockReset();
    requests = [];
  });

  afterEach(() => {
    http.defaults.adapter = originalAdapter;
  });

  it('initUpload 本地会话：POST /uploads/init 携带 fileCrc64 并解析响应', async () => {
    mockResponse(200, LOCAL_INIT_RESPONSE);
    const payload = {
      fileName: '报告.pdf',
      totalSize: 25,
      fingerprint: 'b'.repeat(64),
      fileHash: 'a'.repeat(64),
      fileCrc64: '1234567890123456789',
    };

    await expect(initUpload(payload)).resolves.toEqual(LOCAL_INIT_RESPONSE);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'post',
      url: '/uploads/init',
      data: payload,
      skipErrorToast: true,
    });
    expect(Object.keys(requests[0]?.data as Record<string, unknown>).sort()).toEqual([
      'fileCrc64',
      'fileHash',
      'fileName',
      'fingerprint',
      'totalSize',
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('initUpload 本地旧调用方不传 fileCrc64 时请求体保持兼容', async () => {
    mockResponse(200, LOCAL_INIT_RESPONSE);
    const payload = {
      fileName: 'old.bin',
      totalSize: 10,
      fingerprint: 'b'.repeat(64),
      fileHash: 'a'.repeat(64),
    };

    await expect(initUpload(payload)).resolves.toEqual(LOCAL_INIT_RESPONSE);
    expect(requests[0]?.data).toEqual(payload);
    expect(Object.keys(requests[0]?.data as Record<string, unknown>)).not.toContain('fileCrc64');
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('initUpload OSS 会话：解析 storageType 与 oss 直传参数，0 字节 uploadId 为 null', async () => {
    mockResponse(200, OSS_INIT_RESPONSE);
    const initPayload = {
      fileName: '报告.pdf',
      totalSize: 10,
      fingerprint: 'b'.repeat(64),
      fileHash: 'a'.repeat(64),
      fileCrc64: '1234567890123456789',
    };
    await expect(initUpload(initPayload)).resolves.toEqual(OSS_INIT_RESPONSE);

    mockResponse(200, OSS_ZERO_BYTE_INIT_RESPONSE);
    const zeroByte = await initUpload({ ...initPayload, totalSize: 0 });
    expect(zeroByte.storageType).toBe('OSS');
    expect(zeroByte.oss?.uploadId).toBeNull();
    expect(zeroByte.oss?.totalChunks).toBe(0);
    expect(zeroByte.oss?.credentials).toEqual(TEMP_CREDENTIALS);
    expect(Object.keys(zeroByte.oss?.credentials ?? {}).sort()).toEqual([
      'accessKeyId',
      'accessKeySecret',
      'expiration',
      'securityToken',
    ]);
    expect(requests.every((request) => request.skipErrorToast === true)).toBe(true);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('initUpload 错误体解析：STORAGE_NOT_CONFIGURED 与 OSS_STS_FAILED 且不弹 Toast', async () => {
    const notConfigured = {
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'OSS 存储配置不完整或无效，请联系超级管理员检查配置',
      details: { missingVariables: ['OSS_CUSTOM_DOMAIN'] },
    };
    mockResponse(503, notConfigured);
    const configError = await captureError(
      initUpload({
        fileName: 'a.pdf',
        totalSize: 10,
        fingerprint: 'b'.repeat(64),
        fileHash: 'a'.repeat(64),
        fileCrc64: '1234567890123456789',
      }),
    );
    expect(configError).toMatchObject({
      name: 'ApiError',
      code: 'STORAGE_NOT_CONFIGURED',
      status: 503,
      message: notConfigured.message,
      details: notConfigured.details,
    });

    const stsFailed = {
      code: 'OSS_STS_FAILED',
      message:
        '获取 OSS 临时凭证失败，请稍后重试（错误码：InvalidAccessKeyId.NotFound，RequestId：req-123）',
      details: { ossCode: 'InvalidAccessKeyId.NotFound', requestId: 'req-123' },
    };
    mockResponse(502, stsFailed);
    const stsError = await captureError(
      initUpload({
        fileName: 'a.pdf',
        totalSize: 10,
        fingerprint: 'b'.repeat(64),
        fileHash: 'a'.repeat(64),
        fileCrc64: '1234567890123456789',
      }),
    );
    expect(stsError).toMatchObject({
      code: 'OSS_STS_FAILED',
      status: 502,
      message: stsFailed.message,
      details: stsFailed.details,
    });
    expect(requests.every((request) => request.skipErrorToast === true)).toBe(true);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('getUploadSession 请求 GET /uploads/:sessionId（URL 编码）并解析含 storageType 的响应', async () => {
    mockResponse(200, OSS_SESSION_RESPONSE);

    await expect(getUploadSession('session/特殊 id')).resolves.toEqual(OSS_SESSION_RESPONSE);
    expect(requests).toEqual([
      expect.objectContaining({
        method: 'get',
        url: '/uploads/session%2F%E7%89%B9%E6%AE%8A%20id',
        data: undefined,
        skipErrorToast: true,
      }),
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('reportUploadPart 以 PUT 上报 { size, checksum, etag } 到 /uploads/:sessionId/parts/:index', async () => {
    mockResponse(200, PART_REPORT_RESULT);

    await expect(reportUploadPart('session-oss-1', 1, PART_REPORT_PAYLOAD)).resolves.toEqual(
      PART_REPORT_RESULT,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'put',
      url: '/uploads/session-oss-1/parts/1',
      data: PART_REPORT_PAYLOAD,
      skipErrorToast: true,
    });
    expect(Object.keys(requests[0]?.data as Record<string, unknown>).sort()).toEqual([
      'checksum',
      'etag',
      'size',
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('reportUploadPart 错误解析：STORAGE_TYPE_MISMATCH 与 OSS_PART_INVALID 不弹 Toast', async () => {
    const mismatch = { code: 'STORAGE_TYPE_MISMATCH', message: '存储类型不匹配，当前操作无法执行' };
    mockResponse(409, mismatch);
    const mismatchError = await captureError(
      reportUploadPart('session-local-1', 0, PART_REPORT_PAYLOAD),
    );
    expect(mismatchError).toMatchObject({
      code: 'STORAGE_TYPE_MISMATCH',
      status: 409,
      message: mismatch.message,
      details: undefined,
    });

    const conflict = {
      code: 'OSS_PART_INVALID',
      message: '该分片已存在且上报信息不一致',
      details: { chunkIndex: 1 },
    };
    mockResponse(409, conflict);
    const conflictError = await captureError(
      reportUploadPart('session-oss-1', 1, PART_REPORT_PAYLOAD),
    );
    expect(conflictError).toMatchObject({
      code: 'OSS_PART_INVALID',
      status: 409,
      message: conflict.message,
      details: conflict.details,
    });
    expect(requests.every((request) => request.skipErrorToast === true)).toBe(true);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('refreshUploadCredentials 以 POST 续期并解析顶层响应，uploadId 可为 null', async () => {
    mockResponse(200, CREDENTIALS_RESPONSE);
    await expect(refreshUploadCredentials('session-oss-1')).resolves.toEqual(CREDENTIALS_RESPONSE);
    expect(requests[0]).toMatchObject({
      method: 'post',
      url: '/uploads/session-oss-1/credentials',
      data: undefined,
      skipErrorToast: true,
    });
    expect(Object.keys(CREDENTIALS_RESPONSE).sort()).toEqual([
      'bucket',
      'credentials',
      'customDomain',
      'expiresAt',
      'objectKey',
      'storageType',
      'uploadId',
    ]);
    expect(CREDENTIALS_RESPONSE.bucket).toBe(OSS_BUCKET);
    expect(CREDENTIALS_RESPONSE).not.toHaveProperty('oss');

    const zeroByteRefresh: UploadCredentialsResponse = {
      ...CREDENTIALS_RESPONSE,
      uploadId: null,
      objectKey: 'dev/files/session-oss-empty/uuid-empty.txt',
    };
    mockResponse(200, zeroByteRefresh);
    const zeroByte = await refreshUploadCredentials('session-oss-empty');
    expect(zeroByte.uploadId).toBeNull();
    expect(zeroByte.credentials).toEqual(zeroByteRefresh.credentials);
    expect(Object.keys(zeroByte.credentials).sort()).toEqual([
      'accessKeyId',
      'accessKeySecret',
      'expiration',
      'securityToken',
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('refreshUploadCredentials 错误解析：STORAGE_NOT_CONFIGURED/SESSION_EXPIRED/OSS_STS_FAILED/STORAGE_TYPE_MISMATCH', async () => {
    const cases: Array<{
      status: number;
      body: { code: string; message: string; details?: unknown };
    }> = [
      {
        status: 503,
        body: {
          code: 'STORAGE_NOT_CONFIGURED',
          message: 'OSS 存储配置不完整或无效，请联系超级管理员检查配置',
          details: { missingVariables: ['OSS_REGION'] },
        },
      },
      {
        status: 410,
        body: { code: 'SESSION_EXPIRED', message: '上传会话已过期，请重新上传' },
      },
      {
        status: 502,
        body: {
          code: 'OSS_STS_FAILED',
          message: '获取 OSS 临时凭证失败，请稍后重试（错误码：NoPermission，RequestId：req-456）',
          details: { ossCode: 'NoPermission', requestId: 'req-456' },
        },
      },
      {
        status: 409,
        body: { code: 'STORAGE_TYPE_MISMATCH', message: '存储类型不匹配，当前操作无法执行' },
      },
    ];

    for (const item of cases) {
      mockResponse(item.status, item.body);
      const error = await captureError(refreshUploadCredentials('session-oss-1'));
      expect(error).toMatchObject({
        name: 'ApiError',
        ...item.body,
        status: item.status,
      });
    }
    expect(requests).toHaveLength(cases.length);
    expect(requests.every((request) => request.url === '/uploads/session-oss-1/credentials')).toBe(
      true,
    );
    expect(requests.every((request) => request.skipErrorToast === true)).toBe(true);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('临时凭证仅存在于内存响应，不写入 localStorage/sessionStorage', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const initialLocalLength = localStorage.length;
    const initialSessionLength = sessionStorage.length;
    try {
      mockResponse(200, OSS_INIT_RESPONSE);
      const initResult = await initUpload({
        fileName: '报告.pdf',
        totalSize: 10,
        fingerprint: 'b'.repeat(64),
        fileHash: 'a'.repeat(64),
        fileCrc64: '1234567890123456789',
      });
      expect(initResult.oss?.credentials.securityToken).toBe(TEMP_CREDENTIALS.securityToken);

      mockResponse(200, CREDENTIALS_RESPONSE);
      const refreshed = await refreshUploadCredentials('session-oss-1');
      expect(refreshed.credentials.securityToken).toBe(TEMP_CREDENTIALS.securityToken);

      expect(setItemSpy).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(initialLocalLength);
      expect(sessionStorage.length).toBe(initialSessionLength);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('本地上传 API 路径、请求头与超时配置保持兼容', async () => {
    const blob = new Blob(['hello'], { type: 'application/octet-stream' });
    mockResponse(200, CHUNK_RESULT);
    await expect(
      putUploadChunk('session-local-1', 1, blob, CHUNK_RESULT.checksum),
    ).resolves.toEqual(CHUNK_RESULT);
    expect(requests[0]).toMatchObject({
      method: 'put',
      url: '/uploads/session-local-1/chunks/1',
      skipErrorToast: true,
      timeout: 0,
    });
    expect(headerValue(requests[0]?.headers ?? {}, 'Content-Type')).toBe(
      'application/octet-stream',
    );
    expect(headerValue(requests[0]?.headers ?? {}, 'X-Chunk-MD5')).toBe(CHUNK_RESULT.checksum);

    mockResponse(200, COMPLETED_FILE);
    await expect(completeUpload('session-local-1')).resolves.toEqual(COMPLETED_FILE);
    expect(requests[1]).toMatchObject({
      method: 'post',
      url: '/uploads/session-local-1/complete',
      data: undefined,
      skipErrorToast: true,
      timeout: 0,
    });

    mockResponse(204, undefined);
    await expect(cancelUpload('session-local-1')).resolves.toBeUndefined();
    expect(requests[2]).toMatchObject({
      method: 'delete',
      url: '/uploads/session-local-1',
      skipErrorToast: true,
    });
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('completeUpload 错误解析：保留缺片/坏片 missingChunks、OSS 完成与整文件校验错误 details', async () => {
    const cases: Array<{
      status: number;
      body: { code: string; message: string; details?: unknown };
    }> = [
      {
        status: 409,
        body: {
          code: 'UPLOAD_INCOMPLETE',
          message: '上传分片不完整，请补传缺失分片',
          details: { missingChunks: [0, 2] },
        },
      },
      {
        status: 422,
        body: {
          code: 'CHUNK_CORRUPTED',
          message: '分片数据损坏，请重新上传该分片',
          details: { missingChunks: [1] },
        },
      },
      {
        status: 502,
        body: {
          code: 'OSS_COMPLETE_FAILED',
          message: '合并 OSS 文件失败，请稍后重试（错误码：InternalError，RequestId：req-789）',
          details: { reason: 'complete_multipart', retryable: true, ossCode: 'InternalError' },
        },
      },
      {
        status: 422,
        body: {
          code: 'FILE_HASH_MISMATCH',
          message: '整文件校验失败，请重新上传',
          details: { reason: 'crc64' },
        },
      },
    ];

    for (const item of cases) {
      mockResponse(item.status, item.body);
      const error = await captureError(completeUpload('session-oss-1'));
      expect(error).toMatchObject({
        name: 'ApiError',
        ...item.body,
        status: item.status,
      });
    }
    expect(requests).toHaveLength(cases.length);
    expect(
      requests.every(
        (request) =>
          request.method === 'post' &&
          request.url === '/uploads/session-oss-1/complete' &&
          request.timeout === 0 &&
          request.skipErrorToast === true,
      ),
    ).toBe(true);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('类型定义与响应夹具仅含临时凭证字段，不含永久密钥或内部字段', () => {
    const typeChecks: [
      AssertExactKeys<
        UploadOssCredentials,
        'accessKeyId' | 'accessKeySecret' | 'securityToken' | 'expiration'
      >,
      AssertExactKeys<
        UploadInitOssInfo,
        | 'uploadId'
        | 'objectKey'
        | 'bucket'
        | 'customDomain'
        | 'chunkSize'
        | 'totalChunks'
        | 'credentials'
      >,
      AssertExactKeys<
        UploadInitResponse,
        | 'sessionId'
        | 'storageType'
        | 'chunkSize'
        | 'totalChunks'
        | 'uploadedChunks'
        | 'missingChunks'
        | 'status'
        | 'expiresAt'
        | 'oss'
      >,
      AssertExactKeys<
        UploadCredentialsResponse,
        | 'storageType'
        | 'uploadId'
        | 'objectKey'
        | 'bucket'
        | 'customDomain'
        | 'credentials'
        | 'expiresAt'
      >,
      AssertExactKeys<UploadPartReportPayload, 'size' | 'checksum' | 'etag'>,
      AssertExactKeys<UploadPartReportResult, 'chunkIndex' | 'size' | 'checksum' | 'etag'>,
      AssertExactKeys<UploadChunkResult, 'chunkIndex' | 'size' | 'checksum'>,
      AssertExactKeys<
        UploadSessionInfo,
        | 'sessionId'
        | 'storageType'
        | 'status'
        | 'originalName'
        | 'totalSize'
        | 'chunkSize'
        | 'totalChunks'
        | 'fileHash'
        | 'uploadedChunks'
        | 'missingChunks'
        | 'expiresAt'
      >,
      AssertExactKeys<
        FileItem,
        | 'id'
        | 'originalName'
        | 'extension'
        | 'category'
        | 'mimeType'
        | 'size'
        | 'storageType'
        | 'uploaderId'
        | 'uploaderUsername'
        | 'uploadedAt'
        | 'createdAt'
      >,
      AssertNoPermanentKeys<UploadInitOssInfo>,
      AssertNoPermanentKeys<UploadCredentialsResponse>,
      AssertNoPermanentKeys<UploadInitResponse>,
      AssertNoInternalKeys<FileItem>,
      AssertNoInternalKeys<UploadSessionInfo>,
      AssertNoInternalKeys<UploadPartReportResult>,
      AssertNoInternalKeys<UploadChunkResult>,
    ] = [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ];
    expect(typeChecks.every(Boolean)).toBe(true);

    expect(OSS_INFO.bucket).toBe(OSS_BUCKET);
    expect(CREDENTIALS_RESPONSE.bucket).toBe(OSS_BUCKET);

    const fixtures = {
      LOCAL_INIT_RESPONSE,
      OSS_INIT_RESPONSE,
      OSS_ZERO_BYTE_INIT_RESPONSE,
      OSS_SESSION_RESPONSE,
      PART_REPORT_PAYLOAD,
      PART_REPORT_RESULT,
      CREDENTIALS_RESPONSE,
      COMPLETED_FILE,
      CHUNK_RESULT,
    };
    const allKeys = collectObjectKeys(fixtures);
    for (const key of allKeys) {
      expect(FORBIDDEN_PERMANENT_KEYS).not.toContain(key);
    }
    // bucket 允许出现在 OSS init / 续期响应（V1 签名必需），文件与会话查询仍禁止暴露
    expect(collectObjectKeys(OSS_INIT_RESPONSE)).toContain('bucket');
    expect(collectObjectKeys(OSS_ZERO_BYTE_INIT_RESPONSE)).toContain('bucket');
    expect(collectObjectKeys(CREDENTIALS_RESPONSE)).toContain('bucket');
    for (const key of collectObjectKeys(OSS_SESSION_RESPONSE)) {
      expect(FORBIDDEN_INTERNAL_KEYS).not.toContain(key);
    }
    expect(collectObjectKeys(OSS_SESSION_RESPONSE)).not.toContain('bucket');
    for (const key of collectObjectKeys(COMPLETED_FILE)) {
      expect(FORBIDDEN_INTERNAL_KEYS).not.toContain(key);
    }
    expect(collectObjectKeys(COMPLETED_FILE)).not.toContain('bucket');

    const serialized = JSON.stringify(fixtures);
    for (const marker of [
      'OSS_ACCESS_KEY_ID',
      'OSS_ACCESS_KEY_SECRET',
      'PermanentAccessKeyIdMarker',
      'permanent-access-key-secret-marker',
    ]) {
      expect(serialized).not.toContain(marker);
    }
  });
});
