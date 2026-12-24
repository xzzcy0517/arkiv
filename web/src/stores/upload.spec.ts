import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FileItem,
  PublicConfig,
  UploadCredentialsResponse,
  UploadInitResponse,
  UploadOssCredentials,
} from '../types';
import { createAbortError } from '../utils/abort';

const mocks = vi.hoisted(() => ({
  computeFileFingerprint: vi.fn(),
  computeChunkMd5: vi.fn(),
  initUpload: vi.fn(),
  putUploadChunk: vi.fn(),
  reportUploadPart: vi.fn(),
  refreshUploadCredentials: vi.fn(),
  completeUpload: vi.fn(),
  cancelUpload: vi.fn(),
  uploadOssPart: vi.fn(),
}));

vi.mock('../utils/file-hash', () => ({
  computeFileFingerprint: (...args: unknown[]) => mocks.computeFileFingerprint(...args),
  computeChunkMd5: (...args: unknown[]) => mocks.computeChunkMd5(...args),
}));

vi.mock('../api/uploads', () => ({
  initUpload: (...args: unknown[]) => mocks.initUpload(...args),
  putUploadChunk: (...args: unknown[]) => mocks.putUploadChunk(...args),
  reportUploadPart: (...args: unknown[]) => mocks.reportUploadPart(...args),
  refreshUploadCredentials: (...args: unknown[]) => mocks.refreshUploadCredentials(...args),
  completeUpload: (...args: unknown[]) => mocks.completeUpload(...args),
  cancelUpload: (...args: unknown[]) => mocks.cancelUpload(...args),
}));

vi.mock('../utils/oss-part-upload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/oss-part-upload')>();
  return {
    ...actual,
    uploadOssPart: (...args: unknown[]) => mocks.uploadOssPart(...args),
  };
});

vi.mock('../api/http', () => {
  class ApiError extends Error {
    code: string;
    status?: number;
    details?: unknown;
    constructor(code: string, message: string, status?: number, details?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.status = status;
      this.details = details;
    }
  }
  return {
    ApiError,
    isApiError: (error: unknown): error is ApiError => error instanceof ApiError,
    getErrorMessage: (error: unknown, fallback = '操作失败，请稍后重试'): string =>
      error instanceof Error && error.message ? error.message : fallback,
  };
});

import { ApiError } from '../api/http';
import { OssUploadError } from '../utils/oss-part-upload';
import { useConfigStore } from './config';
import { useStorageStore } from './storage';
import {
  CHUNK_RETRY_BASE_DELAY_MS,
  LOCAL_RESUME_UNDER_OSS_NOTICE,
  UPLOAD_PROGRESS_THROTTLE_MS,
  useUploadStore,
  type OssCredentialRefreshHandler,
  type UploadTask,
} from './upload';

const FILE_HASH = 'a'.repeat(64);
const FINGERPRINT = 'b'.repeat(64);
const FILE_CRC64 = '11051210869376104954';

const OSS_BUCKET = 'arkiv-files-prod-7k2m';
const OSS_UPLOAD_ID = 'upload-id-oss-1';
const OSS_OBJECT_KEY = 'dev/files/session-oss-1/object.bin';
const OSS_CUSTOM_DOMAIN = 'https://oss.iwujiang.cc';

/** 仅用于测试的 STS 临时凭证占位值（非真实密钥，也不是永久 AccessKey）。 */
const TEMP_CREDENTIALS: UploadOssCredentials = {
  accessKeyId: 'STS.temp-upload-store-access-key-id',
  accessKeySecret: 'temp-upload-store-access-key-secret',
  securityToken: 'temp-upload-store-security-token',
  // 远离当前时间，避免默认 5 分钟有效期检查在常规用例中触发续期。
  expiration: '2099-01-01T00:00:00.000Z',
};

function chunkMd5ForSize(size: number): string {
  return size.toString(16).padStart(32, '0');
}

function etagForPart(partNumber: number): string {
  return partNumber.toString(16).padStart(32, '0');
}

const config: PublicConfig = {
  maxFileSize: 1024,
  chunkSize: 10,
  uploadMaxFiles: 3,
  uploadChunkConcurrency: 3,
  uploadChunkRetry: 3,
  pageSize: 20,
};

function makeFile(name: string, size: number, lastModified = 1700000000000): File {
  return new File([new Uint8Array(size).fill(1)], name, { lastModified });
}

