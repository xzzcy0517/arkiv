import axios from 'axios';
import { markRaw, ref } from 'vue';
import { defineStore } from 'pinia';
import { getErrorMessage, isApiError } from '../api/http';
import {
  cancelUpload,
  completeUpload,
  initUpload,
  putUploadChunk,
  reportUploadPart,
} from '../api/uploads';
import type { FileItem, StorageType, UploadInitResponse, UploadOssCredentials } from '../types';
import { createAbortError, isAbortError, sleepWithAbort } from '../utils/abort';
import { computeChunkMd5, computeFileFingerprint } from '../utils/file-hash';
import { formatFileSize } from '../utils/file';
import { isOssUploadError, uploadOssPart } from '../utils/oss-part-upload';
import { useConfigStore } from './config';

export type UploadTaskStatus =
  'waiting' | 'hashing' | 'uploading' | 'paused' | 'merging' | 'success' | 'error';

/** OSS 上传任务的内存会话信息（仅存在任务状态中，不写入浏览器长期存储）。 */
export interface UploadTaskOssSession {
  bucket: string;
  uploadId: string | null;
  objectKey: string;
  customDomain: string;
  credentials: UploadOssCredentials;
}

export interface UploadTask {
  id: string;
  file: File;
  fileName: string;
  size: number;
  lastModified: number;
  status: UploadTaskStatus;
  fingerprint: string;
  fileHash: string;
  /** 整文件 CRC64-ECMA 无符号 64 位十进制字符串，随 init 提交并保存在任务状态。 */
  fileCrc64: string;
  hashProgress: number;
  sessionId: string | null;
  /** 本次上传的存储类型，以服务端 init 响应为准；init 前为 null。 */
  storageType: StorageType | null;
  /** OSS 会话直传参数与临时凭证；LOCAL 会话为 null。 */
  ossSession: UploadTaskOssSession | null;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  uploadedBytes: number;
  progress: number;
  errorMessage: string;
  /** OSS 分片已直传成功但服务端上报失败的索引，由后续续传/complete 的 ListParts 对账恢复。 */
  pendingReportChunks: number[];
  retryCount: number;
  finalName: string | null;
  resumedSkipped: number;
  createdAt: number;
}

export interface RejectedFile {
  fileName: string;
  reason: string;
}

export interface AddFilesResult {
  addedIds: string[];
  rejected: RejectedFile[];
}

interface TaskControl {
  controller: AbortController;
}

const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024;
const DEFAULT_UPLOAD_MAX_FILES = 3;
const DEFAULT_CHUNK_CONCURRENCY = 3;
const DEFAULT_CHUNK_RETRY = 3;
const CHUNK_RETRY_BASE_DELAY_MS = 500;
const MAX_COMPLETE_FIX_ATTEMPTS = 2;
/** OSS 分片已直传到 OSS 后的上报尝试次数（含首次）；耗尽后记录并忽略，不重传分片字节。 */
const PART_REPORT_MAX_ATTEMPTS = 3;
const PART_REPORT_RETRY_BASE_DELAY_MS = 100;

const IN_PROGRESS_STATUSES: ReadonlySet<UploadTaskStatus> = new Set([
  'waiting',
  'hashing',
  'uploading',
  'paused',
  'merging',
]);

