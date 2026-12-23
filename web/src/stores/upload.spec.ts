import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileItem, PublicConfig, UploadInitResponse, UploadOssCredentials } from '../types';
import { createAbortError } from '../utils/abort';

const mocks = vi.hoisted(() => ({
  computeFileFingerprint: vi.fn(),
  computeChunkMd5: vi.fn(),
  initUpload: vi.fn(),
  putUploadChunk: vi.fn(),
  reportUploadPart: vi.fn(),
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
import { useUploadStore } from './upload';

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
  expiration: '2026-12-24T15:00:00.000Z',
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
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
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

describe('上传队列状态机', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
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
    store.addFiles([makeFile('auth-fail.bin', 10)]);
    await vi.waitFor(() => {
      expect(store.tasks[0]?.status).toBe('error');
    });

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
});
