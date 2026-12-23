import { createAbortError } from './abort';
import type { FileHashResult } from '../workers/hash-core';
import type {
  HashFileResponse,
  HashWorkerRequest,
  HashWorkerResponse,
} from '../workers/hash-protocol';

export type { FileHashResult } from '../workers/hash-core';

const CRC64_DECIMAL_PATTERN = /^(0|[1-9][0-9]*)$/;
const CRC64_MAX = 18446744073709551615n;

/** 校验 Worker 返回的 CRC64-ECMA 无符号 64 位十进制字符串（与后端校验口径一致）。 */
function isValidFileCrc64Decimal(value: unknown): value is string {
  if (typeof value !== 'string' || !CRC64_DECIMAL_PATTERN.test(value) || value.length > 20) {
    return false;
  }
  return BigInt(value) <= CRC64_MAX;
}

function parseFileHashResponse(message: HashFileResponse): FileHashResult {
  if (
    typeof message.fileHash !== 'string' ||
    typeof message.fingerprint !== 'string' ||
    !isValidFileCrc64Decimal(message.fileCrc64)
  ) {
    throw new Error('哈希计算线程返回了无效的结果');
  }
  return {
    fileHash: message.fileHash,
    fingerprint: message.fingerprint,
    fileCrc64: message.fileCrc64,
  };
}

export interface HashOptions {
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
}

interface PendingJob {
  resolve: (value: FileHashResult | string) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (loaded: number, total: number) => void;
  cleanup: () => void;
}

let worker: Worker | null = null;
let nextJobId = 1;
const pendingJobs = new Map<number, PendingJob>();

function handleMessage(event: MessageEvent<HashWorkerResponse>): void {
  const message = event.data;
  const job = pendingJobs.get(message.id);
  if (!job) {
    return;
  }
  if (message.type === 'progress') {
    job.onProgress?.(message.loaded, message.total);
    return;
  }
  pendingJobs.delete(message.id);
  job.cleanup();
  if (message.type === 'file-hash') {
    try {
      job.resolve(parseFileHashResponse(message));
    } catch (error) {
      job.reject(error);
    }
    return;
  }
  if (message.type === 'md5') {
    if (typeof message.checksum !== 'string') {
      job.reject(new Error('哈希计算线程返回了无效的结果'));
      return;
    }
    job.resolve(message.checksum);
    return;
  }
  if (message.type === 'cancelled') {
    job.reject(createAbortError());
    return;
  }
  job.reject(new Error(message.message || '哈希计算失败'));
}

function rejectAll(error: Error): void {
  for (const job of pendingJobs.values()) {
    job.cleanup();
    job.reject(error);
  }
  pendingJobs.clear();
  if (worker) {
    const staleWorker = worker;
    worker = null;
    staleWorker.onmessage = null;
    staleWorker.onerror = null;
    staleWorker.onmessageerror = null;
    staleWorker.terminate();
  }
}

function handleWorkerError(event: ErrorEvent): void {
  const detail = event.message ? `：${event.message}` : '';
  rejectAll(new Error(`哈希计算线程异常${detail}`));
}

function handleMessageError(): void {
  rejectAll(new Error('哈希计算线程消息异常'));
}

function getWorker(): Worker {
  if (!worker) {
    const instance = new Worker(new URL('../workers/file-hash.worker.ts', import.meta.url), {
      type: 'module',
    });
    instance.onmessage = handleMessage;
    instance.onerror = handleWorkerError;
    instance.onmessageerror = handleMessageError;
    worker = instance;
  }
  return worker;
}

function submitJob<T extends FileHashResult | string>(
  createRequest: (id: number) => HashWorkerRequest,
  options: HashOptions | undefined,
  mapResult: (result: FileHashResult | string) => T,
): Promise<T> {
  if (options?.signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  const id = nextJobId;
  nextJobId += 1;
  return new Promise<T>((resolve, reject) => {
    const targetWorker = getWorker();
    const onAbort = (): void => {
      const job = pendingJobs.get(id);
      if (!job) {
        return;
      }
      pendingJobs.delete(id);
      job.cleanup();
      targetWorker.postMessage({ type: 'cancel', id } satisfies HashWorkerRequest);
      reject(createAbortError());
    };
    const cleanup = (): void => {
      options?.signal?.removeEventListener('abort', onAbort);
    };
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    pendingJobs.set(id, {
      resolve: (raw) => resolve(mapResult(raw)),
      reject,
      onProgress: options?.onProgress,
      cleanup,
    });
    try {
      targetWorker.postMessage(createRequest(id));
    } catch (error) {
      const pending = pendingJobs.get(id);
      if (pending) {
        pendingJobs.delete(id);
        pending.cleanup();
      }
      reject(error instanceof Error ? error : new Error('哈希计算请求发送失败'));
    }
  });
}

/** 在 Web Worker 中增量计算整文件 SHA-256、指纹与 CRC64-ECMA。 */
export function computeFileFingerprint(file: File, options?: HashOptions): Promise<FileHashResult> {
  return submitJob<FileHashResult>(
    (id) => ({ type: 'hash-file', id, file }),
    options,
    (result) => {
      if (typeof result === 'string') {
        throw new Error('哈希线程返回了意外的结果');
      }
      return result;
    },
  );
}

/** 在 Web Worker 中计算单个分片 Blob 的 MD5。 */
export function computeChunkMd5(blob: Blob, options?: HashOptions): Promise<string> {
  return submitJob<string>(
    (id) => ({ type: 'hash-md5', id, blob }),
    options,
    (result) => {
      if (typeof result !== 'string') {
        throw new Error('哈希线程返回了意外的结果');
      }
      return result;
    },
  );
}

/** 测试或特殊场景下终止当前 Worker（下一次调用自动重建）。 */
export function terminateHashWorker(): void {
  rejectAll(createAbortError('哈希计算线程已终止'));
}