function createTaskId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `task-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function extractMissingChunks(details: unknown): number[] {
  if (typeof details !== 'object' || details === null) {
    return [];
  }
  const raw = (details as { missingChunks?: unknown }).missingChunks;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter(
    (item): item is number => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0,
  );
}

const STORAGE_ERROR_FALLBACK_MESSAGES: Readonly<Record<string, string>> = {
  OSS_STS_FAILED: '获取 OSS 临时凭证失败，请稍后重试',
  OSS_UPLOAD_FAILED: '访问 OSS 服务失败，请稍后重试',
  OSS_COMPLETE_FAILED: '合并 OSS 文件失败，请稍后重试',
  OSS_OBJECT_NOT_FOUND: '文件内容不存在或已失效',
  OSS_PART_LIMIT_EXCEEDED: '文件分片参数超出 OSS 限制，请调整分片配置后重试',
  OSS_PART_INVALID: '分片信息不合法，请重新上传该分片',
};

function describeUploadError(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'FILE_HASH_MISMATCH') {
      return '文件完整性校验失败，请重新选择该文件上传';
    }
    if (error.code === 'SESSION_EXPIRED') {
      return '上传会话已过期，请点击重试';
    }
    if (error.code === 'UPLOAD_IN_PROGRESS') {
      return '文件正在合并中，请稍后重试';
    }
    if (error.code === 'STORAGE_NOT_CONFIGURED') {
      return 'OSS 存储暂不可用，请联系超级管理员切换存储方式或补全配置';
    }
    if (error.code === 'STORAGE_TYPE_MISMATCH') {
      return '存储类型不匹配，当前上传会话与操作不一致，请取消后重新上传';
    }
    return error.message || STORAGE_ERROR_FALLBACK_MESSAGES[error.code] || '上传失败，请稍后重试';
  }
  if (isOssUploadError(error)) {
    return error.message || 'OSS 分片上传失败，请稍后重试';
  }
  return getErrorMessage(error, '上传失败，请稍后重试');
}

function shouldRetryChunk(error: unknown): boolean {
  if (!isApiError(error)) {
    return true;
  }
  if (error.status === undefined) {
    return true;
  }
  return error.status >= 500;
}

/** OSS 分片直传错误按模块给出的 retryable 策略判断（鉴权/参数/协议错误不重试）。 */
function shouldRetryOssPart(error: unknown): boolean {
  if (isOssUploadError(error)) {
    return error.retryable;
  }
  return shouldRetryChunk(error);
}

/** 分片上报失败的重试策略：仅网络错误、超时、408/429/5xx 等可重试错误做有限重试。 */
function shouldRetryPartReport(error: unknown): boolean {
  if (!isApiError(error)) {
    return true;
  }
  if (error.status === undefined) {
    return true;
  }
  return error.status >= 500 || error.status === 408 || error.status === 429;
}

export const useUploadStore = defineStore('upload', () => {
  const configStore = useConfigStore();
  const tasks = ref<UploadTask[]>([]);
  const completedVersion = ref(0);
  const lastCompletedFile = ref<FileItem | null>(null);
  const running = new Map<string, TaskControl>();

  function findTask(id: string): UploadTask | undefined {
    return tasks.value.find((task) => task.id === id);
  }

  function hasTask(id: string): boolean {
    return tasks.value.some((task) => task.id === id);
  }

  function maxFiles(): number {
    return Math.max(1, configStore.config?.uploadMaxFiles ?? DEFAULT_UPLOAD_MAX_FILES);
  }

  function chunkConcurrency(): number {
    return Math.max(1, configStore.config?.uploadChunkConcurrency ?? DEFAULT_CHUNK_CONCURRENCY);
  }

  function chunkRetryLimit(): number {
    return Math.max(0, configStore.config?.uploadChunkRetry ?? DEFAULT_CHUNK_RETRY);
  }

  function expectedChunkSize(task: UploadTask, index: number): number {
    if (index < 0 || index >= task.totalChunks || task.chunkSize <= 0) {
      return 0;
    }
    const start = index * task.chunkSize;
    return Math.max(0, Math.min(task.chunkSize, task.size - start));
  }

  function updateProgress(task: UploadTask): void {
    let uploadedBytes = 0;
    for (const index of task.uploadedChunks) {
      uploadedBytes += expectedChunkSize(task, index);
    }
    task.uploadedBytes = Math.min(task.size, uploadedBytes);
    if (task.size === 0) {
      if (task.status === 'merging' || task.status === 'success') {
        task.progress = 100;
      }
      return;
    }
    task.progress = Math.min(100, Math.round((task.uploadedBytes / task.size) * 10000) / 100);
  }

  function markChunkUploaded(task: UploadTask, chunkIndex: number): void {
    if (!task.uploadedChunks.includes(chunkIndex)) {
      task.uploadedChunks = [...task.uploadedChunks, chunkIndex].sort((a, b) => a - b);
      updateProgress(task);
    }
  }

  function markChunkReportPending(task: UploadTask, chunkIndex: number): void {
    if (!task.pendingReportChunks.includes(chunkIndex)) {
      task.pendingReportChunks = [...task.pendingReportChunks, chunkIndex].sort((a, b) => a - b);
    }
  }

  function clearChunkReportPending(task: UploadTask, chunkIndex: number): void {
    if (task.pendingReportChunks.includes(chunkIndex)) {
      task.pendingReportChunks = task.pendingReportChunks.filter((index) => index !== chunkIndex);
    }
  }

  function applyInitResponse(task: UploadTask, init: UploadInitResponse): void {
    task.sessionId = init.sessionId;
    task.storageType = init.storageType;
    if (init.storageType === 'OSS') {
      if (!init.oss) {
        throw new Error('OSS 直传参数缺失，请稍后重试');
      }
      if (task.size > 0 && !init.oss.uploadId) {
        throw new Error('OSS 上传任务缺少 uploadId，请稍后重试');
      }
      task.ossSession = {
        bucket: init.oss.bucket,
        uploadId: init.oss.uploadId,
        objectKey: init.oss.objectKey,
        customDomain: init.oss.customDomain,
        credentials: { ...init.oss.credentials },
      };
    } else if (init.storageType === 'LOCAL') {
      task.ossSession = null;
    } else {
      throw new Error('不支持的存储类型，请稍后重试');
    }
    task.chunkSize = init.chunkSize;
    task.totalChunks = init.totalChunks;
    task.uploadedChunks = [...init.uploadedChunks].sort((a, b) => a - b);
    task.pendingReportChunks = [];
    task.resumedSkipped =
      init.status === 'resumed' && init.uploadedChunks.length > 0 ? init.uploadedChunks.length : 0;
    if (task.size === 0) {
      task.progress = 100;
    } else {
      updateProgress(task);
    }
  }

  async function uploadSingleChunk(
    task: UploadTask,
    chunkIndex: number,
    signal: AbortSignal,
  ): Promise<void> {
    if (!task.sessionId) {
      throw new Error('上传会话尚未创建');
    }
    const start = chunkIndex * task.chunkSize;
    const end = Math.min(task.size, start + task.chunkSize);
    const blob = task.file.slice(start, end);
    const maxRetries = chunkRetryLimit();

    for (let attempt = 0; ; attempt += 1) {
      if (signal.aborted) {
        throw createAbortError();
      }
      try {
        const checksum = await computeChunkMd5(blob, { signal });
        if (signal.aborted) {
          throw createAbortError();
        }
        await putUploadChunk(task.sessionId, chunkIndex, blob, checksum, { signal });
        if (signal.aborted) {
          throw createAbortError();
        }
        markChunkUploaded(task, chunkIndex);
        return;
      } catch (error) {
        if (signal.aborted || isAbortError(error) || axios.isCancel(error)) {
          throw createAbortError();
        }
        if (!shouldRetryChunk(error) || attempt >= maxRetries) {
          throw error;
        }
        await sleepWithAbort(CHUNK_RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
      }
    }
  }

  /**
   * 上报已直传到 OSS 的分片；失败时有限重试后记录到 task.pendingReportChunks 并忽略，
   * 绝不抛错触发分片字节重传（后续续传/complete 由服务端 ListParts 对账恢复）。
   */
  async function reportOssPart(
    task: UploadTask,
    chunkIndex: number,
    size: number,
    checksum: string,
    etag: string,
    signal: AbortSignal,
  ): Promise<void> {
    const sessionId = task.sessionId;
    if (!sessionId) {
      markChunkReportPending(task, chunkIndex);
      return;
    }
    for (let attempt = 0; attempt < PART_REPORT_MAX_ATTEMPTS; attempt += 1) {
      if (signal.aborted) {
        throw createAbortError();
      }
      try {
        await reportUploadPart(sessionId, chunkIndex, { size, checksum, etag }, { signal });
        clearChunkReportPending(task, chunkIndex);
        return;
      } catch (error) {
        if (signal.aborted || isAbortError(error) || axios.isCancel(error)) {
          throw createAbortError();
        }
        if (!shouldRetryPartReport(error) || attempt >= PART_REPORT_MAX_ATTEMPTS - 1) {
          break;
        }
        await sleepWithAbort(PART_REPORT_RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
      }
    }
    if (signal.aborted) {
      throw createAbortError();
    }
    markChunkReportPending(task, chunkIndex);
  }

  async function uploadSingleOssChunk(
    task: UploadTask,
    chunkIndex: number,
    signal: AbortSignal,
  ): Promise<void> {
    if (!task.sessionId) {
      throw new Error('上传会话尚未创建');
    }
    const ossSession = task.ossSession;
    if (!ossSession) {
      throw new Error('OSS 上传会话信息缺失，请稍后重试');
    }
    const uploadId = ossSession.uploadId;
    if (!uploadId) {
      throw new Error('OSS 上传任务缺少 uploadId，请稍后重试');
    }
    const start = chunkIndex * task.chunkSize;
    const end = Math.min(task.size, start + task.chunkSize);
    const blob = task.file.slice(start, end);
    const maxRetries = chunkRetryLimit();
    let checksum = '';
    let etag = '';

    for (let attempt = 0; ; attempt += 1) {
      if (signal.aborted) {
        throw createAbortError();
      }
      try {
        checksum = await computeChunkMd5(blob, { signal });
        if (signal.aborted) {
          throw createAbortError();
        }
        const result = await uploadOssPart({
          bucket: ossSession.bucket,
          customDomain: ossSession.customDomain,
          objectKey: ossSession.objectKey,
          uploadId,
          partNumber: chunkIndex + 1,
          md5Hex: checksum,
          credentials: ossSession.credentials,
          data: blob,
          signal,
        });
        if (signal.aborted) {
          throw createAbortError();
        }
        etag = result.etag;
        break;
      } catch (error) {
        if (signal.aborted || isAbortError(error) || axios.isCancel(error)) {
          throw createAbortError();
        }
        if (!shouldRetryOssPart(error) || attempt >= maxRetries) {
          throw error;
        }
        await sleepWithAbort(CHUNK_RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
      }
    }

    // 分片已成功写入 OSS：立即按成功字节数计入进度，再上报服务端。
    markChunkUploaded(task, chunkIndex);
    await reportOssPart(task, chunkIndex, blob.size, checksum, etag, signal);
  }

  async function uploadChunks(
    task: UploadTask,
    chunkIndices: number[],
    parentSignal: AbortSignal,
  ): Promise<void> {
    if (chunkIndices.length === 0) {
      return;
    }
    const batchController = new AbortController();
    const onParentAbort = (): void => batchController.abort();
    if (parentSignal.aborted) {
      batchController.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    const batchSignal = batchController.signal;
    const queue = [...chunkIndices];
    let cursor = 0;
    let firstError: unknown;
    let hasError = false;

    const worker = async (): Promise<void> => {
      while (!batchSignal.aborted) {
        if (!hasTask(task.id)) {
          return;
        }
        const index = queue[cursor];
        cursor += 1;
        if (index === undefined) {
          return;
        }
        try {
          if (task.storageType === 'OSS') {
            await uploadSingleOssChunk(task, index, batchSignal);
          } else if (task.storageType === 'LOCAL') {
            await uploadSingleChunk(task, index, batchSignal);
          } else {
            throw new Error('不支持的存储类型，请稍后重试');
          }
        } catch (error) {
          if (!hasError) {
            firstError = error;
            hasError = true;
          }
          batchController.abort();
          return;
        }
      }
    };

    const concurrency = Math.min(chunkConcurrency(), queue.length);
    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
    } finally {
      parentSignal.removeEventListener('abort', onParentAbort);
    }

    if (parentSignal.aborted || task.status === 'paused') {
      throw createAbortError();
    }
    if (hasError) {
      throw firstError;
    }
    if (!hasTask(task.id)) {
      throw createAbortError();
    }
  }

  async function executeTask(task: UploadTask, signal: AbortSignal): Promise<void> {
    if (!hasTask(task.id)) {
      throw createAbortError();
    }
    task.errorMessage = '';

    if (!task.fileHash || !task.fingerprint || !task.fileCrc64) {
      task.status = 'hashing';
      task.hashProgress = 0;
      const hashResult = await computeFileFingerprint(task.file, {
        signal,
        onProgress: (loaded, total) => {
          if (hasTask(task.id) && task.status === 'hashing') {
            task.hashProgress = total === 0 ? 100 : Math.floor((loaded / total) * 100);
          }
        },
      });
      if (!hasTask(task.id) || signal.aborted) {
        throw createAbortError();
      }
      if (typeof hashResult.fileCrc64 !== 'string' || hashResult.fileCrc64.length === 0) {
        throw new Error('文件哈希结果缺少 CRC64 校验值，请重试');
      }
      task.fileHash = hashResult.fileHash;
      task.fingerprint = hashResult.fingerprint;
      task.fileCrc64 = hashResult.fileCrc64;
      task.hashProgress = 100;
    }

    if (!hasTask(task.id) || signal.aborted) {
      throw createAbortError();
    }

    const init = await initUpload(
      {
        fileName: task.fileName,
        totalSize: task.size,
        fingerprint: task.fingerprint,
        fileHash: task.fileHash,
        fileCrc64: task.fileCrc64,
      },
      { signal },
    );
    if (!hasTask(task.id) || signal.aborted) {
      throw createAbortError();
    }
    applyInitResponse(task, init);
    task.status = 'uploading';

    await uploadChunks(task, init.missingChunks, signal);
    if (!hasTask(task.id) || signal.aborted) {
      throw createAbortError();
    }
    updateProgress(task);

    let completeFixAttempts = 0;
    for (;;) {
      if (!hasTask(task.id) || signal.aborted) {
        throw createAbortError();
      }
      task.status = 'merging';
      if (task.size === 0 || task.uploadedChunks.length >= task.totalChunks) {
        task.progress = 100;
      }
      try {
        const file = await completeUpload(task.sessionId ?? '', { signal });
        if (!hasTask(task.id)) {
          return;
        }
        task.finalName = file.originalName;
        task.uploadedBytes = task.size;
        task.progress = 100;
        task.pendingReportChunks = [];
        task.errorMessage = '';
        task.status = 'success';
        lastCompletedFile.value = file;
        completedVersion.value += 1;
        return;
      } catch (error) {
        if (!hasTask(task.id) || signal.aborted || isAbortError(error) || axios.isCancel(error)) {
          throw error;
        }
        if (
          isApiError(error) &&
          (error.code === 'UPLOAD_INCOMPLETE' || error.code === 'CHUNK_CORRUPTED')
        ) {
          const missing = extractMissingChunks(error.details);
          completeFixAttempts += 1;
          if (missing.length > 0 && completeFixAttempts <= MAX_COMPLETE_FIX_ATTEMPTS) {
            task.uploadedChunks = task.uploadedChunks.filter((index) => !missing.includes(index));
            updateProgress(task);
            task.status = 'uploading';
            await uploadChunks(task, missing, signal);
            if (!hasTask(task.id) || signal.aborted) {
              throw createAbortError();
            }
            continue;
          }
        }
        throw error;
      }
    }
  }

  async function runTask(task: UploadTask, control: TaskControl): Promise<void> {
    const signal = control.controller.signal;
    try {
      await executeTask(task, signal);
    } catch (error) {
      if (!hasTask(task.id)) {
        return;
      }
      if (isAbortError(error) || signal.aborted) {
        // 仅将仍在运行中的状态标记为暂停；若用户已点击继续（状态已置回 waiting）不覆盖
        if (task.status === 'hashing' || task.status === 'uploading' || task.status === 'merging') {
          task.status = 'paused';
        }
        return;
      }
      task.status = 'error';
      task.errorMessage = describeUploadError(error);
    } finally {
      if (running.get(task.id) === control) {
        running.delete(task.id);
      }
      schedule();
    }
  }

  function schedule(): void {
    const limit = maxFiles();
    for (const task of tasks.value) {
      if (running.size >= limit) {
        break;
      }
      if (task.status !== 'waiting' || running.has(task.id)) {
        continue;
      }
      const control: TaskControl = { controller: new AbortController() };
      running.set(task.id, control);
      void runTask(task, control);
    }
  }

  function addFiles(files: File[] | FileList): AddFilesResult {
    const list = Array.from(files);
    const maxFileSize = configStore.config?.maxFileSize ?? DEFAULT_MAX_FILE_SIZE;
    const addedIds: string[] = [];
    const rejected: RejectedFile[] = [];

    for (const file of list) {
      if (!file.name || file.name.trim().length === 0) {
        rejected.push({ fileName: file.name || '未命名文件', reason: '文件名不能为空' });
        continue;
      }
      if (file.size > maxFileSize) {
        rejected.push({
          fileName: file.name,
          reason: `文件大小超过限制（最大 ${formatFileSize(maxFileSize)}）`,
        });
        continue;
      }
      const duplicate = tasks.value.some(
        (task) =>
          IN_PROGRESS_STATUSES.has(task.status) &&
          task.fileName === file.name &&
          task.size === file.size &&
          task.lastModified === file.lastModified,
      );
      if (duplicate) {
        rejected.push({ fileName: file.name, reason: '该文件正在上传中，请勿重复添加' });
        continue;
      }
      const task: UploadTask = {
        id: createTaskId(),
        file: markRaw(file),
        fileName: file.name,
        size: file.size,
        lastModified: file.lastModified,
        status: 'waiting',
        fingerprint: '',
        fileHash: '',
        fileCrc64: '',
        hashProgress: 0,
        sessionId: null,
        storageType: null,
        ossSession: null,
        chunkSize: 0,
        totalChunks: 0,
        uploadedChunks: [],
        uploadedBytes: 0,
        progress: 0,
        errorMessage: '',
        pendingReportChunks: [],
        retryCount: 0,
        finalName: null,
        resumedSkipped: 0,
        createdAt: Date.now(),
      };
      tasks.value.push(task);
      addedIds.push(task.id);
    }

    if (addedIds.length > 0) {
      schedule();
    }
    return { addedIds, rejected };
  }

  function pauseTask(id: string): void {
    const task = findTask(id);
    if (!task) {
      return;
    }
    if (task.status === 'waiting') {
      task.status = 'paused';
      return;
    }
    if (task.status !== 'hashing' && task.status !== 'uploading') {
      return;
    }
    task.status = 'paused';
    running.get(id)?.controller.abort();
  }

  function resumeTask(id: string): void {
    const task = findTask(id);
    if (!task || task.status !== 'paused') {
      return;
    }
    task.status = 'waiting';
    task.errorMessage = '';
    schedule();
  }

  function retryTask(id: string): void {
    const task = findTask(id);
    if (!task || task.status !== 'error') {
      return;
    }
    task.errorMessage = '';
    task.retryCount += 1;
    task.status = 'waiting';
    schedule();
  }

  async function cancelTask(id: string): Promise<void> {
    const index = tasks.value.findIndex((task) => task.id === id);
    if (index === -1) {
      return;
    }
    const task = tasks.value[index];
    if (!task) {
      return;
    }
    const sessionId = task.sessionId;
    const shouldCancelOnServer = task.status !== 'success' && sessionId !== null;
    running.get(id)?.controller.abort();
    tasks.value.splice(index, 1);
    schedule();
    if (shouldCancelOnServer && sessionId) {
      try {
        await cancelUpload(sessionId);
      } catch {
        // 取消失败不阻塞本地清理（服务端会话由过期清理任务兜底）
      }
    }
  }

  async function removeTask(id: string): Promise<void> {
    const task = findTask(id);
    if (!task) {
      return;
    }
    if (task.status === 'success') {
      tasks.value = tasks.value.filter((item) => item.id !== id);
      return;
    }
    await cancelTask(id);
  }

  function clearCompleted(): void {
    tasks.value = tasks.value.filter((task) => task.status !== 'success');
  }

  return {
    tasks,
    completedVersion,
    lastCompletedFile,
    addFiles,
    pauseTask,
    resumeTask,
    retryTask,
    cancelTask,
    removeTask,
    clearCompleted,
  };
});