function makeFileItem(originalName: string, size: number): FileItem {
  return {
    id: '1',
    originalName,
    extension: 'bin',
    category: 'OTHER',
    mimeType: 'application/octet-stream',
    size,
    storageType: 'LOCAL',
    uploaderId: '1',
    uploaderUsername: 'tester',
    uploadedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
}

function initResponse(
  payload: { totalSize: number },
  options?: {
    chunkSize?: number;
    uploadedChunks?: number[];
    sessionId?: string;
    status?: 'created' | 'resumed';
  },
): UploadInitResponse {
  const chunkSize = options?.chunkSize ?? 10;
  const totalChunks = payload.totalSize === 0 ? 0 : Math.ceil(payload.totalSize / chunkSize);
  const uploaded = [...(options?.uploadedChunks ?? [])].sort((a, b) => a - b);
  const uploadedSet = new Set(uploaded);
  const missing: number[] = [];
  for (let index = 0; index < totalChunks; index += 1) {
    if (!uploadedSet.has(index)) missing.push(index);
  }
  const resumed = options?.status ?? (uploaded.length > 0 ? 'resumed' : 'created');
  return {
    sessionId: options?.sessionId ?? 'session-1',
    storageType: 'LOCAL',
    chunkSize,
    totalChunks,
    uploadedChunks: uploaded,
    missingChunks: missing,
    status: resumed,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
}

function ossInitResponse(
  payload: { totalSize: number },
  options?: {
    chunkSize?: number;
    uploadedChunks?: number[];
    missingChunks?: number[];
    sessionId?: string;
    status?: 'created' | 'resumed';
    uploadId?: string | null;
    objectKey?: string;
    bucket?: string;
    customDomain?: string;
    credentials?: UploadOssCredentials;
    expiresAt?: string;
    includeOss?: boolean;
  },
): UploadInitResponse {
  const chunkSize = options?.chunkSize ?? 10;
  const totalChunks = payload.totalSize === 0 ? 0 : Math.ceil(payload.totalSize / chunkSize);
  const uploaded = [...(options?.uploadedChunks ?? [])].sort((a, b) => a - b);
  const uploadedSet = new Set(uploaded);
  const missing =
    options?.missingChunks ??
    Array.from({ length: totalChunks }, (_, index) => index).filter(
      (index) => !uploadedSet.has(index),
    );
  const resumed = options?.status ?? (uploaded.length > 0 ? 'resumed' : 'created');
  const response: UploadInitResponse = {
    sessionId: options?.sessionId ?? 'session-oss-1',
    storageType: 'OSS',
    chunkSize,
    totalChunks,
    uploadedChunks: uploaded,
    missingChunks: missing,
    status: resumed,
    expiresAt: options?.expiresAt ?? new Date(Date.now() + 3600_000).toISOString(),
  };
  if (options?.includeOss !== false) {
    const uploadId =
      options?.uploadId !== undefined
        ? options.uploadId
        : payload.totalSize === 0
          ? null
          : OSS_UPLOAD_ID;
    response.oss = {
      uploadId,
      objectKey: options?.objectKey ?? OSS_OBJECT_KEY,
      bucket: options?.bucket ?? OSS_BUCKET,
      customDomain: options?.customDomain ?? OSS_CUSTOM_DOMAIN,
      chunkSize,
      totalChunks,
      credentials: { ...(options?.credentials ?? TEMP_CREDENTIALS) },
    };
  }
  return response;
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 仅用于 5.7 用例的续期后临时凭证占位值（非真实密钥）。 */
function refreshedOssCredentials(overrides?: Partial<UploadOssCredentials>): UploadOssCredentials {
  return {
    accessKeyId: 'STS.refreshed-upload-store-access-key-id',
    accessKeySecret: 'refreshed-upload-store-access-key-secret',
    securityToken: 'refreshed-upload-store-security-token',
    expiration: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function shortLivedOssCredentials(remainingMs = 60_000): UploadOssCredentials {
  return {
    ...TEMP_CREDENTIALS,
    expiration: new Date(Date.now() + remainingMs).toISOString(),
  };
}

function ossCredentialsResponse(
  options: {
    uploadId?: string | null;
    objectKey?: string;
    bucket?: string;
    customDomain?: string;
    credentials?: UploadOssCredentials;
    expiresAt?: string;
  } = {},
): UploadCredentialsResponse {
  return {
    storageType: 'OSS',
    uploadId: options.uploadId !== undefined ? options.uploadId : OSS_UPLOAD_ID,
    objectKey: options.objectKey ?? OSS_OBJECT_KEY,
    bucket: options.bucket ?? OSS_BUCKET,
    customDomain: options.customDomain ?? OSS_CUSTOM_DOMAIN,
    credentials: { ...(options.credentials ?? refreshedOssCredentials()) },
    expiresAt: options.expiresAt ?? new Date(Date.now() + 3600_000).toISOString(),
  };
}

const AUTH_ERROR_MESSAGE = 'OSS 鉴权失败或临时凭证已过期（HTTP 403，SecurityTokenExpired）';

function ossAuthError(): OssUploadError {
  return new OssUploadError('auth', AUTH_ERROR_MESSAGE, {
    httpStatus: 403,
    ossCode: 'SecurityTokenExpired',
    retryable: false,
    requiresCredentialRefresh: true,
  });
}

function abortable<T>(signal: AbortSignal | undefined, promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const onAbort = (): void => reject(createAbortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal?.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** 仅配合 fake timers 使用：在不大幅推进时间的前提下冲刷 promise 微任务。 */
async function flushFakeAsync(rounds = 10): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await vi.advanceTimersByTimeAsync(0);
  }
}

describe('上传队列状态机', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.refreshUploadCredentials.mockReset();
    const configStore = useConfigStore();
    configStore.config = { ...config };
    mocks.computeFileFingerprint.mockResolvedValue({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });
    mocks.computeChunkMd5.mockResolvedValue('c'.repeat(32));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      initResponse(payload),
    );
    mocks.putUploadChunk.mockImplementation(async (_sid: string, index: number) => ({
      chunkIndex: index,
      size: 10,
      checksum: 'c'.repeat(32),
    }));
    mocks.reportUploadPart.mockImplementation(
      async (
        _sid: string,
        index: number,
        payload: { size: number; checksum: string; etag: string },
      ) => ({
        chunkIndex: index,
        size: payload.size,
        checksum: payload.checksum,
        etag: payload.etag,
      }),
    );
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));
    mocks.completeUpload.mockImplementation(async () => makeFileItem('sample.bin', 25));
    mocks.cancelUpload.mockResolvedValue(undefined);
  });

  it('完整状态流转：hashing → uploading → merging → success，进度与最终文件名正确', async () => {
    const store = useUploadStore();
    const statusesSeen: string[] = [];
    mocks.computeFileFingerprint.mockImplementation(
      async (_file: File, options?: { onProgress?: (loaded: number, total: number) => void }) => {
        statusesSeen.push(store.tasks[0]?.status ?? 'missing');
        options?.onProgress?.(10, 25);
        expect(store.tasks[0]?.status).toBe('hashing');
        expect(store.tasks[0]?.hashProgress).toBe(40);
        return { fileHash: FILE_HASH, fingerprint: FINGERPRINT, fileCrc64: FILE_CRC64 };
      },
    );
    mocks.completeUpload.mockImplementation(async () => {
      statusesSeen.push(store.tasks[0]?.status ?? 'missing');
      return makeFileItem('重命名后的文件.bin', 25);
    });

    const file = makeFile('sample.bin', 25);
    const result = store.addFiles([file]);
    expect(result.addedIds).toHaveLength(1);
    expect(result.rejected).toEqual([]);

    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(statusesSeen).toEqual(['hashing', 'merging']);
    const task = store.tasks[0];
    expect(task).toMatchObject({
      fileName: 'sample.bin',
      size: 25,
      fingerprint: FINGERPRINT,
      fileHash: FILE_HASH,
      fileCrc64: FILE_CRC64,
      sessionId: 'session-1',
      storageType: 'LOCAL',
      ossSession: null,
      pendingReportChunks: [],
      chunkSize: 10,
      totalChunks: 3,
      finalName: '重命名后的文件.bin',
      progress: 100,
      uploadedBytes: 25,
      errorMessage: '',
    });
    expect(task?.uploadedChunks).toEqual([0, 1, 2]);
    expect(store.completedVersion).toBe(1);
    expect(store.lastCompletedFile?.originalName).toBe('重命名后的文件.bin');
    expect(mocks.computeChunkMd5).toHaveBeenCalledTimes(3);
    expect(mocks.putUploadChunk).toHaveBeenCalledTimes(3);
    // 本地模式不得调用 OSS 直传与分片上报接口
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledWith(
      {
        fileName: 'sample.bin',
        totalSize: 25,
        fingerprint: FINGERPRINT,
        fileHash: FILE_HASH,
        fileCrc64: FILE_CRC64,
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('并发队列限制 uploadMaxFiles：等待任务在前一任务结束后启动', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadMaxFiles: 1 };
    const resolvers = new Map<
      string,
      (value: { fileHash: string; fingerprint: string; fileCrc64: string }) => void
    >();
    mocks.computeFileFingerprint.mockImplementation((file: File) => {
      return new Promise((resolve) => {
        resolvers.set(file.name, resolve);
      });
    });
    mocks.completeUpload.mockImplementation(async () => makeFileItem('done.bin', 10));

    const store = useUploadStore();
    store.addFiles([makeFile('第一位.bin', 10), makeFile('第二位.bin', 10)]);

    expect(store.tasks).toHaveLength(2);
    expect(store.tasks[0]?.status).toBe('hashing');
    expect(store.tasks[1]?.status).toBe('waiting');
    expect(resolvers.size).toBe(1);

    resolvers.get('第一位.bin')?.({
      fileHash: '1'.repeat(64),
      fingerprint: '2'.repeat(64),
      fileCrc64: '111',
    });
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
      expect(resolvers.size).toBe(2);
    });
    expect(store.tasks[1]?.status).toBe('hashing');
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({
      fileName: '第一位.bin',
      fileCrc64: '111',
    });
    resolvers.get('第二位.bin')?.({
      fileHash: '3'.repeat(64),
      fingerprint: '4'.repeat(64),
      fileCrc64: '222',
    });
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('success');
    });
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({
      fileName: '第二位.bin',
      fileCrc64: '222',
    });
  });

  it('分片并发与失败自动重试（指数退避后成功），永久失败进入 error', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 2, uploadChunkRetry: 1 };
    let activeChunks = 0;
    let peakChunks = 0;
    let failedOnce = false;
    mocks.putUploadChunk.mockImplementation(
      async (
        _sessionId: string,
        index: number,
        _blob: Blob,
        _checksum: string,
        options?: { signal?: AbortSignal },
      ) => {
        activeChunks += 1;
        peakChunks = Math.max(peakChunks, activeChunks);
        await new Promise((resolve) => setTimeout(resolve, 5));
        activeChunks -= 1;
        if (index === 1 && !failedOnce) {
          failedOnce = true;
          throw new ApiError('NETWORK_ERROR', '网络异常', undefined);
        }
        return abortable(
          options?.signal,
          Promise.resolve({ chunkIndex: index, size: 10, checksum: 'c'.repeat(32) }),
        );
      },
    );
    mocks.completeUpload.mockResolvedValue(makeFileItem('retry.bin', 30));

    const store = useUploadStore();
    store.addFiles([makeFile('retry.bin', 30)]);
    await vi.waitFor(
      () => {
        expect(store.tasks[0]?.status).toBe('success');
      },
      { timeout: 3000 },
    );
    expect(peakChunks).toBeLessThanOrEqual(2);
    expect(failedOnce).toBe(true);
    const index1Calls = mocks.putUploadChunk.mock.calls.filter((call: unknown[]) => call[1] === 1);
    expect(index1Calls.length).toBe(2);
    expect(store.tasks[0]?.progress).toBe(100);

    // 永久失败：4xx 不重试，直接 error
    mocks.putUploadChunk.mockRejectedValue(
      new ApiError('CHUNK_CHECKSUM_MISMATCH', '分片 MD5 校验失败', 400),
    );
    store.addFiles([makeFile('permanent.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    expect(store.tasks[1]?.errorMessage).toBe('分片 MD5 校验失败');
    expect(
      mocks.putUploadChunk.mock.calls.filter((call: unknown[]) => call[0] === 'session-1').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('暂停/继续：暂停保留已传分片，继续时重新 init 对齐并只补传缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return initResponse(payload, { uploadedChunks: [] });
      }
      // 继续时服务端已有分片 0
      return initResponse(payload, { uploadedChunks: [0], status: 'resumed' });
    });
    const uploadCalls: number[] = [];
    let releaseChunk: (() => void) | undefined;
    mocks.putUploadChunk.mockImplementation(
      async (
        _sessionId: string,
        index: number,
        _blob: Blob,
        _checksum: string,
        options?: { signal?: AbortSignal },
      ) => {
        uploadCalls.push(index);
        if (initCall === 1 && index === 0) {
          await abortable(
            options?.signal,
            new Promise<void>((resolve) => {
              releaseChunk = resolve;
            }),
          );
        }
        return { chunkIndex: index, size: 10, checksum: 'c'.repeat(32) };
      },
    );
    mocks.completeUpload.mockResolvedValue(makeFileItem('pause.bin', 20));

    const store = useUploadStore();
    store.addFiles([makeFile('pause.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('uploading');
      expect(releaseChunk).toBeDefined();
    });
    store.pauseTask(store.tasks[0]!.id);
    expect(store.tasks[0]?.status).toBe('paused');
    expect(store.tasks[0]?.sessionId).toBe('session-1');

    store.resumeTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(initCall).toBe(2);
    expect(store.tasks[0]?.resumedSkipped).toBe(1);
    // 第一次上传过 index 0（被暂停），继续后因服务端已有 index 0 只上传 index 1
    expect(uploadCalls).toEqual([0, 1]);
    // 继续时复用已计算的 fileCrc64，不重复哈希，两次 init 均携带
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    for (const call of mocks.initUpload.mock.calls) {
      expect(call[0]).toMatchObject({ fileCrc64: FILE_CRC64 });
    }
  });

  it('取消：中止请求、调用 DELETE 会话并移除本地任务', async () => {
    const store = useUploadStore();
    let seenSignal: AbortSignal | undefined;
    mocks.putUploadChunk.mockImplementation(
      async (
        _sessionId: string,
        _index: number,
        _blob: Blob,
        _checksum: string,
        options?: { signal?: AbortSignal },
      ) => {
        seenSignal = options?.signal;
        return abortable(
          options?.signal,
          new Promise<never>(() => {
            // 永不 resolve，等待取消
          }),
        );
      },
    );
    store.addFiles([makeFile('cancel.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('uploading');
      expect(seenSignal).toBeDefined();
    });
    expect(store.tasks[0]?.fileCrc64).toBe(FILE_CRC64);
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({ fileCrc64: FILE_CRC64 });
    await store.cancelTask(store.tasks[0]!.id);
    expect(seenSignal?.aborted).toBe(true);
    expect(mocks.cancelUpload).toHaveBeenCalledWith('session-1');
    expect(store.tasks).toHaveLength(0);
  });

  it('同名重复选择进行中文件被拒绝；成功后再次选择可作为新任务上传', async () => {
    const store = useUploadStore();
    const file = makeFile('dup.bin', 10);
    const first = store.addFiles([file, file]);
    expect(first.addedIds).toHaveLength(1);
    expect(first.rejected).toEqual([
      { fileName: 'dup.bin', reason: '该文件正在上传中，请勿重复添加' },
    ]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    const again = store.addFiles([makeFile('dup.bin', 10)]);
    expect(again.addedIds).toHaveLength(1);
    expect(again.rejected).toEqual([]);
    expect(store.tasks).toHaveLength(2);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('success');
    });
  });

  it('超限文件被拒绝且不进入队列；0 字节文件直接合并成功', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, maxFileSize: 20 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      initResponse(payload, { chunkSize: 10 }),
    );
    mocks.completeUpload.mockImplementation(async () => makeFileItem('empty.bin', 0));
    const store = useUploadStore();
    const rejectedResult = store.addFiles([makeFile('big.bin', 21)]);
    expect(rejectedResult.addedIds).toEqual([]);
    expect(rejectedResult.rejected[0]?.fileName).toBe('big.bin');
    expect(rejectedResult.rejected[0]?.reason).toContain('超过限制');
    expect(store.tasks).toHaveLength(0);

    const emptyResult = store.addFiles([makeFile('empty.bin', 0)]);
    expect(emptyResult.addedIds).toHaveLength(1);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(store.tasks[0]?.progress).toBe(100);
    expect(store.tasks[0]?.uploadedBytes).toBe(0);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();
  });

  it('complete 返回缺片/坏片时自动补传并重试 complete；哈希不符给出明确错误', async () => {
    const store = useUploadStore();
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async () => {
      completeCalls += 1;
      if (completeCalls === 1) {
        throw new ApiError('CHUNK_CORRUPTED', '分片数据损坏', 422, { missingChunks: [1] });
      }
      return makeFileItem('repaired.bin', 20);
    });
    store.addFiles([makeFile('repaired.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(completeCalls).toBe(2);
    const index1Calls = mocks.putUploadChunk.mock.calls.filter((call: unknown[]) => call[1] === 1);
    expect(index1Calls.length).toBe(2);
    expect(store.tasks[0]?.finalName).toBe('repaired.bin');

    mocks.completeUpload.mockRejectedValue(
      new ApiError('FILE_HASH_MISMATCH', '整文件校验失败', 422),
    );
    store.addFiles([makeFile('hashfail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    expect(store.tasks[1]?.errorMessage).toContain('完整性校验失败');
  });

  it('clearCompleted 清理成功任务，保留失败任务', async () => {
    const store = useUploadStore();
    store.addFiles([makeFile('ok.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    mocks.putUploadChunk.mockRejectedValue(new ApiError('BAD', '失败', 400));
    store.addFiles([makeFile('fail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    store.clearCompleted();
    expect(store.tasks).toHaveLength(1);
    expect(store.tasks[0]?.fileName).toBe('fail.bin');
  });

  it('OSS 0 字节会话：直接进入 complete，不调用分片/直传/上报接口并记录 OSS 会话信息', async () => {
    mocks.computeFileFingerprint.mockResolvedValue({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: '0',
    });
    const ossInit: UploadInitResponse = {
      sessionId: 'session-oss-empty',
      storageType: 'OSS',
      chunkSize: 5,
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
      status: 'created',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      oss: {
        uploadId: null,
        objectKey: 'dev/files/session-oss-empty/uuid-empty.txt',
        bucket: OSS_BUCKET,
        customDomain: OSS_CUSTOM_DOMAIN,
        chunkSize: 5,
        totalChunks: 0,
        credentials: { ...TEMP_CREDENTIALS },
      },
    };
    mocks.initUpload.mockResolvedValue(ossInit);
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('empty.txt', 0),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('empty.txt', 0)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledWith(
      {
        fileName: 'empty.txt',
        totalSize: 0,
        fingerprint: FINGERPRINT,
        fileHash: FILE_HASH,
        fileCrc64: '0',
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-oss-empty',
      expect.objectContaining({ signal: expect.anything() }),
    );

    const task = store.tasks[0]!;
    expect(task.fileCrc64).toBe('0');
    expect(task.storageType).toBe('OSS');
    expect(task.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: null,
      objectKey: 'dev/files/session-oss-empty/uuid-empty.txt',
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: TEMP_CREDENTIALS,
    });
    expect(task.uploadedChunks).toEqual([]);
    expect(task.pendingReportChunks).toEqual([]);
    expect(task.progress).toBe(100);
    expect(task.finalName).toBe('empty.txt');
    expect(store.lastCompletedFile?.storageType).toBe('OSS');
  });

  it('init 失败进入 error；重试复用 fileCrc64 且不重复计算哈希', async () => {
    mocks.initUpload
      .mockRejectedValueOnce(
        new ApiError('OSS_STS_FAILED', '获取 OSS 临时凭证失败，请稍后重试', 502),
      )
      .mockImplementation(async (payload: { totalSize: number }) => initResponse(payload));

    const store = useUploadStore();
    store.addFiles([makeFile('retry-init.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('获取 OSS 临时凭证失败，请稍后重试');
    expect(store.tasks[0]?.fileCrc64).toBe(FILE_CRC64);
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({ fileCrc64: FILE_CRC64 });

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({ fileCrc64: FILE_CRC64 });
    expect(store.tasks[0]?.fileCrc64).toBe(FILE_CRC64);
  });

  it('哈希失败进入 error 且不调用 init；重试重新计算并成功', async () => {
    mocks.computeFileFingerprint
      .mockRejectedValueOnce(new Error('读取文件失败'))
      .mockResolvedValueOnce({
        fileHash: FILE_HASH,
        fingerprint: FINGERPRINT,
        fileCrc64: FILE_CRC64,
      });

    const store = useUploadStore();
    store.addFiles([makeFile('hash-retry.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('读取文件失败');
    expect(store.tasks[0]?.fileCrc64).toBe('');
    expect(mocks.initUpload).not.toHaveBeenCalled();

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload).toHaveBeenCalledWith(
      expect.objectContaining({ fileCrc64: FILE_CRC64 }),
      expect.anything(),
    );
  });

  it('哈希结果缺少 fileCrc64 时任务失败且不调用 init', async () => {
    mocks.computeFileFingerprint.mockResolvedValueOnce({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: '',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('missing-crc.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toContain('CRC64');
    expect(store.tasks[0]?.fileCrc64).toBe('');
    expect(mocks.initUpload).not.toHaveBeenCalled();

    // 重试后使用正常的哈希结果（含 fileCrc64）
    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({ fileCrc64: FILE_CRC64 });
  });

  it('哈希阶段取消：中止哈希、不调用 init/取消接口并移除任务', async () => {
    let hashSignal: AbortSignal | undefined;
    mocks.computeFileFingerprint.mockImplementation(
      (_file: File, options?: { signal?: AbortSignal }) => {
        hashSignal = options?.signal;
        return abortable(
          options?.signal,
          new Promise<never>(() => {
            // 永不 resolve，等待取消
          }),
        );
      },
    );

    const store = useUploadStore();
    store.addFiles([makeFile('hash-cancel.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('hashing');
      expect(hashSignal).toBeDefined();
    });
    await store.cancelTask(store.tasks[0]!.id);

    expect(hashSignal?.aborted).toBe(true);
    expect(store.tasks).toHaveLength(0);
    expect(mocks.initUpload).not.toHaveBeenCalled();
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
  });

  it('init 阶段取消：中止 init、不调用取消接口并移除任务', async () => {
    let initSignal: AbortSignal | undefined;
    mocks.initUpload.mockImplementation((_payload: unknown, options?: { signal?: AbortSignal }) => {
      initSignal = options?.signal;
      return abortable(
        options?.signal,
        new Promise<never>(() => {
          // 永不 resolve，等待取消
        }),
      );
    });

    const store = useUploadStore();
    store.addFiles([makeFile('init-cancel.bin', 10)]);
    await vi.waitFor(() => {
      expect(initSignal).toBeDefined();
    });
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({ fileCrc64: FILE_CRC64 });
    await store.cancelTask(store.tasks[0]!.id);

    expect(initSignal?.aborted).toBe(true);
    expect(store.tasks).toHaveLength(0);
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
  });

  it('OSS 分支：仅上传 missingChunks，逐片直传 OSS 并上报，进度按成功字节实时更新且不调用本地分片接口', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { uploadedChunks: [0], missingChunks: [1, 2] }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('report.bin', 25),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    const progressSeenInUpload: number[] = [];
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      progressSeenInUpload.push(store.tasks[0]?.progress ?? -1);
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    store.addFiles([makeFile('report.bin', 25)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(progressSeenInUpload).toEqual([40, 80]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).toHaveBeenCalledTimes(2);
    expect(mocks.computeChunkMd5.mock.calls.map((call) => (call[0] as Blob).size)).toEqual([10, 5]);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);

    const firstOssInput = mocks.uploadOssPart.mock.calls[0]?.[0] as {
      bucket: string;
      customDomain: string;
      objectKey: string;
      uploadId: string;
      partNumber: number;
      md5Hex: string;
      credentials: UploadOssCredentials;
      data: Blob;
      signal?: AbortSignal;
    };
    expect(firstOssInput).toMatchObject({
      bucket: OSS_BUCKET,
      customDomain: OSS_CUSTOM_DOMAIN,
      objectKey: OSS_OBJECT_KEY,
      uploadId: OSS_UPLOAD_ID,
      partNumber: 2,
      md5Hex: chunkMd5ForSize(10),
    });
    expect(firstOssInput.credentials).toEqual(TEMP_CREDENTIALS);
    expect(firstOssInput.data.size).toBe(10);
    expect(firstOssInput.signal).toBeInstanceOf(AbortSignal);
    const secondOssInput = mocks.uploadOssPart.mock.calls[1]?.[0] as typeof firstOssInput;
    expect(secondOssInput.partNumber).toBe(3);
    expect(secondOssInput.md5Hex).toBe(chunkMd5ForSize(5));
    expect(secondOssInput.data.size).toBe(5);

    expect(mocks.reportUploadPart).toHaveBeenNthCalledWith(
      1,
      'session-oss-1',
      1,
      {
        size: 10,
        checksum: chunkMd5ForSize(10),
        etag: etagForPart(2),
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.reportUploadPart).toHaveBeenNthCalledWith(
      2,
      'session-oss-1',
      2,
      {
        size: 5,
        checksum: chunkMd5ForSize(5),
        etag: etagForPart(3),
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );

    const task = store.tasks[0]!;
    expect(task).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      chunkSize: 10,
      totalChunks: 3,
      uploadedChunks: [0, 1, 2],
      uploadedBytes: 25,
      progress: 100,
      resumedSkipped: 1,
      pendingReportChunks: [],
      finalName: 'report.bin',
      errorMessage: '',
    });
    expect(task.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: OSS_UPLOAD_ID,
      objectKey: OSS_OBJECT_KEY,
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: TEMP_CREDENTIALS,
    });
  });

  it('OSS 上报失败自动重试：只重试上报，不重传已上传的 OSS 分片', async () => {
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    let reportAttempts = 0;
    mocks.reportUploadPart.mockImplementation(
      async (
        _sid: string,
        index: number,
        payload: { size: number; checksum: string; etag: string },
      ) => {
        reportAttempts += 1;
        if (reportAttempts === 1) {
          throw new ApiError('NETWORK_ERROR', '网络异常', undefined);
        }
        return { chunkIndex: index, ...payload };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('report-retry.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('report-retry.bin', 10)]);
    await vi.waitFor(
      () => {
        expect(store.tasks[0]?.status).toBe('success');
      },
      { timeout: 3000 },
    );

    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.pendingReportChunks).toEqual([]);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('OSS 上报持续失败：有限重试后记录并忽略，不重传分片字节，进度与 complete 不受阻断', async () => {
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    mocks.reportUploadPart.mockRejectedValue(
      new ApiError('OSS_UPLOAD_FAILED', '访问 OSS 服务失败，请稍后重试', 503),
    );

    const store = useUploadStore();
    let pendingAtComplete: number[] = [];
    let progressAtComplete = 0;
    mocks.completeUpload.mockImplementation(async () => {
      pendingAtComplete = [...(store.tasks[0]?.pendingReportChunks ?? [])];
      progressAtComplete = store.tasks[0]?.progress ?? 0;
      return { ...makeFileItem('report-fail.bin', 20), storageType: 'OSS' };
    });

    store.addFiles([makeFile('report-fail.bin', 20)]);
    await vi.waitFor(
      () => {
        expect(store.tasks[0]?.status).toBe('success');
      },
      { timeout: 4000 },
    );

    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(6);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(pendingAtComplete).toEqual([0, 1]);
    expect(progressAtComplete).toBe(100);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);

    const task = store.tasks[0]!;
    expect(task.uploadedChunks).toEqual([0, 1]);
    expect(task.progress).toBe(100);
    expect(task.pendingReportChunks).toEqual([]);
    expect(task.status).toBe('success');
    expect(task.errorMessage).toBe('');
  });

  it('OSS init 缺少直传参数或非零文件缺少 uploadId 时明确报错，不调用分片/直传接口', async () => {
    mocks.initUpload
      .mockResolvedValueOnce(ossInitResponse({ totalSize: 10 }, { includeOss: false }))
      .mockResolvedValueOnce(ossInitResponse({ totalSize: 10 }, { uploadId: null }));

    const store = useUploadStore();
    store.addFiles([makeFile('missing-oss.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('OSS 直传参数缺失，请稍后重试');

    store.addFiles([makeFile('missing-upload-id.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    expect(store.tasks[1]?.errorMessage).toBe('OSS 上传任务缺少 uploadId，请稍后重试');
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('错误码映射为明确中文提示：STORAGE_NOT_CONFIGURED 与 STORAGE_TYPE_MISMATCH', async () => {
    mocks.initUpload
      .mockRejectedValueOnce(new ApiError('STORAGE_NOT_CONFIGURED', '服务端原始错误', 503))
      .mockRejectedValueOnce(new ApiError('STORAGE_TYPE_MISMATCH', '服务端原始错误', 409));

    const store = useUploadStore();
    store.addFiles([makeFile('not-configured.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe(
      'OSS 存储暂不可用，请联系超级管理员切换存储方式或补全配置',
    );
    expect(store.tasks[0]?.storageType).toBeNull();
    expect(store.tasks[0]?.ossSession).toBeNull();

    store.addFiles([makeFile('storage-mismatch.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    expect(store.tasks[1]?.errorMessage).toBe(
      '存储类型不匹配，当前上传会话与操作不一致，请取消后重新上传',
    );

    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();

    // 本地分片接口返回 STORAGE_TYPE_MISMATCH 时同样映射为明确中文提示
    mocks.putUploadChunk.mockRejectedValueOnce(
      new ApiError('STORAGE_TYPE_MISMATCH', '存储类型不匹配，当前操作无法执行', 409),
    );
    store.addFiles([makeFile('local-mismatch.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[2]?.status).toBe('error');
    });
    expect(store.tasks[2]?.errorMessage).toBe(
      '存储类型不匹配，当前上传会话与操作不一致，请取消后重新上传',
    );
    expect(store.tasks[2]?.storageType).toBe('LOCAL');
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
  });

  it('OSS 直传鉴权失败：不重试并展示明确中文错误，不调用上报/本地分片接口', async () => {
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const authMessage = 'OSS 鉴权失败或临时凭证已过期（HTTP 403，SecurityTokenExpired）';
    mocks.uploadOssPart.mockRejectedValue(
      new OssUploadError('auth', authMessage, {
        httpStatus: 403,
        ossCode: 'SecurityTokenExpired',
        requiresCredentialRefresh: true,
      }),
    );

    const store = useUploadStore();
    // 禁用内置续期钩子：验证无可用续期能力时鉴权错误直接上报且不重试。
    store.setOssCredentialRefreshHandler(null);
    store.addFiles([makeFile('auth-fail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(mocks.refreshUploadCredentials).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
    expect(store.tasks[0]?.errorMessage).toBe(authMessage);
    expect(store.tasks[0]?.uploadedChunks).toEqual([]);
    expect(store.tasks[0]?.progress).toBe(0);
    expect(store.tasks[0]?.storageType).toBe('OSS');
  });

  it('OSS 失败后手动重试：重新 init 对齐真实缺失分片并仅补传缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, { chunkSize: 10 });
      }
      return ossInitResponse(payload, {
        chunkSize: 10,
        uploadedChunks: [0],
        missingChunks: [1],
        status: 'resumed',
      });
    });
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      uploadAttempts += 1;
      if (uploadAttempts === 1) {
        throw new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', {
          retryable: false,
        });
      }
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('oss-manual-retry.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('oss-manual-retry.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('网络连接失败，无法上传分片到 OSS');
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.uploadOssPart.mock.calls.map((call) => call[0]?.partNumber)).toEqual([1, 2]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).toHaveBeenCalledWith(
      'session-oss-1',
      1,
      expect.objectContaining({ size: 10, checksum: chunkMd5ForSize(10) }),
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(store.tasks[0]?.resumedSkipped).toBe(1);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('OSS complete 缺片补传走 OSS 直传与上报分支，不调用本地分片接口', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async () => {
      completeCalls += 1;
      if (completeCalls === 1) {
        throw new ApiError('CHUNK_CORRUPTED', '分片数据损坏', 422, { missingChunks: [1] });
      }
      return { ...makeFileItem('oss-repair.bin', 20), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('oss-repair.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(2);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(3);
    expect(mocks.uploadOssPart.mock.calls.map((call) => call[0]?.partNumber)).toEqual([1, 2, 2]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(3);
    expect(mocks.reportUploadPart.mock.calls.map((call) => call[1])).toEqual([0, 1, 1]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('OSS 非零文件但无缺失分片：不调用直传/上报，直接进入 complete 并成功', async () => {
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { uploadedChunks: [0, 1], status: 'resumed' }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('all-uploaded.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('all-uploaded.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(store.tasks[0]?.resumedSkipped).toBe(2);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('OSS 取消：中止在途直传请求并调用 DELETE 会话，不调用本地分片/上报接口', async () => {
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    let seenSignal: AbortSignal | undefined;
    mocks.uploadOssPart.mockImplementation((input: { signal?: AbortSignal }) => {
      seenSignal = input.signal;
      return abortable(
        input.signal,
        new Promise<never>(() => {
          // 永不 resolve，等待取消
        }),
      );
    });

    const store = useUploadStore();
    store.addFiles([makeFile('oss-cancel.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('uploading');
      expect(seenSignal).toBeDefined();
    });
    await store.cancelTask(store.tasks[0]!.id);

    expect(seenSignal?.aborted).toBe(true);
    expect(mocks.cancelUpload).toHaveBeenCalledWith('session-oss-1');
    expect(store.tasks).toHaveLength(0);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
  });

  it('OSS 分片并发不超过 uploadChunkConcurrency，缺失分片只直传/上报一次', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 2, uploadChunkRetry: 2 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { uploadedChunks: [] }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('parallel.bin', 50),
      storageType: 'OSS',
    });
    const resolvers = new Map<number, () => void>();
    const started: number[] = [];
    let active = 0;
    let peak = 0;
    mocks.uploadOssPart.mockImplementation(
      (input: { partNumber: number }) =>
        new Promise((resolve) => {
          active += 1;
          peak = Math.max(peak, active);
          started.push(input.partNumber);
          resolvers.set(input.partNumber, () => {
            active -= 1;
            resolvers.delete(input.partNumber);
            resolve({ etag: etagForPart(input.partNumber), httpStatus: 200 });
          });
        }),
    );

    const store = useUploadStore();
    store.addFiles([makeFile('parallel.bin', 50)]);
    await vi.waitFor(() => {
      expect(resolvers.size).toBe(2);
    });
    expect(peak).toBe(2);
    expect([...resolvers.keys()].sort((left, right) => left - right)).toEqual([1, 2]);

    resolvers.get(1)?.();
    await vi.waitFor(() => {
      expect(resolvers.has(3)).toBe(true);
    });
    expect(peak).toBe(2);

    resolvers.get(2)?.();
    resolvers.get(3)?.();
    await vi.waitFor(() => {
      expect(resolvers.has(4)).toBe(true);
      expect(resolvers.has(5)).toBe(true);
    });
    expect(peak).toBe(2);

    resolvers.get(4)?.();
    resolvers.get(5)?.();
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(peak).toBe(2);
    expect([...started].sort((left, right) => left - right)).toEqual([1, 2, 3, 4, 5]);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(5);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(5);
    expect(
      mocks.reportUploadPart.mock.calls
        .map((call: unknown[]) => call[1] as number)
        .sort((a, b) => a - b),
    ).toEqual([0, 1, 2, 3, 4]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      uploadedChunks: [0, 1, 2, 3, 4],
      uploadedBytes: 50,
      progress: 100,
    });
  });

  it('OSS 文件并发沿用 uploadMaxFiles，等待任务在前一任务完成后启动', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadMaxFiles: 1, uploadChunkConcurrency: 2 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number; fileName: string }) =>
      ossInitResponse(payload, { sessionId: `session-${payload.fileName}` }),
    );
    let releaseFirst: (() => void) | undefined;
    mocks.uploadOssPart.mockImplementation(() => {
      if (!releaseFirst) {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ etag: etagForPart(1), httpStatus: 200 });
        });
      }
      return Promise.resolve({ etag: etagForPart(1), httpStatus: 200 });
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('done.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('并发一.bin', 10), makeFile('并发二.bin', 10)]);
    await vi.waitFor(() => {
      expect(releaseFirst).toBeDefined();
    });
    expect(store.tasks[0]?.status).toBe('uploading');
    expect(store.tasks[1]?.status).toBe('waiting');
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({ fileName: '并发一.bin' });

    releaseFirst?.();
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('success');
    });
    expect(store.tasks[0]?.status).toBe('success');
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({ fileName: '并发二.bin' });
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(2);
  });

  it('OSS 单分片指数退避重试成功，仅重试失败分片且缓存分片 MD5', async () => {
    vi.useFakeTimers();
    try {
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkConcurrency: 2, uploadChunkRetry: 2 };
      mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
        ossInitResponse(payload),
      );
      mocks.completeUpload.mockResolvedValue({
        ...makeFileItem('backoff.bin', 20),
        storageType: 'OSS',
      });
      const partCalls: Array<{ partNumber: number; at: number }> = [];
      let part2Failures = 0;
      mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
        partCalls.push({ partNumber: input.partNumber, at: Date.now() });
        if (input.partNumber === 2 && part2Failures < 2) {
          part2Failures += 1;
          throw new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', {
            retryable: true,
          });
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      });

      const store = useUploadStore();
      store.addFiles([makeFile('backoff.bin', 20)]);
      await flushFakeAsync();
      expect(partCalls).toHaveLength(2);

      await vi.advanceTimersByTimeAsync(CHUNK_RETRY_BASE_DELAY_MS);
      await flushFakeAsync();
      expect(partCalls).toHaveLength(3);

      await vi.advanceTimersByTimeAsync(CHUNK_RETRY_BASE_DELAY_MS * 2);
      await flushFakeAsync();
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('success');

      const part2Calls = partCalls.filter((call) => call.partNumber === 2);
      expect(part2Calls).toHaveLength(3);
      const firstPart2At = part2Calls[0]!.at;
      expect(part2Calls[1]!.at - firstPart2At).toBe(CHUNK_RETRY_BASE_DELAY_MS);
      expect(part2Calls[2]!.at - firstPart2At).toBe(CHUNK_RETRY_BASE_DELAY_MS * 3);
      expect(partCalls.filter((call) => call.partNumber === 1)).toHaveLength(1);
      // 分片 MD5 只计算一次/片，重试不重复计算也不重传已完成分片
      expect(mocks.computeChunkMd5).toHaveBeenCalledTimes(2);
      expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
      expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => call[1]).sort()).toEqual([
        0, 1,
      ]);
      expect(mocks.putUploadChunk).not.toHaveBeenCalled();
      expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
      expect(store.tasks[0]).toMatchObject({
        status: 'success',
        uploadedChunks: [0, 1],
        uploadedBytes: 20,
        progress: 100,
        errorMessage: '',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('OSS 分片重试耗尽进入 error，手动重试仅补传缺失且不重复上传已完成分片', async () => {
    vi.useFakeTimers();
    try {
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkConcurrency: 2, uploadChunkRetry: 2 };
      mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
      let initCall = 0;
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
        initCall += 1;
        if (initCall === 1) {
          return ossInitResponse(payload, { uploadedChunks: [] });
        }
        return ossInitResponse(payload, {
          uploadedChunks: [0],
          missingChunks: [1],
          status: 'resumed',
        });
      });
      let failPart2 = true;
      const partCalls: number[] = [];
      mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
        partCalls.push(input.partNumber);
        if (input.partNumber === 2 && failPart2) {
          throw new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', {
            retryable: true,
          });
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      });
      mocks.completeUpload.mockResolvedValue({
        ...makeFileItem('exhausted.bin', 20),
        storageType: 'OSS',
      });

      const store = useUploadStore();
      store.addFiles([makeFile('exhausted.bin', 20)]);
      await flushFakeAsync();
      expect(partCalls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(CHUNK_RETRY_BASE_DELAY_MS);
      await flushFakeAsync();
      expect(partCalls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(CHUNK_RETRY_BASE_DELAY_MS * 2);
      await flushFakeAsync(20);

      expect(store.tasks[0]?.status).toBe('error');
      expect(store.tasks[0]?.errorMessage).toBe('网络连接失败，无法上传分片到 OSS');
      expect(partCalls.filter((partNumber) => partNumber === 2)).toHaveLength(3);
      expect(partCalls.filter((partNumber) => partNumber === 1)).toHaveLength(1);
      expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
      expect(mocks.reportUploadPart.mock.calls[0]?.[1]).toBe(0);
      expect(mocks.completeUpload).not.toHaveBeenCalled();
      expect(store.tasks[0]).toMatchObject({
        uploadedChunks: [0],
        uploadedBytes: 10,
        progress: 50,
      });

      // 手动重试：重新 init 对齐服务端缺失分片，只补传分片 1
      failPart2 = false;
      store.retryTask(store.tasks[0]!.id);
      await flushFakeAsync(20);
      expect(store.tasks[0]?.status).toBe('success');
      expect(initCall).toBe(2);
      expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
      expect(partCalls.filter((partNumber) => partNumber === 1)).toHaveLength(1);
      expect(partCalls.filter((partNumber) => partNumber === 2)).toHaveLength(4);
      expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
      expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => call[1])).toEqual([0, 1]);
      expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
      expect(store.tasks[0]).toMatchObject({
        uploadedChunks: [0, 1],
        uploadedBytes: 20,
        progress: 100,
        resumedSkipped: 1,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('OSS 暂停中止在途直传且不取消会话；继续重新 init 对齐并仅补传缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 2 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, { uploadedChunks: [], missingChunks: [0, 1, 2] });
      }
      return ossInitResponse(payload, {
        uploadedChunks: [0],
        missingChunks: [1, 2],
        status: 'resumed',
      });
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('pause-oss.bin', 30),
      storageType: 'OSS',
    });
    const partNumbers: number[] = [];
    let hangingSignal: AbortSignal | undefined;
    let hangStarted = false;
    mocks.uploadOssPart.mockImplementation(
      (input: { partNumber: number; signal?: AbortSignal }) => {
        partNumbers.push(input.partNumber);
        if (input.partNumber === 2 && !hangStarted) {
          hangStarted = true;
          hangingSignal = input.signal;
          return abortable(input.signal, new Promise<never>(() => {}));
        }
        return Promise.resolve({ etag: etagForPart(input.partNumber), httpStatus: 200 });
      },
    );

    const store = useUploadStore();
    store.addFiles([makeFile('pause-oss.bin', 30)]);
    await vi.waitFor(() => {
      expect(hangStarted).toBe(true);
    });
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);

    store.pauseTask(store.tasks[0]!.id);
    expect(store.tasks[0]?.status).toBe('paused');
    expect(hangingSignal?.aborted).toBe(true);
    expect(store.tasks[0]?.sessionId).toBe('session-oss-1');
    expect(store.tasks[0]?.ossSession).not.toBeNull();
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.uploadedBytes).toBe(10);
    expect(store.tasks[0]?.progress).toBeCloseTo(33.33, 2);
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(initCall).toBe(1);

    store.resumeTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(initCall).toBe(2);
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    // 分片 0 只上传一次；暂停中止的分片 1 在继续后补传，随后上传分片 2
    expect(partNumbers).toEqual([1, 2, 2, 3]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(3);
    expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => call[1])).toEqual([0, 1, 2]);
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      uploadedChunks: [0, 1, 2],
      uploadedBytes: 30,
      progress: 100,
      resumedSkipped: 1,
    });
  });

  it('OSS 继续后立即暂停（init 在途）中止 init 并保持 paused，不调度分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    let initCall = 0;
    const initSignals: AbortSignal[] = [];
    mocks.initUpload.mockImplementation(
      (payload: { totalSize: number }, options?: { signal?: AbortSignal }) => {
        initCall += 1;
        if (options?.signal) {
          initSignals.push(options.signal);
        }
        if (initCall === 1) {
          return Promise.resolve(ossInitResponse(payload));
        }
        if (initCall === 2) {
          return abortable(
            options?.signal,
            new Promise<never>(() => {
              // 等待暂停中止
            }),
          );
        }
        return Promise.resolve(
          ossInitResponse(payload, {
            uploadedChunks: [0],
            missingChunks: [1],
            status: 'resumed',
          }),
        );
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('pause-init.bin', 20),
      storageType: 'OSS',
    });
    const partCalls: number[] = [];
    let firstSignal: AbortSignal | undefined;
    mocks.uploadOssPart.mockImplementation(
      (input: { partNumber: number; signal?: AbortSignal }) => {
        partCalls.push(input.partNumber);
        if (partCalls.length === 1) {
          firstSignal = input.signal;
          return abortable(input.signal, new Promise<never>(() => {}));
        }
        return Promise.resolve({ etag: etagForPart(input.partNumber), httpStatus: 200 });
      },
    );

    const store = useUploadStore();
    store.addFiles([makeFile('pause-init.bin', 20)]);
    await vi.waitFor(() => {
      expect(firstSignal).toBeDefined();
    });
    store.pauseTask(store.tasks[0]!.id);
    expect(firstSignal?.aborted).toBe(true);
    expect(store.tasks[0]?.status).toBe('paused');

    store.resumeTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(initCall).toBe(2);
    });
    // resume 后 init 在途时状态仍为 waiting，此时再次暂停应中止 init 且不启动分片
    expect(store.tasks[0]?.status).toBe('waiting');
    store.pauseTask(store.tasks[0]!.id);
    expect(initSignals[1]?.aborted).toBe(true);
    expect(store.tasks[0]?.status).toBe('paused');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(partCalls).toEqual([1]);
    expect(store.tasks[0]?.sessionId).toBe('session-oss-1');

    store.resumeTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(initCall).toBe(3);
    expect(partCalls).toEqual([1, 2]);
    expect(store.tasks[0]).toMatchObject({
      uploadedChunks: [0, 1],
      progress: 100,
      resumedSkipped: 1,
    });
  });

  it('OSS 取消中止全部在途请求并调用 DELETE（204）清理本地任务', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 2 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const signals: AbortSignal[] = [];
    mocks.uploadOssPart.mockImplementation((input: { signal?: AbortSignal }) => {
      if (input.signal) {
        signals.push(input.signal);
      }
      return abortable(input.signal, new Promise<never>(() => {}));
    });
    mocks.cancelUpload.mockResolvedValue(undefined); // 模拟 DELETE 204 无响应体

    const store = useUploadStore();
    store.addFiles([makeFile('cancel-all.bin', 30)]);
    await vi.waitFor(() => {
      expect(signals).toHaveLength(2);
    });
    await store.cancelTask(store.tasks[0]!.id);

    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(mocks.cancelUpload).toHaveBeenCalledWith('session-oss-1');
    expect(store.tasks).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
  });

  it('OSS 取消接口失败不阻塞本地清理，等待任务继续启动', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadMaxFiles: 1, uploadChunkConcurrency: 1 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number; fileName: string }) =>
      ossInitResponse(payload, {
        sessionId: payload.fileName === 'failing.bin' ? 'session-cancel-fail' : 'session-next',
      }),
    );
    mocks.cancelUpload.mockRejectedValue(new ApiError('NETWORK_ERROR', '网络异常', undefined));
    let firstSignal: AbortSignal | undefined;
    let uploadCall = 0;
    mocks.uploadOssPart.mockImplementation(
      (input: { partNumber: number; signal?: AbortSignal }) => {
        uploadCall += 1;
        if (uploadCall === 1) {
          firstSignal = input.signal;
          return abortable(input.signal, new Promise<never>(() => {}));
        }
        return Promise.resolve({ etag: etagForPart(input.partNumber), httpStatus: 200 });
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('next.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('failing.bin', 10), makeFile('next.bin', 10)]);
    await vi.waitFor(() => {
      expect(firstSignal).toBeDefined();
    });
    expect(store.tasks[1]?.status).toBe('waiting');

    await expect(store.cancelTask(store.tasks[0]!.id)).resolves.toBeUndefined();
    expect(firstSignal?.aborted).toBe(true);
    expect(mocks.cancelUpload).toHaveBeenCalledWith('session-cancel-fail');
    expect(store.tasks).toHaveLength(1);

    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(store.tasks[0]?.sessionId).toBe('session-next');
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-next',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('OSS 进度按成功分片字节数实时计算并节流写入，最后一片大小正确', async () => {
    vi.useFakeTimers();
    try {
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkConcurrency: 3, uploadChunkRetry: 2 };
      mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
        ossInitResponse(payload),
      );
      mocks.completeUpload.mockResolvedValue({
        ...makeFileItem('throttle.bin', 25),
        storageType: 'OSS',
      });
      const resolvers = new Map<number, () => void>();
      const blobSizes = new Map<number, number>();
      mocks.uploadOssPart.mockImplementation(
        (input: { partNumber: number; data: Blob }) =>
          new Promise((resolve) => {
            blobSizes.set(input.partNumber, input.data.size);
            resolvers.set(input.partNumber, () =>
              resolve({ etag: etagForPart(input.partNumber), httpStatus: 200 }),
            );
          }),
      );

      const store = useUploadStore();
      store.addFiles([makeFile('throttle.bin', 25)]);
      await flushFakeAsync();
      expect(resolvers.size).toBe(3);
      expect(blobSizes.get(1)).toBe(10);
      expect(blobSizes.get(2)).toBe(10);
      expect(blobSizes.get(3)).toBe(5);

      const resolvePart = async (partNumber: number): Promise<void> => {
        const resolve = resolvers.get(partNumber);
        expect(resolve).toBeDefined();
        resolvers.delete(partNumber);
        resolve?.();
        await flushFakeAsync();
      };

      await resolvePart(1);
      expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
      expect(store.tasks[0]?.uploadedBytes).toBe(0);
      expect(store.tasks[0]?.progress).toBe(0);
      await vi.advanceTimersByTimeAsync(UPLOAD_PROGRESS_THROTTLE_MS);
      expect(store.tasks[0]?.uploadedBytes).toBe(10);
      expect(store.tasks[0]?.progress).toBe(40);

      await resolvePart(2);
      expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
      expect(store.tasks[0]?.uploadedBytes).toBe(10);
      expect(store.tasks[0]?.progress).toBe(40);
      await vi.advanceTimersByTimeAsync(UPLOAD_PROGRESS_THROTTLE_MS);
      expect(store.tasks[0]?.uploadedBytes).toBe(20);
      expect(store.tasks[0]?.progress).toBe(80);

      await resolvePart(3);
      expect(store.tasks[0]?.status).toBe('success');
      expect(store.tasks[0]?.uploadedBytes).toBe(25);
      expect(store.tasks[0]?.progress).toBe(100);
      expect(mocks.reportUploadPart).toHaveBeenCalledTimes(3);
      expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('OSS 边界：整分片倍数与中文/特殊文件名保持原文件名并正确分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    const fileName = '项目 报告（最终版） #1 100% & 空格.pdf';
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const dataSizes: number[] = [];
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number; data: Blob }) => {
      dataSizes.push(input.data.size);
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem(fileName, 30),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    const result = store.addFiles([makeFile(fileName, 30)]);
    expect(result.rejected).toEqual([]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledWith(
      expect.objectContaining({ fileName, totalSize: 30 }),
      expect.anything(),
    );
    expect(dataSizes).toEqual([10, 10, 10]);
    expect(
      mocks.uploadOssPart.mock.calls.map(
        (call: unknown[]) => (call[0] as { partNumber: number }).partNumber,
      ),
    ).toEqual([1, 2, 3]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(3);
    expect(
      mocks.reportUploadPart.mock.calls.map(
        (call: unknown[]) => (call[2] as { size: number }).size,
      ),
    ).toEqual([10, 10, 10]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      fileName,
      size: 30,
      totalChunks: 3,
      uploadedChunks: [0, 1, 2],
      uploadedBytes: 30,
      progress: 100,
      finalName: fileName,
    });
  });

  it('OSS 仅调度缺失分片：过滤已上传、重复与越界索引，不重复上传', async () => {
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, {
        uploadedChunks: [0],
        missingChunks: [0, 1, 1, 2, 2, 99, -1],
      }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('dedupe.bin', 30),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('dedupe.bin', 30)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(
      mocks.uploadOssPart.mock.calls
        .map((call: unknown[]) => (call[0] as { partNumber: number }).partNumber)
        .sort((left, right) => left - right),
    ).toEqual([2, 3]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
    expect(
      mocks.reportUploadPart.mock.calls
        .map((call: unknown[]) => call[1] as number)
        .sort((left, right) => left - right),
    ).toEqual([1, 2]);
    expect(store.tasks[0]).toMatchObject({
      uploadedChunks: [0, 1, 2],
      progress: 100,
      resumedSkipped: 1,
    });
  });

  it('超限文件前置拒绝：不计算哈希，不调用 init、直传或本地分片接口', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, maxFileSize: 20 };
    const store = useUploadStore();
    const result = store.addFiles([makeFile('超限 文件.bin', 21)]);
    expect(result.addedIds).toEqual([]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.fileName).toBe('超限 文件.bin');
    expect(result.rejected[0]?.reason).toContain('超过限制');
    expect(store.tasks).toHaveLength(0);
    await Promise.resolve();
    expect(mocks.computeFileFingerprint).not.toHaveBeenCalled();
    expect(mocks.initUpload).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
  });

  it('OSS 4xx 参数错误不重试并直接进入 error，不调用上报/complete', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 3 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const message = 'OSS 分片上传失败（HTTP 400，InvalidArgument）';
    mocks.uploadOssPart.mockRejectedValue(
      new OssUploadError('oss', message, {
        httpStatus: 400,
        ossCode: 'InvalidArgument',
        retryable: false,
      }),
    );

    const store = useUploadStore();
    store.addFiles([makeFile('bad-arg.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]?.errorMessage).toBe(message);
    expect(store.tasks[0]?.uploadedChunks).toEqual([]);
    expect(store.tasks[0]?.progress).toBe(0);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('OSS 鉴权 403 交由续期钩子刷新后重试当前分片，使用新凭证且不消耗重试次数', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 0 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const refreshed: UploadOssCredentials = {
      ...TEMP_CREDENTIALS,
      accessKeyId: 'STS.refreshed-upload-key-id',
      accessKeySecret: 'refreshed-upload-secret',
      securityToken: 'refreshed-upload-token',
      expiration: '2026-12-24T16:00:00.000Z',
    };
    const authMessage = 'OSS 鉴权失败或临时凭证已过期（HTTP 403，SecurityTokenExpired）';
    const reasons: string[] = [];
    let hookCalls = 0;
    const handler: OssCredentialRefreshHandler = vi.fn(
      async (_task: UploadTask, context: { reason: 'before-upload' | 'auth-error' }) => {
        reasons.push(context.reason);
        hookCalls += 1;
        if (context.reason === 'before-upload' && hookCalls === 1) {
          return { ...TEMP_CREDENTIALS };
        }
        return { ...refreshed };
      },
    );
    let attempts = 0;
    mocks.uploadOssPart.mockImplementation(async (input: { credentials: UploadOssCredentials }) => {
      attempts += 1;
      if (attempts === 1) {
        expect(input.credentials).toEqual(TEMP_CREDENTIALS);
        throw new OssUploadError('auth', authMessage, {
          httpStatus: 403,
          ossCode: 'SecurityTokenExpired',
          retryable: false,
          requiresCredentialRefresh: true,
        });
      }
      expect(input.credentials).toEqual(refreshed);
      return { etag: etagForPart(1), httpStatus: 200 };
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('refresh.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.setOssCredentialRefreshHandler(handler);
    store.addFiles([makeFile('refresh.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(reasons).toEqual(['before-upload', 'auth-error', 'before-upload']);
    expect(handler).toHaveBeenCalledTimes(3);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(refreshed);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('OSS 鉴权错误经续期后仍失败时最多重试一次，不无限重试', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 3 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const authMessage = 'OSS 鉴权失败或临时凭证已过期（HTTP 403，SecurityTokenExpired）';
    mocks.uploadOssPart.mockRejectedValue(
      new OssUploadError('auth', authMessage, {
        httpStatus: 403,
        ossCode: 'SecurityTokenExpired',
        retryable: false,
        requiresCredentialRefresh: true,
      }),
    );
    let handlerCalls = 0;
    const handler: OssCredentialRefreshHandler = vi.fn(async () => {
      handlerCalls += 1;
      return { ...TEMP_CREDENTIALS, securityToken: `refreshed-token-${handlerCalls}` };
    });

    const store = useUploadStore();
    store.setOssCredentialRefreshHandler(handler);
    store.addFiles([makeFile('auth-still-fail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(handlerCalls).toBe(3);
    expect(store.tasks[0]?.errorMessage).toBe(authMessage);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('分片上传前检查有效期：短有效期并发分片共享一次续期，仅更新凭证且不改会话关键信息', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 3, uploadChunkRetry: 0 };
    const shortCredentials = shortLivedOssCredentials(60_000);
    const refreshed = refreshedOssCredentials();
    const sessionExpiresAt = '2026-12-24T12:00:00.000Z';
    const responseExpiresAt = '2027-01-01T00:00:00.000Z';
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, {
        chunkSize: 10,
        credentials: shortCredentials,
        expiresAt: sessionExpiresAt,
      }),
    );
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    const refreshDeferred = deferred<UploadCredentialsResponse>();
    mocks.refreshUploadCredentials.mockReturnValue(refreshDeferred.promise);
    const seenCredentials: UploadOssCredentials[] = [];
    mocks.uploadOssPart.mockImplementation(
      async (input: { partNumber: number; credentials: UploadOssCredentials }) => {
        seenCredentials.push(input.credentials);
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('long-refresh.bin', 30),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('long-refresh.bin', 30)]);
    await vi.waitFor(() => {
      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    });
    // 等待并发分片都进入续期等待；续期完成前不应发起直传或计算分片 MD5。
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();

    refreshDeferred.resolve(
      ossCredentialsResponse({ credentials: refreshed, expiresAt: responseExpiresAt }),
    );
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(3);
    expect(seenCredentials).toEqual([refreshed, refreshed, refreshed]);
    const task = store.tasks[0];
    expect(task?.sessionId).toBe('session-oss-1');
    expect(task?.sessionExpiresAt).toBe(sessionExpiresAt);
    expect(task?.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: OSS_UPLOAD_ID,
      objectKey: OSS_OBJECT_KEY,
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: refreshed,
    });
    expect(task?.uploadedChunks).toEqual([0, 1, 2]);
    expect(task?.progress).toBe(100);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(3);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
  });

  it('OSS 鉴权 403：默认续期后重试当前分片成功，不重复刷新', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 0 };
    const refreshed = refreshedOssCredentials();
    const sessionExpiresAt = '2026-12-24T12:00:00.000Z';
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10, expiresAt: sessionExpiresAt }),
    );
    mocks.refreshUploadCredentials.mockResolvedValue(
      ossCredentialsResponse({ credentials: refreshed, expiresAt: sessionExpiresAt }),
    );
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(
      async (input: { partNumber: number; credentials: UploadOssCredentials }) => {
        uploadAttempts += 1;
        if (uploadAttempts === 1) {
          expect(input.credentials).toEqual(TEMP_CREDENTIALS);
          throw ossAuthError();
        }
        expect(input.credentials).toEqual(refreshed);
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('refresh-default.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-default.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: OSS_UPLOAD_ID,
      objectKey: OSS_OBJECT_KEY,
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: refreshed,
    });
    expect(store.tasks[0]?.sessionId).toBe('session-oss-1');
    expect(store.tasks[0]?.sessionExpiresAt).toBe(sessionExpiresAt);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('并发分片同时收到 403：共享同一次续期后重试当前分片成功，不重复刷新', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 2, uploadChunkRetry: 0 };
    const refreshed = refreshedOssCredentials();
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10 }),
    );
    const refreshDeferred = deferred<UploadCredentialsResponse>();
    mocks.refreshUploadCredentials.mockReturnValue(refreshDeferred.promise);
    const seenCredentials: UploadOssCredentials[] = [];
    mocks.uploadOssPart.mockImplementation(
      async (input: { partNumber: number; credentials: UploadOssCredentials }) => {
        seenCredentials.push(input.credentials);
        if (input.credentials.securityToken === TEMP_CREDENTIALS.securityToken) {
          throw ossAuthError();
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('concurrent-403.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('concurrent-403.bin', 20)]);
    await vi.waitFor(() => {
      expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);

    refreshDeferred.resolve(ossCredentialsResponse({ credentials: refreshed }));
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(4);
    expect(seenCredentials).toHaveLength(4);
    expect(seenCredentials.slice(0, 2)).toEqual([TEMP_CREDENTIALS, TEMP_CREDENTIALS]);
    expect(seenCredentials.slice(2)).toEqual([refreshed, refreshed]);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(refreshed);
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
  });

  it('续期失败保留已完成分片并保持任务可重试，重试仅补传缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    const refreshed = refreshedOssCredentials();
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      if (initCalls === 1) {
        return ossInitResponse(payload, { chunkSize: 10 });
      }
      return ossInitResponse(payload, {
        chunkSize: 10,
        uploadedChunks: [0],
        missingChunks: [1],
        status: 'resumed',
        credentials: refreshed,
      });
    });
    mocks.refreshUploadCredentials.mockRejectedValue(
      new ApiError('OSS_STS_FAILED', '获取 OSS 临时凭证失败，请稍后重试', 502),
    );
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(
      async (input: { partNumber: number; credentials: UploadOssCredentials }) => {
        uploadAttempts += 1;
        if (uploadAttempts === 2) {
          expect(input.credentials).toEqual(TEMP_CREDENTIALS);
          throw ossAuthError();
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('refresh-fail-retry.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-fail-retry.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.progress).toBe(50);
    expect(store.tasks[0]?.errorMessage).toBe('获取 OSS 临时凭证失败，请稍后重试');
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(TEMP_CREDENTIALS);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(mocks.completeUpload).not.toHaveBeenCalled();

    const taskId = store.tasks[0]!.id;
    store.retryTask(taskId);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart.mock.calls.map((call) => call[0]?.partNumber)).toEqual([1, 2, 2]);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('分片前续期失败：不发起直传，任务提示续期错误且重试可恢复', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    const shortCredentials = shortLivedOssCredentials(60_000);
    const freshCredentials = refreshedOssCredentials();
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      return ossInitResponse(payload, {
        chunkSize: 10,
        credentials: initCalls === 1 ? shortCredentials : freshCredentials,
      });
    });
    mocks.refreshUploadCredentials.mockRejectedValueOnce(
      new ApiError('OSS_STS_FAILED', '获取 OSS 临时凭证失败，请稍后重试', 502),
    );
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('pre-upload-refresh-fail.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('pre-upload-refresh-fail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
    expect(store.tasks[0]?.errorMessage).toBe('获取 OSS 临时凭证失败，请稍后重试');
    expect(store.tasks[0]?.uploadedChunks).toEqual([]);
    expect(store.tasks[0]?.progress).toBe(0);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(shortCredentials);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart.mock.calls[0]?.[0]?.credentials).toEqual(freshCredentials);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(freshCredentials);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('续期返回 SESSION_EXPIRED：任务提示会话过期并可重试重新 init 恢复', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 0 };
    const refreshed = refreshedOssCredentials();
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      if (initCalls === 1) {
        return ossInitResponse(payload, { chunkSize: 10, expiresAt: '2026-12-24T12:00:00.000Z' });
      }
      return ossInitResponse(payload, {
        chunkSize: 10,
        sessionId: 'session-oss-new',
        uploadId: 'upload-id-oss-new',
        objectKey: 'dev/files/session-oss-new/object-new.bin',
        credentials: refreshed,
        expiresAt: '2026-12-25T12:00:00.000Z',
      });
    });
    mocks.refreshUploadCredentials.mockRejectedValue(
      new ApiError('SESSION_EXPIRED', '上传会话已过期，请重新上传', 410),
    );
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(
      async (input: { partNumber: number; credentials: UploadOssCredentials }) => {
        uploadAttempts += 1;
        if (uploadAttempts === 1) {
          throw ossAuthError();
        }
        expect(input.credentials).toEqual(refreshed);
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('refresh-expired.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-expired.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('上传会话已过期，请点击重试');
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.sessionId).toBe('session-oss-new');
    expect(store.tasks[0]?.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: 'upload-id-oss-new',
      objectKey: 'dev/files/session-oss-new/object-new.bin',
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: refreshed,
    });
    expect(store.tasks[0]?.sessionExpiresAt).toBe('2026-12-25T12:00:00.000Z');
  });

  it('续期接口返回 404 NOT_FOUND 时按 SESSION_EXPIRED 提示并保留已上传分片状态', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10 }),
    );
    mocks.refreshUploadCredentials.mockRejectedValue(
      new ApiError('NOT_FOUND', '上传会话不存在', 404),
    );
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      uploadAttempts += 1;
      if (uploadAttempts === 2) {
        throw ossAuthError();
      }
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-not-found.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('上传会话已过期，请点击重试');
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.progress).toBe(50);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('续期错误映射：STORAGE_NOT_CONFIGURED 与 STORAGE_TYPE_MISMATCH 展示明确中文提示', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 0 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10 }),
    );
    mocks.uploadOssPart.mockRejectedValue(ossAuthError());
    mocks.refreshUploadCredentials
      .mockRejectedValueOnce(new ApiError('STORAGE_NOT_CONFIGURED', '服务端原始错误', 503))
      .mockRejectedValueOnce(new ApiError('STORAGE_TYPE_MISMATCH', '服务端原始错误', 409));

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-not-configured.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe(
      'OSS 存储暂不可用，请联系超级管理员切换存储方式或补全配置',
    );

    store.addFiles([makeFile('refresh-mismatch.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('error');
    });
    expect(store.tasks[1]?.errorMessage).toBe(
      '存储类型不匹配，当前上传会话与操作不一致，请取消后重新上传',
    );

    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(2);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('续期响应与会话不一致（uploadId/objectKey 变化）时失败且不覆盖会话信息', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 0 };
    const sessionExpiresAt = '2026-12-24T12:00:00.000Z';
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10, expiresAt: sessionExpiresAt }),
    );
    mocks.uploadOssPart.mockRejectedValue(ossAuthError());
    mocks.refreshUploadCredentials.mockResolvedValue(
      ossCredentialsResponse({
        uploadId: 'upload-id-changed',
        objectKey: 'dev/files/other/object.bin',
        expiresAt: '2027-01-01T00:00:00.000Z',
      }),
    );

    const store = useUploadStore();
    store.addFiles([makeFile('refresh-mismatch-response.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('OSS 临时凭证续期响应与会话不一致，请重试');
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
    expect(store.tasks[0]?.sessionId).toBe('session-oss-1');
    expect(store.tasks[0]?.sessionExpiresAt).toBe(sessionExpiresAt);
    expect(store.tasks[0]?.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: OSS_UPLOAD_ID,
      objectKey: OSS_OBJECT_KEY,
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: TEMP_CREDENTIALS,
    });
  });

  it('OSS 鉴权 403 默认续期后仍失败时最多重试一次，不无限刷新', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkRetry: 3 };
    const refreshed = refreshedOssCredentials();
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10 }),
    );
    mocks.refreshUploadCredentials.mockResolvedValue(
      ossCredentialsResponse({ credentials: refreshed }),
    );
    mocks.uploadOssPart.mockRejectedValue(ossAuthError());

    const store = useUploadStore();
    store.addFiles([makeFile('auth-still-fail-default.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]?.errorMessage).toBe(AUTH_ERROR_MESSAGE);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(refreshed);
    expect(store.tasks[0]?.uploadedChunks).toEqual([]);
    expect(store.tasks[0]?.progress).toBe(0);
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('续期期间快速暂停后继续：晚到旧凭证不覆盖新会话，继续后按新凭证完成', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    const shortCredentials = shortLivedOssCredentials(60_000);
    const lateCredentials = refreshedOssCredentials({ securityToken: 'late-old-run-token' });
    const newSessionCredentials = refreshedOssCredentials({
      accessKeyId: 'STS.resumed-session-access-key-id',
      securityToken: 'resumed-session-security-token',
    });
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      return ossInitResponse(payload, {
        chunkSize: 10,
        credentials: initCalls === 1 ? shortCredentials : newSessionCredentials,
        status: initCalls === 1 ? 'created' : 'resumed',
      });
    });
    const refreshDeferred = deferred<UploadCredentialsResponse>();
    mocks.refreshUploadCredentials.mockReturnValue(refreshDeferred.promise);
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('resume-race-refresh.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('resume-race-refresh.bin', 10)]);
    await vi.waitFor(() => {
      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    });
    const taskId = store.tasks[0]!.id;
    store.pauseTask(taskId);
    expect(store.tasks[0]?.status).toBe('paused');
    store.resumeTask(taskId);
    expect(store.tasks[0]?.status).toBe('waiting');

    // 旧运行在暂停时已中止；晚到响应不得覆盖新状态或新会话凭证。
    refreshDeferred.resolve(ossCredentialsResponse({ credentials: lateCredentials }));
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart.mock.calls[0]?.[0]?.credentials).toEqual(newSessionCredentials);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(newSessionCredentials);
    expect(store.tasks[0]?.errorMessage).toBe('');
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('续期期间暂停：晚到凭证不覆盖暂停状态，恢复后使用新会话凭证继续', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    const shortCredentials = shortLivedOssCredentials(60_000);
    const lateCredentials = refreshedOssCredentials({ securityToken: 'late-refresh-token' });
    const newSessionCredentials = refreshedOssCredentials({
      accessKeyId: 'STS.new-session-access-key-id',
      securityToken: 'new-session-security-token',
    });
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      return ossInitResponse(payload, {
        chunkSize: 10,
        credentials: initCalls === 1 ? shortCredentials : newSessionCredentials,
        status: initCalls === 1 ? 'created' : 'resumed',
      });
    });
    const refreshDeferred = deferred<UploadCredentialsResponse>();
    mocks.refreshUploadCredentials.mockReturnValue(refreshDeferred.promise);
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('pause-refresh.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('pause-refresh.bin', 10)]);
    await vi.waitFor(() => {
      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    });
    const taskId = store.tasks[0]!.id;
    store.pauseTask(taskId);
    expect(store.tasks[0]?.status).toBe('paused');
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(shortCredentials);

    refreshDeferred.resolve(ossCredentialsResponse({ credentials: lateCredentials }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.tasks[0]?.status).toBe('paused');
    expect(store.tasks[0]?.errorMessage).toBe('');
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(shortCredentials);
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();

    store.resumeTask(taskId);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart.mock.calls[0]?.[0]?.credentials).toEqual(newSessionCredentials);
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(newSessionCredentials);
    expect(store.tasks[0]?.progress).toBe(100);
  });

  it('续期期间取消：任务被移除且晚到凭证不写回，仍调用取消接口', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    const shortCredentials = shortLivedOssCredentials(60_000);
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, { chunkSize: 10, credentials: shortCredentials }),
    );
    const refreshDeferred = deferred<UploadCredentialsResponse>();
    mocks.refreshUploadCredentials.mockReturnValue(refreshDeferred.promise);
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));

    const store = useUploadStore();
    store.addFiles([makeFile('cancel-refresh.bin', 10)]);
    await vi.waitFor(() => {
      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    });
    const taskRef = store.tasks[0]!;
    await store.cancelTask(taskRef.id);
    expect(store.tasks).toHaveLength(0);
    expect(mocks.cancelUpload).toHaveBeenCalledWith('session-oss-1');
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();

    refreshDeferred.resolve(ossCredentialsResponse({ credentials: refreshedOssCredentials() }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.tasks).toHaveLength(0);
    expect(taskRef.ossSession?.credentials).toEqual(shortCredentials);
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();
  });

  it('续期得到的临时凭证仅保存在内存任务状态，不写入 localStorage/sessionStorage', async () => {
    const setItem = vi.fn();
    const removeItem = vi.fn();
    const storage = {
      setItem,
      removeItem,
      getItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(),
      length: 0,
    } as unknown as Storage;
    const previousLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const previousSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    try {
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkRetry: 0 };
      const shortCredentials = shortLivedOssCredentials(60_000);
      const refreshed = refreshedOssCredentials();
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
        ossInitResponse(payload, { chunkSize: 10, credentials: shortCredentials }),
      );
      mocks.refreshUploadCredentials.mockResolvedValue(
        ossCredentialsResponse({ credentials: refreshed }),
      );
      mocks.completeUpload.mockResolvedValue({
        ...makeFileItem('memory-only-credentials.bin', 10),
        storageType: 'OSS',
      });

      const store = useUploadStore();
      store.addFiles([makeFile('memory-only-credentials.bin', 10)]);
      await vi.waitFor(() => {
        expect(store.tasks[0]?.status).toBe('success');
      });

      expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
      expect(store.tasks[0]?.ossSession?.credentials).toEqual(refreshed);
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    } finally {
      if (previousLocal) {
        Object.defineProperty(globalThis, 'localStorage', previousLocal);
      } else {
        Reflect.deleteProperty(globalThis, 'localStorage');
      }
      if (previousSession) {
        Object.defineProperty(globalThis, 'sessionStorage', previousSession);
      } else {
        Reflect.deleteProperty(globalThis, 'sessionStorage');
      }
    }
  });

  it('OSS 刷新/重开浏览器后重选同一文件：重新计算指纹并仅补传服务端缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, {
        uploadedChunks: [0, 2],
        missingChunks: [1],
        status: 'resumed',
      }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('resume-refresh.bin', 30),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    // 模拟刷新页面/重开浏览器：内存任务列表为空，仅服务端保留 ACTIVE OSS 会话。
    expect(store.tasks).toHaveLength(0);
    const file = makeFile('resume-refresh.bin', 30, 1700000123456);
    const result = store.addFiles([file]);
    expect(result.addedIds).toHaveLength(1);
    expect(result.rejected).toEqual([]);

    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.computeFileFingerprint).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ signal: expect.anything(), onProgress: expect.any(Function) }),
    );
    expect(mocks.initUpload).toHaveBeenCalledWith(
      {
        fileName: 'resume-refresh.bin',
        totalSize: 30,
        fingerprint: FINGERPRINT,
        fileHash: FILE_HASH,
        fileCrc64: FILE_CRC64,
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
    // 仅补传服务端返回的缺失分片 1（partNumber=2），已完成分片 0/2 不重复直传。
    expect(mocks.computeChunkMd5).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    const uploadInput = mocks.uploadOssPart.mock.calls[0]?.[0] as {
      bucket: string;
      customDomain: string;
      objectKey: string;
      uploadId: string;
      partNumber: number;
      credentials: UploadOssCredentials;
      data: Blob;
    };
    expect(uploadInput).toMatchObject({
      bucket: OSS_BUCKET,
      customDomain: OSS_CUSTOM_DOMAIN,
      objectKey: OSS_OBJECT_KEY,
      uploadId: OSS_UPLOAD_ID,
      partNumber: 2,
      credentials: TEMP_CREDENTIALS,
    });
    expect(uploadInput.data.size).toBe(10);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).toHaveBeenCalledWith(
      'session-oss-1',
      1,
      expect.objectContaining({
        size: 10,
        checksum: chunkMd5ForSize(10),
        etag: etagForPart(2),
      }),
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(store.tasks[0]).toMatchObject({
      fileCrc64: FILE_CRC64,
      sessionId: 'session-oss-1',
      storageType: 'OSS',
      ossSession: {
        bucket: OSS_BUCKET,
        uploadId: OSS_UPLOAD_ID,
        objectKey: OSS_OBJECT_KEY,
        customDomain: OSS_CUSTOM_DOMAIN,
        credentials: TEMP_CREDENTIALS,
      },
      uploadedChunks: [0, 1, 2],
      uploadedBytes: 30,
      progress: 100,
      resumedSkipped: 2,
      resumeNotice: null,
      pendingReportChunks: [],
    });
  });

  it('文件内容变化（同名同大小同修改时间）不误续传：重新哈希并创建新会话', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    const originalHash = {
      fileHash: '1'.repeat(64),
      fingerprint: '2'.repeat(64),
      fileCrc64: '1111111111111111111',
    };
    const changedHash = {
      fileHash: '3'.repeat(64),
      fingerprint: '4'.repeat(64),
      fileCrc64: '2222222222222222222',
    };
    mocks.computeFileFingerprint
      .mockResolvedValueOnce(originalHash)
      .mockResolvedValueOnce(changedHash);
    const newCredentials = refreshedOssCredentials();
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-changed-old',
          uploadId: 'upload-changed-old',
          objectKey: 'dev/files/session-changed-old/old.bin',
        });
      }
      return ossInitResponse(payload, {
        sessionId: 'session-changed-new',
        uploadId: 'upload-changed-new',
        objectKey: 'dev/files/session-changed-new/new.bin',
        credentials: newCredentials,
      });
    });
    let firstUploadAttempted = false;
    mocks.uploadOssPart.mockImplementation(
      async (input: {
        partNumber: number;
        uploadId: string;
        objectKey: string;
        credentials: UploadOssCredentials;
      }) => {
        if (input.uploadId === 'upload-changed-old') {
          firstUploadAttempted = true;
          throw new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', {
            retryable: false,
          });
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('same-name.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    const lastModified = 1700000000000;
    const originalFile = new File(['A'.repeat(20)], 'same-name.bin', { lastModified });
    store.addFiles([originalFile]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(firstUploadAttempted).toBe(true);
    expect(mocks.initUpload.mock.calls[0]?.[0]).toMatchObject({
      fileName: 'same-name.bin',
      totalSize: 20,
      fingerprint: originalHash.fingerprint,
      fileHash: originalHash.fileHash,
      fileCrc64: originalHash.fileCrc64,
    });
    expect(store.tasks[0]?.ossSession?.uploadId).toBe('upload-changed-old');

    const changedFile = new File(['B'.repeat(20)], 'same-name.bin', { lastModified });
    const second = store.addFiles([changedFile]);
    expect(second.addedIds).toHaveLength(1);
    expect(second.rejected).toEqual([]);

    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(2);
    expect(mocks.computeFileFingerprint.mock.calls[1]?.[0]).toBe(changedFile);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toEqual({
      fileName: 'same-name.bin',
      totalSize: 20,
      fingerprint: changedHash.fingerprint,
      fileHash: changedHash.fileHash,
      fileCrc64: changedHash.fileCrc64,
    });
    const newTaskUploads = mocks.uploadOssPart.mock.calls.slice(1).map(
      (call: unknown[]) =>
        call[0] as {
          partNumber: number;
          uploadId: string;
          objectKey: string;
          credentials: UploadOssCredentials;
        },
    );
    expect(newTaskUploads.map((input) => input.partNumber)).toEqual([1, 2]);
    for (const input of newTaskUploads) {
      expect(input.uploadId).toBe('upload-changed-new');
      expect(input.objectKey).toBe('dev/files/session-changed-new/new.bin');
      expect(input.credentials).toEqual(newCredentials);
    }
    expect(store.tasks[1]).toMatchObject({
      fingerprint: changedHash.fingerprint,
      fileHash: changedHash.fileHash,
      fileCrc64: changedHash.fileCrc64,
      sessionId: 'session-changed-new',
      storageType: 'OSS',
      uploadedChunks: [0, 1],
      resumedSkipped: 0,
      progress: 100,
    });
  });

  it('跨存储类型续传：目标为 OSS 但 init 返回旧本地会话时继续本地并提示', async () => {
    const storageStore = useStorageStore();
    storageStore.target = { mode: 'OSS' };
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      initResponse(payload, {
        sessionId: 'local-session-old',
        uploadedChunks: [0],
        status: 'resumed',
      }),
    );
    const complete = deferred<FileItem>();
    mocks.completeUpload.mockImplementation(() => complete.promise);

    const store = useUploadStore();
    store.addFiles([makeFile('old-local.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('merging');
    });

    expect(store.tasks[0]?.resumeNotice).toBe(LOCAL_RESUME_UNDER_OSS_NOTICE);
    expect(store.tasks[0]?.resumeNotice).toBe(
      '已有未完成的本地上传会话，已继续续传；如需改用 OSS 请先取消该上传任务',
    );

    complete.resolve(makeFileItem('old-local.bin', 20));
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.putUploadChunk).toHaveBeenCalledTimes(1);
    expect(mocks.putUploadChunk.mock.calls[0]?.slice(0, 2)).toEqual(['local-session-old', 1]);
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'local-session-old',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(store.tasks[0]).toMatchObject({
      sessionId: 'local-session-old',
      storageType: 'LOCAL',
      ossSession: null,
      uploadedChunks: [0, 1],
      resumedSkipped: 1,
      // 成功后清除“请先取消”的续传提示，避免误导
      resumeNotice: null,
      progress: 100,
    });
  });

  it('非跨存储续传不显示提示：目标 LOCAL 续传本地会话或目标 OSS 新建本地会话', async () => {
    const storageStore = useStorageStore();
    storageStore.target = { mode: 'LOCAL' };
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return initResponse(payload, {
          sessionId: 'local-resume-same-target',
          uploadedChunks: [0],
          status: 'resumed',
        });
      }
      return initResponse(payload, { sessionId: 'local-created-under-oss' });
    });
    mocks.completeUpload.mockResolvedValue(makeFileItem('no-notice.bin', 10));

    const store = useUploadStore();
    store.addFiles([makeFile('no-notice.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });
    expect(store.tasks[0]?.storageType).toBe('LOCAL');
    expect(store.tasks[0]?.resumeNotice).toBeNull();

    storageStore.target = { mode: 'OSS' };
    store.addFiles([makeFile('no-notice-created.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[1]?.status).toBe('success');
    });
    expect(store.tasks[1]?.storageType).toBe('LOCAL');
    expect(store.tasks[1]?.resumedSkipped).toBe(0);
    expect(store.tasks[1]?.resumeNotice).toBeNull();
  });

  it('OSS NoSuchUpload：NoSuchUpload 报错可重试，init 返回 created 新会话时重置已完成分片并按新 uploadId/对象键/凭证上传', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    const rebuiltCredentials = refreshedOssCredentials();
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-oss-aborted',
          uploadId: 'upload-id-aborted',
          objectKey: 'dev/files/session-oss-aborted/aborted.bin',
        });
      }
      return ossInitResponse(payload, {
        sessionId: 'session-oss-rebuilt',
        uploadId: 'upload-id-rebuilt',
        objectKey: 'dev/files/session-oss-rebuilt/rebuilt.bin',
        credentials: rebuiltCredentials,
        uploadedChunks: [],
        missingChunks: [0, 1],
        status: 'created',
      });
    });
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(
      async (input: {
        partNumber: number;
        uploadId: string;
        objectKey: string;
        credentials: UploadOssCredentials;
      }) => {
        uploadAttempts += 1;
        if (uploadAttempts === 2) {
          throw new OssUploadError('oss', 'OSS 分片上传失败（HTTP 404，NoSuchUpload）', {
            httpStatus: 404,
            ossCode: 'NoSuchUpload',
            retryable: false,
          });
        }
        return { etag: etagForPart(input.partNumber), httpStatus: 200 };
      },
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('rebuilt-after-nosuchupload.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('rebuilt-after-nosuchupload.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('OSS 上传任务已失效，请点击重试重新上传');
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.ossSession?.uploadId).toBe('upload-id-aborted');
    expect(store.tasks[0]?.ossSession?.objectKey).toBe('dev/files/session-oss-aborted/aborted.bin');

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({
      fileName: 'rebuilt-after-nosuchupload.bin',
      fingerprint: FINGERPRINT,
      fileHash: FILE_HASH,
      fileCrc64: FILE_CRC64,
    });
    expect(store.tasks[0]).toMatchObject({
      sessionId: 'session-oss-rebuilt',
      storageType: 'OSS',
      ossSession: {
        bucket: OSS_BUCKET,
        uploadId: 'upload-id-rebuilt',
        objectKey: 'dev/files/session-oss-rebuilt/rebuilt.bin',
        customDomain: OSS_CUSTOM_DOMAIN,
        credentials: rebuiltCredentials,
      },
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      resumedSkipped: 0,
      resumeNotice: null,
      pendingReportChunks: [],
      errorMessage: '',
    });
    const uploadInputs = mocks.uploadOssPart.mock.calls.map(
      (call: unknown[]) =>
        call[0] as {
          partNumber: number;
          uploadId: string;
          objectKey: string;
          credentials: UploadOssCredentials;
        },
    );
    expect(uploadInputs.map((input) => input.partNumber)).toEqual([1, 2, 1, 2]);
    expect(uploadInputs.slice(0, 2).map((input) => input.uploadId)).toEqual([
      'upload-id-aborted',
      'upload-id-aborted',
    ]);
    // 重建后的新会话：不再沿用旧 uploadId/对象键/凭证，旧已完成分片 0 被重置并重新上传。
    for (const input of uploadInputs.slice(2)) {
      expect(input.uploadId).toBe('upload-id-rebuilt');
      expect(input.objectKey).toBe('dev/files/session-oss-rebuilt/rebuilt.bin');
      expect(input.credentials).toEqual(rebuiltCredentials);
    }
    expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => [call[0], call[1]])).toEqual([
      ['session-oss-aborted', 0],
      ['session-oss-rebuilt', 0],
      ['session-oss-rebuilt', 1],
    ]);
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(mocks.completeUpload).toHaveBeenCalledTimes(1);
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-oss-rebuilt',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('init 返回 status=created 时忽略残留 uploadedChunks，按全部分片重新上传', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, {
        sessionId: 'session-created-reset',
        uploadId: 'upload-id-created-reset',
        objectKey: 'dev/files/session-created-reset/reset.bin',
        uploadedChunks: [0],
        missingChunks: [1],
        status: 'created',
      }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('created-reset.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('created-reset.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    const partNumbers = mocks.uploadOssPart.mock.calls
      .map((call: unknown[]) => (call[0] as { partNumber: number }).partNumber)
      .sort((left, right) => left - right);
    expect(partNumbers).toEqual([1, 2]);
    expect(store.tasks[0]).toMatchObject({
      uploadedChunks: [0, 1],
      resumedSkipped: 0,
      progress: 100,
    });
  });

  it('OSS complete 返回 SESSION_EXPIRED：明确提示，重试重新 init 并用新会话恢复', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    const rebuiltCredentials = refreshedOssCredentials();
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-complete-old',
          uploadId: 'upload-id-complete-old',
          objectKey: 'dev/files/session-complete-old/old.bin',
        });
      }
      return ossInitResponse(payload, {
        sessionId: 'session-complete-new',
        uploadId: 'upload-id-complete-new',
        objectKey: 'dev/files/session-complete-new/new.bin',
        credentials: rebuiltCredentials,
        uploadedChunks: [],
        missingChunks: [0, 1],
        status: 'created',
      });
    });
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => ({
      etag: etagForPart(input.partNumber),
      httpStatus: 200,
    }));
    let completeCall = 0;
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCall += 1;
      if (completeCall === 1) {
        expect(sessionId).toBe('session-complete-old');
        throw new ApiError('SESSION_EXPIRED', '上传会话已过期，请重新上传', 410);
      }
      expect(sessionId).toBe('session-complete-new');
      return { ...makeFileItem('complete-expired.bin', 20), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('complete-expired.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('上传会话已过期，请点击重试');
    expect(store.tasks[0]?.uploadedChunks).toEqual([0, 1]);
    expect(store.tasks[0]?.ossSession?.uploadId).toBe('upload-id-complete-old');

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(2);
    const uploadInputs = mocks.uploadOssPart.mock.calls.map(
      (call: unknown[]) =>
        call[0] as {
          partNumber: number;
          uploadId: string;
          objectKey: string;
          credentials: UploadOssCredentials;
        },
    );
    expect(uploadInputs.map((input) => input.partNumber)).toEqual([1, 2, 1, 2]);
    for (const input of uploadInputs.slice(2)) {
      expect(input.uploadId).toBe('upload-id-complete-new');
      expect(input.objectKey).toBe('dev/files/session-complete-new/new.bin');
      expect(input.credentials).toEqual(rebuiltCredentials);
    }
    expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => [call[0], call[1]])).toEqual([
      ['session-complete-old', 0],
      ['session-complete-old', 1],
      ['session-complete-new', 0],
      ['session-complete-new', 1],
    ]);
    expect(store.tasks[0]).toMatchObject({
      sessionId: 'session-complete-new',
      storageType: 'OSS',
      uploadedChunks: [0, 1],
      resumedSkipped: 0,
      progress: 100,
      errorMessage: '',
    });
    expect(store.tasks[0]?.ossSession).toEqual({
      bucket: OSS_BUCKET,
      uploadId: 'upload-id-complete-new',
      objectKey: 'dev/files/session-complete-new/new.bin',
      customDomain: OSS_CUSTOM_DOMAIN,
      credentials: rebuiltCredentials,
    });
  });

  it('init 返回 SESSION_EXPIRED：提示会话过期，重试重新 init 并成功', async () => {
    const rebuiltCredentials = refreshedOssCredentials();
    mocks.initUpload
      .mockRejectedValueOnce(new ApiError('SESSION_EXPIRED', '上传会话已过期，请重新上传', 410))
      .mockImplementation(async (payload: { totalSize: number }) =>
        ossInitResponse(payload, {
          sessionId: 'session-after-expired-init',
          uploadId: 'upload-id-after-expired-init',
          objectKey: 'dev/files/session-after-expired-init/new.bin',
          credentials: rebuiltCredentials,
          uploadedChunks: [],
          missingChunks: [0],
          status: 'created',
        }),
      );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('init-expired.bin', 10),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('init-expired.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('上传会话已过期，请点击重试');
    expect(store.tasks[0]?.fileCrc64).toBe(FILE_CRC64);
    expect(store.tasks[0]?.sessionId).toBeNull();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.completeUpload).not.toHaveBeenCalled();

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]).toMatchObject({
      sessionId: 'session-after-expired-init',
      storageType: 'OSS',
      uploadedChunks: [0],
      progress: 100,
    });
  });

  it('OSS 失败重试以服务端对账结果为准：覆盖本地已完成分片并全量补传服务端缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCall = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCall += 1;
      if (initCall === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-reconcile-retry',
          uploadId: 'upload-id-reconcile-retry',
          objectKey: 'dev/files/session-reconcile-retry/file.bin',
        });
      }
      // 服务端对账认为分片 0 也不存在：即使本地已成功上传过，也必须按服务端结果重传。
      return ossInitResponse(payload, {
        sessionId: 'session-reconcile-retry',
        uploadId: 'upload-id-reconcile-retry',
        objectKey: 'dev/files/session-reconcile-retry/file.bin',
        uploadedChunks: [],
        missingChunks: [0, 1],
        status: 'resumed',
      });
    });
    let uploadAttempts = 0;
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      uploadAttempts += 1;
      if (uploadAttempts === 2) {
        throw new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', {
          retryable: false,
        });
      }
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('reconcile-retry.bin', 20),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('reconcile-retry.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.uploadedChunks).toEqual([0]);
    expect(store.tasks[0]?.progress).toBe(50);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    const partNumbers = mocks.uploadOssPart.mock.calls.map(
      (call: unknown[]) => (call[0] as { partNumber: number }).partNumber,
    );
    expect(partNumbers).toEqual([1, 2, 1, 2]);
    expect(mocks.reportUploadPart.mock.calls.map((call: unknown[]) => [call[0], call[1]])).toEqual([
      ['session-reconcile-retry', 0],
      ['session-reconcile-retry', 0],
      ['session-reconcile-retry', 1],
    ]);
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      resumedSkipped: 0,
    });
  });

  it('OSS 续传会话凭证临近过期：续期后保持同一 uploadId/对象键仅补传缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    const shortCredentials = shortLivedOssCredentials(60_000);
    const refreshed = refreshedOssCredentials();
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload, {
        uploadedChunks: [0],
        missingChunks: [1, 2],
        status: 'resumed',
        credentials: shortCredentials,
      }),
    );
    mocks.refreshUploadCredentials.mockResolvedValue(
      ossCredentialsResponse({ credentials: refreshed }),
    );
    mocks.completeUpload.mockResolvedValue({
      ...makeFileItem('resume-refresh-credential.bin', 30),
      storageType: 'OSS',
    });

    const store = useUploadStore();
    store.addFiles([makeFile('resume-refresh-credential.bin', 30)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.refreshUploadCredentials).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );
    const uploadInputs = mocks.uploadOssPart.mock.calls.map(
      (call: unknown[]) =>
        call[0] as {
          partNumber: number;
          uploadId: string;
          objectKey: string;
          credentials: UploadOssCredentials;
        },
    );
    expect(uploadInputs.map((input) => input.partNumber)).toEqual([2, 3]);
    for (const input of uploadInputs) {
      expect(input.uploadId).toBe(OSS_UPLOAD_ID);
      expect(input.objectKey).toBe(OSS_OBJECT_KEY);
      expect(input.credentials).toEqual(refreshed);
    }
    expect(mocks.completeUpload).toHaveBeenCalledWith(
      'session-oss-1',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(store.tasks[0]).toMatchObject({
      sessionId: 'session-oss-1',
      storageType: 'OSS',
      uploadedChunks: [0, 1, 2],
      resumedSkipped: 1,
      progress: 100,
    });
    expect(store.tasks[0]?.ossSession?.credentials).toEqual(refreshed);
    expect(store.tasks[0]?.ossSession?.uploadId).toBe(OSS_UPLOAD_ID);
    expect(store.tasks[0]?.ossSession?.objectKey).toBe(OSS_OBJECT_KEY);
  });

  it('OSS complete 返回 UPLOAD_INCOMPLETE：置 merging 后仅补传缺失分片、进度按有效分片重算并成功', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const store = useUploadStore();
    let completeCalls = 0;
    let rejectFirstComplete!: (error: unknown) => void;
    const firstComplete = new Promise<FileItem>((_, reject) => {
      rejectFirstComplete = reject;
    });
    const statusAtComplete: string[] = [];
    const progressSamples: number[] = [];
    const uploadSamples: Array<{
      partNumber: number;
      status: string;
      progress: number;
      uploadedBytes: number;
    }> = [];
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      const task = store.tasks[0];
      uploadSamples.push({
        partNumber: input.partNumber,
        status: task?.status ?? '',
        progress: task?.progress ?? -1,
        uploadedBytes: task?.uploadedBytes ?? -1,
      });
      if (task) {
        progressSamples.push(task.progress);
        expect(task.progress).toBeLessThanOrEqual(100);
        expect(task.uploadedBytes).toBeLessThanOrEqual(task.size);
      }
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCalls += 1;
      const task = store.tasks[0];
      statusAtComplete.push(task?.status ?? '');
      if (task) progressSamples.push(task.progress);
      expect(sessionId).toBe('session-oss-1');
      expect(task).toMatchObject({
        status: 'merging',
        progress: 100,
        uploadedChunks: [0, 1, 2],
        uploadedBytes: 25,
      });
      if (completeCalls === 1) {
        return firstComplete;
      }
      return { ...makeFileItem('missing-fix(1).bin', 25), storageType: 'OSS' };
    });

    store.addFiles([makeFile('missing-fix.bin', 25)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('merging');
    });
    expect(completeCalls).toBe(1);

    rejectFirstComplete(
      new ApiError('UPLOAD_INCOMPLETE', '上传分片不完整，请补传缺失分片', 409, {
        missingChunks: [1, 2],
      }),
    );
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(2);
    expect(statusAtComplete).toEqual(['merging', 'merging']);
    expect(
      mocks.uploadOssPart.mock.calls.map((call) => (call[0] as { partNumber: number }).partNumber),
    ).toEqual([1, 2, 3, 2, 3]);
    expect(uploadSamples).toEqual([
      { partNumber: 1, status: 'uploading', progress: 0, uploadedBytes: 0 },
      { partNumber: 2, status: 'uploading', progress: 40, uploadedBytes: 10 },
      { partNumber: 3, status: 'uploading', progress: 80, uploadedBytes: 20 },
      // 首轮补传前已移除缺失/损坏分片 1、2：仅保留分片 0（10/25=40%），不会重复累计
      { partNumber: 2, status: 'uploading', progress: 40, uploadedBytes: 10 },
      { partNumber: 3, status: 'uploading', progress: 80, uploadedBytes: 20 },
    ]);
    expect(mocks.reportUploadPart.mock.calls.map((call) => call[1])).toEqual([0, 1, 2, 1, 2]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(progressSamples.every((value) => value >= 0 && value <= 100)).toBe(true);
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-oss-1',
      uploadedChunks: [0, 1, 2],
      uploadedBytes: 25,
      progress: 100,
      finalName: 'missing-fix(1).bin',
      errorMessage: '',
      pendingReportChunks: [],
    });
  });

  it('OSS complete 返回 CHUNK_CORRUPTED 且此前上报失败：仅补传损坏分片并清理 pending 与进度', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const store = useUploadStore();
    const reportAttemptsByChunk = new Map<number, number>();
    mocks.reportUploadPart.mockImplementation(
      async (
        _sid: string,
        index: number,
        payload: { size: number; checksum: string; etag: string },
      ) => {
        const attempt = (reportAttemptsByChunk.get(index) ?? 0) + 1;
        reportAttemptsByChunk.set(index, attempt);
        if (index === 1 && attempt === 1) {
          // 上报冲突（不可重试）→ 进入 pendingReportChunks；后续以 ListParts 对账兜底
          throw new ApiError('OSS_PART_INVALID', '该分片已存在且上报信息不一致', 400, {
            chunkIndex: 1,
          });
        }
        return { chunkIndex: index, ...payload };
      },
    );
    const uploadSamples: Array<{
      partNumber: number;
      status: string;
      progress: number;
      uploadedBytes: number;
    }> = [];
    mocks.uploadOssPart.mockImplementation(async (input: { partNumber: number }) => {
      const task = store.tasks[0];
      uploadSamples.push({
        partNumber: input.partNumber,
        status: task?.status ?? '',
        progress: task?.progress ?? -1,
        uploadedBytes: task?.uploadedBytes ?? -1,
      });
      return { etag: etagForPart(input.partNumber), httpStatus: 200 };
    });
    let pendingAtFirstComplete: number[] = [];
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async () => {
      completeCalls += 1;
      const task = store.tasks[0];
      if (completeCalls === 1) {
        pendingAtFirstComplete = [...(task?.pendingReportChunks ?? [])];
        expect(task).toMatchObject({
          status: 'merging',
          uploadedChunks: [0, 1],
          uploadedBytes: 20,
          progress: 100,
        });
        throw new ApiError('CHUNK_CORRUPTED', '分片数据损坏，请重新上传该分片', 422, {
          missingChunks: [1],
        });
      }
      expect(task).toMatchObject({
        status: 'merging',
        uploadedChunks: [0, 1],
        uploadedBytes: 20,
        progress: 100,
        pendingReportChunks: [],
      });
      return { ...makeFileItem('corrupt-fix.bin', 20), storageType: 'OSS' };
    });

    store.addFiles([makeFile('corrupt-fix.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(pendingAtFirstComplete).toEqual([1]);
    expect(completeCalls).toBe(2);
    expect(uploadSamples).toEqual([
      { partNumber: 1, status: 'uploading', progress: 0, uploadedBytes: 0 },
      { partNumber: 2, status: 'uploading', progress: 50, uploadedBytes: 10 },
      // 损坏分片 1 从已完成集合移除后进度回退到 50%，补传后恢复 100%，不会重复累计为 150%
      { partNumber: 2, status: 'uploading', progress: 50, uploadedBytes: 10 },
    ]);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(3);
    expect(mocks.reportUploadPart.mock.calls.map((call) => call[1])).toEqual([0, 1, 1]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      pendingReportChunks: [],
      finalName: 'corrupt-fix.bin',
      errorMessage: '',
    });
  });

  it('OSS complete 缺片自动补传有限次数：达到上限后进入 error，可手动重试仅补传服务端缺失分片', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      if (initCalls === 1) {
        return ossInitResponse(payload);
      }
      // 手动重试重新 init 对齐服务端真实状态：仅分片 1 缺失
      return ossInitResponse(payload, {
        uploadedChunks: [0],
        missingChunks: [1],
        status: 'resumed',
      });
    });
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async () => {
      completeCalls += 1;
      if (completeCalls <= 3) {
        throw new ApiError('UPLOAD_INCOMPLETE', '上传分片不完整，请补传缺失分片', 409, {
          missingChunks: [1],
        });
      }
      return { ...makeFileItem('bounded-fix.bin', 20), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('bounded-fix.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(completeCalls).toBe(3);
    expect(
      mocks.uploadOssPart.mock.calls.map((call) => (call[0] as { partNumber: number }).partNumber),
    ).toEqual([1, 2, 2, 2]);
    expect(mocks.reportUploadPart.mock.calls.map((call) => call[1])).toEqual([0, 1, 1, 1]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'error',
      storageType: 'OSS',
      sessionId: 'session-oss-1',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      errorMessage: '上传分片不完整，请补传缺失分片',
    });
    expect(store.tasks[0]?.errorMessage).toContain('请补传缺失分片');

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(4);
    expect(initCalls).toBe(2);
    expect(
      mocks.uploadOssPart.mock.calls.map((call) => (call[0] as { partNumber: number }).partNumber),
    ).toEqual([1, 2, 2, 2, 2]);
    expect(mocks.reportUploadPart.mock.calls.map((call) => call[1])).toEqual([0, 1, 1, 1, 1]);
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-oss-1',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      finalName: 'bounded-fix.bin',
      errorMessage: '',
    });
  });

  it('OSS 0 字节：短有效期凭证不触发续期直接 complete；失败按原会话重试并展示最终文件名/存储类型', async () => {
    mocks.computeFileFingerprint.mockResolvedValue({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: '0',
    });
    const shortCredentials = shortLivedOssCredentials(30_000);
    mocks.initUpload.mockResolvedValue(
      ossInitResponse(
        { totalSize: 0 },
        {
          sessionId: 'session-oss-empty-retry',
          uploadId: null,
          objectKey: 'dev/files/session-oss-empty-retry/uuid-empty.txt',
          credentials: shortCredentials,
        },
      ),
    );
    const store = useUploadStore();
    const statusAtComplete: string[] = [];
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCalls += 1;
      statusAtComplete.push(store.tasks[0]?.status ?? '');
      expect(sessionId).toBe('session-oss-empty-retry');
      if (completeCalls === 1) {
        throw new ApiError('OSS_COMPLETE_FAILED', 'InternalError', 502, { retryable: true });
      }
      return { ...makeFileItem('空文件(1).txt', 0), storageType: 'OSS' };
    });

    store.addFiles([makeFile('空文件.txt', 0)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(completeCalls).toBe(1);
    expect(store.tasks[0]).toMatchObject({
      storageType: 'OSS',
      errorMessage: '合并 OSS 文件失败，请稍后重试',
      progress: 100,
      uploadedBytes: 0,
      finalName: null,
    });
    expect(mocks.refreshUploadCredentials).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.computeChunkMd5).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(statusAtComplete).toEqual(['merging', 'merging']);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.completeUpload).toHaveBeenCalledTimes(2);
    expect(mocks.refreshUploadCredentials).not.toHaveBeenCalled();
    expect(mocks.uploadOssPart).not.toHaveBeenCalled();
    expect(mocks.reportUploadPart).not.toHaveBeenCalled();
    const task = store.tasks[0]!;
    expect(task).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-oss-empty-retry',
      totalChunks: 0,
      uploadedChunks: [],
      uploadedBytes: 0,
      progress: 100,
      pendingReportChunks: [],
      finalName: '空文件(1).txt',
      errorMessage: '',
    });
    expect(task.fileName).toBe('空文件.txt');
    expect(task.ossSession).toMatchObject({
      uploadId: null,
      objectKey: 'dev/files/session-oss-empty-retry/uuid-empty.txt',
    });
    expect(store.lastCompletedFile).toMatchObject({
      originalName: '空文件(1).txt',
      size: 0,
      storageType: 'OSS',
    });
  });

  it('OSS complete 返回 OSS_COMPLETE_FAILED：中文提示可重试，重试复用原会话 complete 不重复上传/生成文件', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const store = useUploadStore();
    const serverFile: FileItem = {
      ...makeFileItem('complete-retry(1).bin', 20),
      id: 'file-idempotent',
      storageType: 'OSS',
    };
    const completeSessions: string[] = [];
    let completeCalls = 0;
    let activeCompletes = 0;
    let maxActiveCompletes = 0;
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      activeCompletes += 1;
      maxActiveCompletes = Math.max(maxActiveCompletes, activeCompletes);
      completeCalls += 1;
      completeSessions.push(sessionId);
      try {
        if (completeCalls === 1) {
          throw new ApiError(
            'OSS_COMPLETE_FAILED',
            '合并 OSS 文件失败，请稍后重试（错误码：InternalError，RequestId：req-1）',
            502,
            { retryable: true },
          );
        }
        // 后端幂等：同一会话重试 complete 返回同一文件，不重复合并/落库
        return serverFile;
      } finally {
        activeCompletes -= 1;
      }
    });

    store.addFiles([makeFile('complete-retry.bin', 20)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(completeCalls).toBe(1);
    expect(store.tasks[0]).toMatchObject({
      status: 'error',
      storageType: 'OSS',
      sessionId: 'session-oss-1',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      errorMessage: '合并 OSS 文件失败，请稍后重试（错误码：InternalError，RequestId：req-1）',
    });
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);

    // 连续触发两次重试只调度一次（不重复并发发起 complete）
    store.retryTask(store.tasks[0]!.id);
    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(2);
    expect(completeSessions).toEqual(['session-oss-1', 'session-oss-1']);
    expect(maxActiveCompletes).toBe(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(2);
    expect(mocks.cancelUpload).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-oss-1',
      uploadedChunks: [0, 1],
      uploadedBytes: 20,
      progress: 100,
      pendingReportChunks: [],
      finalName: 'complete-retry(1).bin',
      errorMessage: '',
    });
    expect(store.completedVersion).toBe(1);
    expect(store.lastCompletedFile).toMatchObject({
      id: 'file-idempotent',
      originalName: 'complete-retry(1).bin',
      storageType: 'OSS',
    });
  });

  it('OSS complete 返回 UPLOAD_IN_PROGRESS：提示合并中，重试同一会话幂等返回文件', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
      ossInitResponse(payload),
    );
    const completeSessions: string[] = [];
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCalls += 1;
      completeSessions.push(sessionId);
      if (completeCalls === 1) {
        throw new ApiError('UPLOAD_IN_PROGRESS', '文件正在合并中，请稍后再试', 409);
      }
      return { ...makeFileItem('merging-retry.bin', 10), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('merging-retry.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('文件正在合并中，请稍后重试');
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(2);
    expect(completeSessions).toEqual(['session-oss-1', 'session-oss-1']);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);
    expect(mocks.reportUploadPart).toHaveBeenCalledTimes(1);
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      uploadedChunks: [0],
      progress: 100,
      finalName: 'merging-retry.bin',
      errorMessage: '',
    });
  });

  it('OSS complete 返回 FILE_HASH_MISMATCH：明确中文错误，重试重新 init 新会话并上传后成功', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      if (initCalls === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-hash-old',
          uploadId: 'upload-id-hash-old',
          objectKey: 'dev/files/session-hash-old/old.bin',
        });
      }
      return ossInitResponse(payload, {
        sessionId: 'session-hash-new',
        uploadId: 'upload-id-hash-new',
        objectKey: 'dev/files/session-hash-new/new.bin',
        status: 'created',
      });
    });
    let completeCalls = 0;
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCalls += 1;
      if (completeCalls === 1) {
        expect(sessionId).toBe('session-hash-old');
        throw new ApiError('FILE_HASH_MISMATCH', 'hash mismatch', 422, { reason: 'crc64' });
      }
      expect(sessionId).toBe('session-hash-new');
      return { ...makeFileItem('hash-retry.bin', 10), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('hash-retry.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

    expect(store.tasks[0]).toMatchObject({
      status: 'error',
      storageType: 'OSS',
      sessionId: 'session-hash-old',
      uploadedChunks: [0],
      uploadedBytes: 10,
      progress: 100,
      errorMessage: '文件完整性校验失败，请重新选择该文件上传',
    });
    expect(store.tasks[0]?.errorMessage).toContain('完整性校验失败');
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.initUpload.mock.calls[1]?.[0]).toMatchObject({
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });
    expect(completeCalls).toBe(2);
    const uploadInputs = mocks.uploadOssPart.mock.calls.map(
      (call: unknown[]) => call[0] as { uploadId: string; objectKey: string; partNumber: number },
    );
    expect(uploadInputs.map((input) => input.partNumber)).toEqual([1, 1]);
    expect(uploadInputs[1]).toMatchObject({
      uploadId: 'upload-id-hash-new',
      objectKey: 'dev/files/session-hash-new/new.bin',
    });
    expect(mocks.reportUploadPart.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['session-hash-old', 0],
      ['session-hash-new', 0],
    ]);
    expect(mocks.putUploadChunk).not.toHaveBeenCalled();
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-hash-new',
      uploadedChunks: [0],
      uploadedBytes: 10,
      progress: 100,
      finalName: 'hash-retry.bin',
      errorMessage: '',
    });
    expect(store.lastCompletedFile).toMatchObject({
      originalName: 'hash-retry.bin',
      storageType: 'OSS',
    });
  });

  it('OSS 完成阶段先可重试错误后会话过期：清除同会话重试标记并在下次重试重新 init', async () => {
    const configStore = useConfigStore();
    configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
    mocks.computeChunkMd5.mockImplementation(async (blob: Blob) => chunkMd5ForSize(blob.size));
    let initCalls = 0;
    mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
      initCalls += 1;
      if (initCalls === 1) {
        return ossInitResponse(payload, {
          sessionId: 'session-stage-old',
          uploadId: 'upload-id-stage-old',
          objectKey: 'dev/files/session-stage-old/old.bin',
        });
      }
      return ossInitResponse(payload, {
        sessionId: 'session-stage-new',
        uploadId: 'upload-id-stage-new',
        objectKey: 'dev/files/session-stage-new/new.bin',
        status: 'created',
      });
    });
    let completeCalls = 0;
    const completeSessions: string[] = [];
    mocks.completeUpload.mockImplementation(async (sessionId: string) => {
      completeCalls += 1;
      completeSessions.push(sessionId);
      if (completeCalls === 1) {
        throw new ApiError('OSS_COMPLETE_FAILED', '合并 OSS 文件失败，请稍后重试', 502);
      }
      if (completeCalls === 2) {
        throw new ApiError('SESSION_EXPIRED', '上传会话已过期，请重新上传', 410);
      }
      return { ...makeFileItem('stage-retry.bin', 10), storageType: 'OSS' };
    });

    const store = useUploadStore();
    store.addFiles([makeFile('stage-retry.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });
    expect(store.tasks[0]?.errorMessage).toBe('合并 OSS 文件失败，请稍后重试');
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);

    // 第一次重试复用原会话 complete，但返回会话过期：下次重试必须重新 init
    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.errorMessage).toBe('上传会话已过期，请点击重试');
    });
    expect(completeCalls).toBe(2);
    expect(mocks.initUpload).toHaveBeenCalledTimes(1);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(1);

    store.retryTask(store.tasks[0]!.id);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('success');
    });

    expect(completeCalls).toBe(3);
    expect(completeSessions).toEqual([
      'session-stage-old',
      'session-stage-old',
      'session-stage-new',
    ]);
    expect(mocks.initUpload).toHaveBeenCalledTimes(2);
    expect(mocks.uploadOssPart).toHaveBeenCalledTimes(2);
    expect(store.tasks[0]).toMatchObject({
      status: 'success',
      storageType: 'OSS',
      sessionId: 'session-stage-new',
      uploadedChunks: [0],
      progress: 100,
      finalName: 'stage-retry.bin',
      errorMessage: '',
    });
  });

  it('任务完成记录耗时与平均速度：暂停等待时间不计入有效耗时', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const startMs = Date.now();
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkConcurrency: 1 };
      let initCall = 0;
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) => {
        initCall += 1;
        if (initCall === 1) {
          return initResponse(payload, { sessionId: 'session-timing' });
        }
        return initResponse(payload, {
          sessionId: 'session-timing',
          uploadedChunks: [0],
          status: 'resumed',
        });
      });
      const chunkGate = deferred<void>();
      let chunkStarted = false;
      mocks.putUploadChunk.mockImplementation(
        async (
          _sessionId: string,
          index: number,
          _blob: Blob,
          _checksum: string,
          options?: { signal?: AbortSignal },
        ) => {
          chunkStarted = true;
          if (index === 0) {
            await abortable(options?.signal, chunkGate.promise);
          }
          return { chunkIndex: index, size: 10, checksum: 'c'.repeat(32) };
        },
      );
      const complete = deferred<FileItem>();
      mocks.completeUpload.mockImplementation(() => complete.promise);

      const store = useUploadStore();
      store.addFiles([makeFile('timing-pause.bin', 10)]);
      await flushFakeAsync();
      expect(chunkStarted).toBe(true);
      expect(store.tasks[0]?.status).toBe('uploading');
      expect(store.tasks[0]?.startedAt).toBe(startMs);
      expect(store.tasks[0]?.durationMs).toBeNull();
      expect(store.tasks[0]?.averageBytesPerSecond).toBeNull();

      await vi.advanceTimersByTimeAsync(1000);
      store.pauseTask(store.tasks[0]!.id);
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('paused');
      expect(store.tasks[0]?.durationMs).toBeNull();

      // 暂停等待 60 秒后继续：等待期间不计入有效上传耗时
      await vi.advanceTimersByTimeAsync(60_000);
      store.resumeTask(store.tasks[0]!.id);
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('merging');
      expect(mocks.putUploadChunk).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(500);
      complete.resolve(makeFileItem('timing-pause.bin', 10));
      await flushFakeAsync();

      expect(store.tasks[0]?.status).toBe('success');
      expect(store.tasks[0]?.storageType).toBe('LOCAL');
      expect(store.tasks[0]?.startedAt).toBe(startMs);
      expect(store.tasks[0]?.completedAt).toBe(startMs + 61_500);
      expect(store.tasks[0]?.durationMs).toBe(1500);
      expect(store.tasks[0]?.averageBytesPerSecond).toBeCloseTo(10 / 1.5, 6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('失败等待时间不计入有效耗时；极短 0ms 与 0 字节边界记录合理', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const startMs = Date.now();
      const configStore = useConfigStore();
      configStore.config = { ...config, uploadChunkConcurrency: 1, uploadChunkRetry: 0 };
      let uploadCall = 0;
      const firstFailure = deferred<never>();
      mocks.putUploadChunk.mockImplementation(
        async (
          _sessionId: string,
          index: number,
          _blob: Blob,
          _checksum: string,
          options?: { signal?: AbortSignal },
        ) => {
          uploadCall += 1;
          if (uploadCall === 1) {
            return abortable(options?.signal, firstFailure.promise);
          }
          return { chunkIndex: index, size: 10, checksum: 'c'.repeat(32) };
        },
      );
      const complete = deferred<FileItem>();
      mocks.completeUpload.mockImplementation(() => complete.promise);

      const store = useUploadStore();
      store.addFiles([makeFile('timing-retry.bin', 10)]);
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('uploading');

      await vi.advanceTimersByTimeAsync(400);
      firstFailure.reject(new ApiError('CHUNK_CHECKSUM_MISMATCH', '分片 MD5 校验失败', 400));
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('error');
      expect(store.tasks[0]?.startedAt).toBe(startMs);
      expect(store.tasks[0]?.durationMs).toBeNull();
      expect(store.tasks[0]?.completedAt).toBeNull();

      // 失败后等待 10 秒再重试：等待时间不计入有效上传耗时
      await vi.advanceTimersByTimeAsync(10_000);
      store.retryTask(store.tasks[0]!.id);
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('merging');
      expect(mocks.initUpload).toHaveBeenCalledTimes(2);
      expect(mocks.computeFileFingerprint).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(300);
      complete.resolve(makeFileItem('timing-retry.bin', 10));
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('success');
      expect(store.tasks[0]?.completedAt).toBe(startMs + 10_700);
      expect(store.tasks[0]?.durationMs).toBe(700);
      expect(store.tasks[0]?.averageBytesPerSecond).toBeCloseTo(10 / 0.7, 6);

      // 非空文件 0ms 完成：耗时 0ms，平均速度无法计算为 null
      mocks.completeUpload.mockResolvedValue(makeFileItem('zero-duration.bin', 10));
      store.addFiles([makeFile('zero-duration.bin', 10)]);
      await flushFakeAsync();
      expect(store.tasks[1]?.status).toBe('success');
      expect(store.tasks[1]?.durationMs).toBe(0);
      expect(store.tasks[1]?.averageBytesPerSecond).toBeNull();

      // 0 字节文件：平均速度固定为 0 B/s
      mocks.completeUpload.mockResolvedValue(makeFileItem('empty-timing.bin', 0));
      store.addFiles([makeFile('empty-timing.bin', 0)]);
      await flushFakeAsync();
      expect(store.tasks[2]?.status).toBe('success');
      expect(store.tasks[2]?.durationMs).toBe(0);
      expect(store.tasks[2]?.averageBytesPerSecond).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('OSS 任务完成记录 storageType 与耗时/平均速度', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const startMs = Date.now();
      const size = 3 * 1024 * 1024;
      const configStore = useConfigStore();
      configStore.config = {
        ...config,
        chunkSize: size,
        maxFileSize: size,
        uploadChunkConcurrency: 1,
      };
      mocks.initUpload.mockImplementation(async (payload: { totalSize: number }) =>
        ossInitResponse(payload, { chunkSize: size }),
      );
      const complete = deferred<FileItem>();
      mocks.completeUpload.mockImplementation(() => complete.promise);

      const store = useUploadStore();
      store.addFiles([makeFile('oss-timing.bin', size)]);
      await flushFakeAsync();
      expect(store.tasks[0]?.status).toBe('merging');
      expect(store.tasks[0]?.storageType).toBe('OSS');
      expect(store.tasks[0]?.durationMs).toBeNull();

      await vi.advanceTimersByTimeAsync(1200);
      complete.resolve({ ...makeFileItem('oss-timing.bin', size), storageType: 'OSS' });
      await flushFakeAsync();

      expect(store.tasks[0]).toMatchObject({
        status: 'success',
        storageType: 'OSS',
        startedAt: startMs,
        completedAt: startMs + 1200,
        durationMs: 1200,
        averageBytesPerSecond: 2.5 * 1024 * 1024,
        resumeNotice: null,
        progress: 100,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
