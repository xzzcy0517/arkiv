import axios from 'axios';
import { computed, markRaw, ref } from 'vue';
import { defineStore } from 'pinia';
import { ApiError, getErrorMessage, isApiError } from '../api/http';
import {
  cancelUpload,
  completeUpload,
  initUpload,
  putUploadChunk,
  refreshUploadCredentials,
  reportUploadPart,
} from '../api/uploads';
import type {
  FileItem,
  StorageType,
  UploadCredentialsResponse,
  UploadInitResponse,
  UploadOssCredentials,
} from '../types';
import { createAbortError, isAbortError, sleepWithAbort } from '../utils/abort';
import { computeChunkMd5, computeFileFingerprint } from '../utils/file-hash';
import { formatFileSize } from '../utils/file';
import { computeAverageUploadSpeed } from '../utils/upload';
import {
  areOssCredentialsEqual,
  isValidOssCredentials,
  pickOssCredentials,
  shouldRefreshOssCredentials,
} from '../utils/oss-credential-refresh';
import { isOssAuthError, isOssUploadError, uploadOssPart } from '../utils/oss-part-upload';
import { useConfigStore } from './config';
import { useStorageStore } from './storage';

/** 系统已切到 OSS，但重新选择同一文件时命中旧本地 ACTIVE 会话继续续传的提示文案。 */
export const LOCAL_RESUME_UNDER_OSS_NOTICE =
  '已有未完成的本地上传会话，已继续续传；如需改用 OSS 请先取消该上传任务';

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
  /** 上传会话过期时间（init 响应返回）；凭证续期不会修改该值。 */
  sessionExpiresAt: string | null;
  uploadedChunks: number[];
  uploadedBytes: number;
  progress: number;
  errorMessage: string;
  /** OSS 分片已直传成功但服务端上报失败的索引，由后续续传/complete 的 ListParts 对账恢复。 */
  pendingReportChunks: number[];
  retryCount: number;
  finalName: string | null;
  resumedSkipped: number;
  /** 跨存储类型续传提示（如目标为 OSS 但续传旧本地会话）；无提示或任务成功后为 null。 */
  resumeNotice: string | null;
  /**
   * 完成阶段失败且可复用原会话直接重试 complete：
   * 用于网络超时/5xx/OSS_COMPLETE_FAILED 等不确定结果，避免重新 init 生成新会话/重复文件；
   * 重新 init、成功或错误不可复用原会话时清零。
   */
  retryCompleteSameSession: boolean;
  createdAt: number;
  /** 本次上传首次开始执行的时间戳（毫秒）；尚未开始为 null。 */
  startedAt: number | null;
  /** 本次上传成功完成的时间戳（毫秒）；未成功为 null。 */
  completedAt: number | null;
  /** 本次上传有效耗时（毫秒，仅成功时记录；不含排队、暂停及失败后等待重试的空闲时间）。 */
  durationMs: number | null;
  /** 平均上传速度（字节/秒，仅成功时记录；0 字节为 0，0ms 极短耗时无法计算为 null）。 */
  averageBytesPerSecond: number | null;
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

interface OssCredentialRefreshFlight {
  taskId: string;
  epoch: number;
  sessionId: string;
  uploadId: string | null;
  objectKey: string;
  promise: Promise<UploadOssCredentials>;
}

export type OssCredentialRefreshReason = 'before-upload' | 'auth-error';

/**
 * 临时凭证续期钩子（5.7 接入）：负责按需刷新任务凭证并返回后续应使用的凭证。
 * - `before-upload`：每次 OSS 分片直传前调用；内置实现检查凭证剩余有效期（默认不足 5 分钟）
 *   并决定是否刷新，并发分片共享同一次刷新 Promise（单飞）；
 * - `auth-error`：分片直传收到 403/鉴权过期类错误时调用，成功返回新凭证后当前分片立即重试一次（不消耗重试次数）。
 * 未自定义时使用内置单飞续期；传入自定义实现可覆盖（由实现方自行处理有效期检查/单飞）；
 * 传入 null 可禁用自动续期（鉴权错误按不可重试错误直接上报）。凭证仅保存在内存任务状态中。
 */
export type OssCredentialRefreshHandler = (
  task: UploadTask,
  context: { reason: OssCredentialRefreshReason; signal: AbortSignal },
) => Promise<UploadOssCredentials>;

interface ProgressUpdateState {
  timer: ReturnType<typeof setTimeout> | null;
  pending: boolean;
  lastAppliedAt: number;
}

interface ActiveTimingState {
  /** 当前连续执行段的开始时间；暂停/失败结算后为 null。 */
  segmentStartedAt: number | null;
  /** 之前各连续执行段累计的有效耗时（毫秒）。 */
  accumulatedMs: number;
}

const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024;
const DEFAULT_UPLOAD_MAX_FILES = 3;
const DEFAULT_CHUNK_CONCURRENCY = 3;
const DEFAULT_CHUNK_RETRY = 3;
export const CHUNK_RETRY_BASE_DELAY_MS = 500;
/** 分片成功进度写入 Pinia 状态的最小间隔；完成/暂停/失败/进入合并前会立即刷新。 */
export const UPLOAD_PROGRESS_THROTTLE_MS = 100;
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

/**
 * 归一化分片索引列表：仅保留合法范围（0 起始、< totalChunks）内的整数并去重升序，
 * 避免服务端重复/越界索引导致同一分片被重复调度上传。
 */
function normalizeChunkIndices(indices: readonly unknown[], totalChunks: number): number[] {
  if (!Array.isArray(indices) || !Number.isSafeInteger(totalChunks) || totalChunks <= 0) {
    return [];
  }
  const result = new Set<number>();
  for (const item of indices) {
    if (typeof item === 'number' && Number.isSafeInteger(item) && item >= 0 && item < totalChunks) {
      result.add(item);
    }
  }
  return [...result].sort((left, right) => left - right);
}

const STORAGE_ERROR_FALLBACK_MESSAGES: Readonly<Record<string, string>> = {
  OSS_STS_FAILED: '获取 OSS 临时凭证失败，请稍后重试',
  OSS_UPLOAD_FAILED: '访问 OSS 服务失败，请稍后重试',
  OSS_COMPLETE_FAILED: '合并 OSS 文件失败，请稍后重试',
  OSS_OBJECT_NOT_FOUND: '文件内容不存在或已失效',
  OSS_PART_LIMIT_EXCEEDED: '文件分片参数超出 OSS 限制，请调整分片配置后重试',
  OSS_PART_INVALID: '分片信息不合法，请重新上传该分片',
  UPLOAD_INCOMPLETE: '上传分片不完整，请点击重试补传缺失分片',
  CHUNK_CORRUPTED: '分片数据损坏，自动补传未完成，请点击重试',
};

/** 服务端返回的中文提示优先保留（可能含安全错误码/RequestId），非中文或空则使用内置中文兜底。 */
function hasChineseMessage(message: string | undefined): message is string {
  return (
    typeof message === 'string' && message.trim().length > 0 && /[\u4e00-\u9fff]/.test(message)
  );
}

function localizedStorageErrorMessage(error: ApiError, fallback: string): string {
  return hasChineseMessage(error.message) ? error.message : fallback;
}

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
    if (
      error.code === 'UPLOAD_INCOMPLETE' ||
      error.code === 'CHUNK_CORRUPTED' ||
      error.code === 'OSS_STS_FAILED' ||
      error.code === 'OSS_UPLOAD_FAILED' ||
      error.code === 'OSS_COMPLETE_FAILED' ||
      error.code === 'OSS_OBJECT_NOT_FOUND' ||
      error.code === 'OSS_PART_LIMIT_EXCEEDED' ||
      error.code === 'OSS_PART_INVALID'
    ) {
      const fallback = STORAGE_ERROR_FALLBACK_MESSAGES[error.code] ?? '上传失败，请稍后重试';
      return localizedStorageErrorMessage(error, fallback);
    }
    return error.message || '上传失败，请稍后重试';
  }
  if (isOssUploadError(error)) {
    if (error.ossCode === 'NoSuchUpload') {
      return 'OSS 上传任务已失效，请点击重试重新上传';
    }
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

/**
 * 完成阶段失败后是否复用原会话直接重试 complete：
 * - 不确定结果（网络错误/超时/5xx）以及服务端明确可重试的 `OSS_COMPLETE_FAILED`、
 *   合并中冲突 `UPLOAD_IN_PROGRESS`：下一次重试直接对同一 `sessionId` 再次调用 complete，
 *   依赖后端幂等返回同一文件（对象已存在/已完成会话），避免重新 init 生成新会话或重复文件；
 * - 缺片/坏片自动补传已耗尽、`FILE_HASH_MISMATCH`、`SESSION_EXPIRED` 等：重新 init 对齐服务端
 *   真实状态或重建会话。
 */
function shouldRetryCompleteOnSameSession(error: unknown): boolean {
  if (!isApiError(error)) {
    return true;
  }
  if (error.code === 'UPLOAD_IN_PROGRESS' || error.code === 'OSS_COMPLETE_FAILED') {
    return true;
  }
  if (
    error.code === 'UPLOAD_INCOMPLETE' ||
    error.code === 'CHUNK_CORRUPTED' ||
    error.code === 'FILE_HASH_MISMATCH' ||
    error.code === 'SESSION_EXPIRED' ||
    error.code === 'STORAGE_TYPE_MISMATCH'
  ) {
    return false;
  }
  if (error.status === undefined) {
    return true;
  }
  return error.status >= 500;
}

/** 已成功分片是否连续覆盖 0..totalChunks-1（0 字节文件要求 totalChunks=0）。 */
function coversAllChunks(task: UploadTask): boolean {
  if (task.totalChunks <= 0) {
    return task.size === 0;
  }
  if (task.uploadedChunks.length < task.totalChunks) {
    return false;
  }
  const uploaded = new Set(task.uploadedChunks);
  for (let index = 0; index < task.totalChunks; index += 1) {
    if (!uploaded.has(index)) {
      return false;
    }
  }
  return true;
}

/** 判断任务是否具备直接复用原会话重试 complete 的完整本地状态。 */
function canReuseSessionForCompleteRetry(task: UploadTask): boolean {
  if (!task.retryCompleteSameSession || !task.sessionId) {
    return false;
  }
  if (task.storageType === 'OSS') {
    if (!task.ossSession) {
      return false;
    }
    if (task.size > 0 && !task.ossSession.uploadId) {
      return false;
    }
  } else if (task.storageType !== 'LOCAL') {
    return false;
  }
  return task.size === 0 || coversAllChunks(task);
}

export const useUploadStore = defineStore('upload', () => {
  const configStore = useConfigStore();
  const storageStore = useStorageStore();
  const tasks = ref<UploadTask[]>([]);
  const completedVersion = ref(0);
  const lastCompletedFile = ref<FileItem | null>(null);
  /** 是否存在未完成任务（等待/哈希/上传/暂停/合并），用于刷新或关闭页面时的离开提示。 */
  const hasUnfinishedTasks = computed(() =>
    tasks.value.some((task) => IN_PROGRESS_STATUSES.has(task.status)),
  );
  const running = new Map<string, TaskControl>();
  const progressStates = new Map<string, ProgressUpdateState>();
  /** 任务有效上传计时（仅存执行期累计值，完成时结算到响应式任务字段）。 */
  const activeTimings = new Map<string, ActiveTimingState>();
  /** OSS 临时凭证单飞续期状态（按任务隔离，仅存内存，随任务取消/重置清理）。 */
  const ossCredentialRefreshFlights = new Map<string, OssCredentialRefreshFlight>();
  /** 任务上传会话代次：每次 init 应用新会话递增，防止晚到的续期响应覆盖新会话/新凭证。 */
  const ossCredentialRefreshEpochs = new Map<string, number>();
  let ossCredentialRefreshHandler: OssCredentialRefreshHandler | null =
    defaultOssCredentialRefreshHandler;

  function findTask(id: string): UploadTask | undefined {
    return tasks.value.find((task) => task.id === id);
  }

  function disposeActiveTiming(taskId: string): void {
    activeTimings.delete(taskId);
  }

  /**
   * 开始或继续一段有效上传计时：任务首次开始时记录 startedAt；
   * 暂停/失败后继续或重试时开启新执行段，之前累计的有效耗时保留。
   */
  function beginActiveTiming(task: UploadTask, now = Date.now()): void {
    if (task.startedAt === null) {
      task.startedAt = now;
    }
    let state = activeTimings.get(task.id);
    if (!state) {
      state = { segmentStartedAt: null, accumulatedMs: 0 };
      activeTimings.set(task.id, state);
    }
    if (state.segmentStartedAt === null) {
      state.segmentStartedAt = now;
    }
  }

  /** 暂停/失败/中止时结束当前执行段并累计有效耗时，不把等待时间计入耗时。 */
  function pauseActiveTiming(taskId: string, now = Date.now()): void {
    const state = activeTimings.get(taskId);
    if (!state || state.segmentStartedAt === null) {
      return;
    }
    state.accumulatedMs += Math.max(0, now - state.segmentStartedAt);
    state.segmentStartedAt = null;
  }

  /** 上传成功时结算本次有效耗时（毫秒）与平均速度，仅记录在响应式任务字段上。 */
  function completeActiveTiming(task: UploadTask, now = Date.now()): void {
    const state = activeTimings.get(task.id);
    let durationMs = 0;
    if (state) {
      if (state.segmentStartedAt !== null) {
        durationMs += Math.max(0, now - state.segmentStartedAt);
        state.segmentStartedAt = null;
      }
      durationMs += Math.max(0, state.accumulatedMs);
      activeTimings.delete(task.id);
    }
    const normalizedDurationMs = Math.max(0, Math.round(durationMs));
    task.completedAt = now;
    task.durationMs = normalizedDurationMs;
    task.averageBytesPerSecond = computeAverageUploadSpeed(task.size, normalizedDurationMs);
  }

  function hasTask(id: string): boolean {
    return tasks.value.some((task) => task.id === id);
  }

  function currentCredentialRefreshEpoch(taskId: string): number {
    return ossCredentialRefreshEpochs.get(taskId) ?? 0;
  }

  function bumpCredentialRefreshEpoch(taskId: string): number {
    const next = currentCredentialRefreshEpoch(taskId) + 1;
    ossCredentialRefreshEpochs.set(taskId, next);
    return next;
  }

  function disposeCredentialRefresh(taskId: string): void {
    ossCredentialRefreshFlights.delete(taskId);
    ossCredentialRefreshEpochs.delete(taskId);
  }

  interface CredentialRefreshTarget {
    taskId: string;
    epoch: number;
    sessionId: string;
    uploadId: string | null;
    objectKey: string;
  }

  function findMatchingCredentialRefreshFlight(
    task: UploadTask,
    ossSession: UploadTaskOssSession,
    sessionId: string,
    epoch: number,
  ): OssCredentialRefreshFlight | undefined {
    const flight = ossCredentialRefreshFlights.get(task.id);
    if (!flight) {
      return undefined;
    }
    if (
      flight.epoch !== epoch ||
      flight.sessionId !== sessionId ||
      flight.uploadId !== ossSession.uploadId ||
      flight.objectKey !== ossSession.objectKey
    ) {
      return undefined;
    }
    return flight;
  }

  function isCurrentCredentialRefreshTarget(
    task: UploadTask,
    target: CredentialRefreshTarget,
  ): boolean {
    if (!hasTask(task.id)) {
      return false;
    }
    if (currentCredentialRefreshEpoch(task.id) !== target.epoch) {
      return false;
    }
    if (task.sessionId !== target.sessionId) {
      return false;
    }
    const ossSession = task.ossSession;
    return (
      ossSession !== null &&
      ossSession.uploadId === target.uploadId &&
      ossSession.objectKey === target.objectKey
    );
  }

  function extractRefreshedCredentials(
    response: UploadCredentialsResponse | null | undefined,
    target: CredentialRefreshTarget,
  ): UploadOssCredentials {
    if (typeof response !== 'object' || response === null) {
      throw new Error('OSS 临时凭证续期响应无效，请稍后重试');
    }
    if (
      response.storageType !== 'OSS' ||
      response.uploadId !== target.uploadId ||
      response.objectKey !== target.objectKey
    ) {
      throw new Error('OSS 临时凭证续期响应与会话不一致，请重试');
    }
    if (!isValidOssCredentials(response.credentials)) {
      throw new Error('OSS 临时凭证续期响应无效，请稍后重试');
    }
    return pickOssCredentials(response.credentials);
  }

  /**
   * 执行默认续期请求并更新任务凭证：
   * - 仅更新 `ossSession.credentials`，不修改 uploadId/objectKey/bucket/customDomain/sessionExpiresAt；
   * - 续期返回前若任务已取消/移除、暂停中止、重新 init（代次变化）或会话关键字段变化，一律丢弃结果；
   * - 会话不存在（404 NOT_FOUND）按 SESSION_EXPIRED 语义提示，便于后续重新 init；
   * - 失败时清除单飞记录，已上传分片保持，任务进入 error 后可手动重试。
   */
  async function performDefaultOssCredentialRefresh(
    task: UploadTask,
    target: CredentialRefreshTarget,
    signal: AbortSignal,
  ): Promise<UploadOssCredentials> {
    try {
      const response = await refreshUploadCredentials(target.sessionId, { signal });
      if (signal.aborted || !isCurrentCredentialRefreshTarget(task, target)) {
        throw createAbortError();
      }
      const nextCredentials = extractRefreshedCredentials(response, target);
      const ossSession = task.ossSession;
      if (
        !ossSession ||
        ossSession.uploadId !== target.uploadId ||
        ossSession.objectKey !== target.objectKey
      ) {
        throw createAbortError();
      }
      ossSession.credentials = nextCredentials;
      return { ...nextCredentials };
    } catch (error) {
      if (signal.aborted || isAbortError(error) || axios.isCancel(error)) {
        throw createAbortError();
      }
      if (isApiError(error) && (error.code === 'NOT_FOUND' || error.status === 404)) {
        throw new ApiError('SESSION_EXPIRED', '上传会话已过期或不存在，请重新上传', 410);
      }
      throw error;
    }
  }

  /**
   * 内置单飞续期实现：
   * - `before-upload`：有效期充足且无在途续期时直接返回当前凭证；不足阈值时发起/加入续期；
   * - `auth-error`：强制续期；若已有同一会话的在途续期则共享同一 Promise，避免并发分片重复刷新。
   */
  function defaultOssCredentialRefreshHandler(
    task: UploadTask,
    context: { reason: OssCredentialRefreshReason; signal: AbortSignal },
  ): Promise<UploadOssCredentials> {
    if (context.signal.aborted) {
      return Promise.reject(createAbortError());
    }
    const sessionId = task.sessionId;
    const ossSession = task.ossSession;
    if (!sessionId || !ossSession) {
      return Promise.reject(new Error('OSS 上传会话信息缺失，请稍后重试'));
    }
    const epoch = currentCredentialRefreshEpoch(task.id);
    const existingFlight = findMatchingCredentialRefreshFlight(task, ossSession, sessionId, epoch);
    if (existingFlight) {
      return existingFlight.promise;
    }
    if (
      context.reason === 'before-upload' &&
      !shouldRefreshOssCredentials(ossSession.credentials)
    ) {
      return Promise.resolve({ ...ossSession.credentials });
    }

    const target: CredentialRefreshTarget = {
      taskId: task.id,
      epoch,
      sessionId,
      uploadId: ossSession.uploadId,
      objectKey: ossSession.objectKey,
    };
    const promise = performDefaultOssCredentialRefresh(task, target, context.signal);
    const flight: OssCredentialRefreshFlight = { ...target, promise };
    ossCredentialRefreshFlights.set(task.id, flight);
    const cleanup = (): void => {
      if (ossCredentialRefreshFlights.get(task.id) === flight) {
        ossCredentialRefreshFlights.delete(task.id);
      }
    };
    void promise.then(cleanup, cleanup);
    return promise;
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

  /** 按当前有效已完成分片集合（去重）计算并写入任务进度（0 字节文件保持既有 100% 语义）。 */
  function applyProgress(task: UploadTask): void {
    let uploadedBytes = 0;
    const counted = new Set<number>();
    for (const index of task.uploadedChunks) {
      if (counted.has(index)) {
        continue;
      }
      counted.add(index);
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

  function disposeProgressState(taskId: string): void {
    const state = progressStates.get(taskId);
    if (!state) {
      return;
    }
    if (state.timer !== null) {
      clearTimeout(state.timer);
    }
    progressStates.delete(taskId);
  }

  /**
   * 立即刷新进度并清除挂起节流定时器。
   * 用于 pause/error/merging/success 等边界，保证状态切换时已传字节数准确。
   */
  function flushProgress(task: UploadTask): void {
    const state = progressStates.get(task.id);
    if (state) {
      if (state.timer !== null) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      state.pending = false;
      state.lastAppliedAt = Date.now();
    }
    if (hasTask(task.id)) {
      applyProgress(task);
    }
  }

  /** 重新对齐进度（init 响应/complete 缺片回退）：立即应用并重置节流窗口。 */
  function resetProgress(task: UploadTask): void {
    disposeProgressState(task.id);
    if (!hasTask(task.id)) {
      return;
    }
    applyProgress(task);
    if (task.size === 0) {
      task.progress = 100;
    }
    progressStates.set(task.id, { timer: null, pending: false, lastAppliedAt: Date.now() });
  }

  /** 分片成功后按节流窗口更新进度，避免并发分片连续完成时高频写状态。 */
  function markChunkUploaded(task: UploadTask, chunkIndex: number): void {
    if (!task.uploadedChunks.includes(chunkIndex)) {
      task.uploadedChunks = [...task.uploadedChunks, chunkIndex].sort((a, b) => a - b);
      scheduleProgressUpdate(task);
    }
  }

  function scheduleProgressUpdate(task: UploadTask): void {
    if (!hasTask(task.id)) {
      return;
    }
    const now = Date.now();
    const state = progressStates.get(task.id);
    if (!state) {
      applyProgress(task);
      progressStates.set(task.id, { timer: null, pending: false, lastAppliedAt: now });
      return;
    }
    if (now - state.lastAppliedAt >= UPLOAD_PROGRESS_THROTTLE_MS) {
      if (state.timer !== null) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      state.pending = false;
      applyProgress(task);
      state.lastAppliedAt = now;
      return;
    }
    state.pending = true;
    if (state.timer === null) {
      const delay = Math.max(1, UPLOAD_PROGRESS_THROTTLE_MS - (now - state.lastAppliedAt));
      state.timer = setTimeout(() => {
        const current = progressStates.get(task.id);
        if (current) {
          current.timer = null;
          current.pending = false;
        }
        if (!hasTask(task.id)) {
          disposeProgressState(task.id);
          return;
        }
        applyProgress(task);
        const latest = progressStates.get(task.id);
        if (latest) {
          latest.lastAppliedAt = Date.now();
        }
      }, delay);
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

  /** 应用 init 响应并返回归一化后的待上传缺失分片索引（0 起始、去重、排除已完成）。 */
  function applyInitResponse(task: UploadTask, init: UploadInitResponse): number[] {
    // 新会话/重新 init：递增代次并丢弃旧续期单飞记录，防止晚到续期覆盖新会话状态。
    bumpCredentialRefreshEpoch(task.id);
    ossCredentialRefreshFlights.delete(task.id);
    task.retryCompleteSameSession = false;
    task.sessionId = init.sessionId;
    task.storageType = init.storageType;
    task.sessionExpiresAt = init.expiresAt;
    // 系统当前目标为 OSS 时继续续传旧本地会话：保留原会话并提示用户可取消后改用 OSS。
    task.resumeNotice =
      init.storageType === 'LOCAL' && init.status === 'resumed' && storageStore.targetMode === 'OSS'
        ? LOCAL_RESUME_UNDER_OSS_NOTICE
        : null;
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
    const totalChunks =
      Number.isSafeInteger(init.totalChunks) && init.totalChunks > 0 ? init.totalChunks : 0;
    // status=created 一定对应新会话（含 NoSuchUpload 自动重建）：忽略任何残留已完成分片，
    // 按新 uploadId/对象键全量上传；仅 resumed 才采用服务端对账后的已完成/缺失分片。
    const uploadedChunks =
      init.status === 'created' ? [] : normalizeChunkIndices(init.uploadedChunks, totalChunks);
    const uploadedSet = new Set(uploadedChunks);
    const missingChunks =
      init.status === 'created'
        ? Array.from({ length: totalChunks }, (_, index) => index)
        : normalizeChunkIndices(init.missingChunks, totalChunks).filter(
            (index) => !uploadedSet.has(index),
          );
    task.chunkSize = init.chunkSize;
    task.totalChunks = totalChunks;
    task.uploadedChunks = uploadedChunks;
    task.pendingReportChunks = [];
    task.resumedSkipped =
      init.status === 'resumed' && uploadedChunks.length > 0 ? uploadedChunks.length : 0;
    resetProgress(task);
    return missingChunks;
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
    let credentials = ossSession.credentials;
    let checksum = '';
    let etag = '';
    let retryAttempt = 0;
    let authRefreshAttempted = false;

    for (;;) {
      if (signal.aborted) {
        throw createAbortError();
      }
      if (ossCredentialRefreshHandler) {
        try {
          // 5.7 凭证续期：上传前检查剩余有效期并按需刷新；与 403 刷新共用同一单飞续期实现。
          const nextCredentials = await ossCredentialRefreshHandler(task, {
            reason: 'before-upload',
            signal,
          });
          if (signal.aborted) {
            throw createAbortError();
          }
          if (nextCredentials) {
            credentials = { ...nextCredentials };
            ossSession.credentials = credentials;
          }
        } catch (error) {
          if (signal.aborted || isAbortError(error) || axios.isCancel(error)) {
            throw createAbortError();
          }
          // 续期失败不消耗分片重试次数，直接交由任务错误处理，保留已上传分片并可手动重试。
          throw error;
        }
      }
      try {
        // 分片 MD5 一旦算出即复用，重试只重传该分片字节，不重复计算哈希。
        if (!checksum) {
          checksum = await computeChunkMd5(blob, { signal });
        }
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
          credentials,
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
        // 4xx 鉴权过期类错误：不消耗重试次数，刷新凭证后重试当前分片一次（有限避免死循环）。
        if (isOssAuthError(error) && !authRefreshAttempted) {
          authRefreshAttempted = true;
          const latestCredentials = task.ossSession?.credentials;
          if (latestCredentials && !areOssCredentialsEqual(latestCredentials, credentials)) {
            // 其他并发分片已完成续期：直接使用最新凭证重试，避免重复刷新。
            credentials = { ...latestCredentials };
            ossSession.credentials = credentials;
            continue;
          }
          if (ossCredentialRefreshHandler) {
            let refreshed: UploadOssCredentials | null;
            try {
              refreshed = await ossCredentialRefreshHandler(task, {
                reason: 'auth-error',
                signal,
              });
            } catch (refreshError) {
              if (signal.aborted || isAbortError(refreshError) || axios.isCancel(refreshError)) {
                throw createAbortError();
              }
              throw refreshError;
            }
            if (signal.aborted) {
              throw createAbortError();
            }
            if (!refreshed) {
              throw error;
            }
            credentials = { ...refreshed };
            ossSession.credentials = credentials;
            continue;
          }
          throw error;
        }
        // 参数/协议/鉴权等 4xx 不可重试错误直接抛出；仅网络/超时/5xx 做指数退避重试。
        if (!shouldRetryOssPart(error) || retryAttempt >= maxRetries) {
          throw error;
        }
        await sleepWithAbort(CHUNK_RETRY_BASE_DELAY_MS * 2 ** retryAttempt, signal);
        retryAttempt += 1;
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
    // 仅调度真正缺失（未在已成功集合中）的合法分片索引，避免重复上传。
    const pending = normalizeChunkIndices(chunkIndices, task.totalChunks).filter(
      (index) => !task.uploadedChunks.includes(index),
    );
    if (pending.length === 0) {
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
    const queue = [...pending];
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
          // 新分片开始前刷新一次进度，保证状态展示与已成功分片对齐（同时尽量合并连续完成）。
          flushProgress(task);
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
    // 上一次完成阶段失败且可复用原会话时：跳过 init/分片上传直接重试 complete，
    // 避免重新 init 创建新会话或对已合并对象重复上传；不可复用时回退原有完整流程。
    const reuseCompleteSession = canReuseSessionForCompleteRetry(task);
    task.retryCompleteSameSession = false;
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

    if (!reuseCompleteSession) {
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
      const missingChunks = applyInitResponse(task, init);
      task.status = 'uploading';

      await uploadChunks(task, missingChunks, signal);
      if (!hasTask(task.id) || signal.aborted) {
        throw createAbortError();
      }
    }

    flushProgress(task);
    disposeProgressState(task.id);

    // OSS 分片上报失败记录在 pendingReportChunks 时不阻塞 complete：服务端以 ListParts
    // 对账恢复真实分片状态；若 complete 仍返回缺片/坏片，再按 details.missingChunks 仅补传对应分片。
    let completeFixAttempts = 0;
    for (;;) {
      if (!hasTask(task.id) || signal.aborted) {
        throw createAbortError();
      }
      task.status = 'merging';
      if (coversAllChunks(task)) {
        task.progress = 100;
      }
      try {
        const file = await completeUpload(task.sessionId ?? '', { signal });
        if (!hasTask(task.id)) {
          return;
        }
        disposeProgressState(task.id);
        task.finalName = file.originalName;
        task.uploadedBytes = task.size;
        task.progress = 100;
        task.pendingReportChunks = [];
        task.retryCompleteSameSession = false;
        task.errorMessage = '';
        // 上传已成功，"如需改用当前目标请先取消"的续传提示不再适用，避免误导用户。
        task.resumeNotice = null;
        completeActiveTiming(task);
        task.status = 'success';
        disposeCredentialRefresh(task.id);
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
          const missing = normalizeChunkIndices(
            extractMissingChunks(error.details),
            task.totalChunks,
          );
          completeFixAttempts += 1;
          if (missing.length > 0 && completeFixAttempts <= MAX_COMPLETE_FIX_ATTEMPTS) {
            // 仅移除服务端判定缺失/损坏的分片并只补传这些分片；进度按剩余有效分片重算，
            // 补传成功后不会重复累计已完成字节。
            task.uploadedChunks = task.uploadedChunks.filter((index) => !missing.includes(index));
            resetProgress(task);
            task.status = 'uploading';
            await uploadChunks(task, missing, signal);
            if (!hasTask(task.id) || signal.aborted) {
              throw createAbortError();
            }
            flushProgress(task);
            disposeProgressState(task.id);
            continue;
          }
        }
        task.retryCompleteSameSession = shouldRetryCompleteOnSameSession(error);
        throw error;
      }
    }
  }

  async function runTask(task: UploadTask, control: TaskControl): Promise<void> {
    const signal = control.controller.signal;
    beginActiveTiming(task);
    try {
      await executeTask(task, signal);
    } catch (error) {
      if (!hasTask(task.id)) {
        disposeProgressState(task.id);
        disposeActiveTiming(task.id);
        return;
      }
      if (isAbortError(error) || signal.aborted) {
        // 仅将仍在运行中的状态标记为暂停；若用户已点击继续（状态已置回 waiting）不覆盖
        if (task.status === 'hashing' || task.status === 'uploading' || task.status === 'merging') {
          task.status = 'paused';
        }
        flushProgress(task);
        disposeProgressState(task.id);
        return;
      }
      task.status = 'error';
      task.errorMessage = describeUploadError(error);
      flushProgress(task);
      disposeProgressState(task.id);
    } finally {
      // 暂停或失败时结束当前计时执行段；成功时计时已在 completeActiveTiming 中结算清理。
      pauseActiveTiming(task.id);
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
        sessionExpiresAt: null,
        uploadedChunks: [],
        uploadedBytes: 0,
        progress: 0,
        errorMessage: '',
        pendingReportChunks: [],
        retryCount: 0,
        finalName: null,
        resumedSkipped: 0,
        resumeNotice: null,
        retryCompleteSameSession: false,
        createdAt: Date.now(),
        startedAt: null,
        completedAt: null,
        durationMs: null,
        averageBytesPerSecond: null,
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
      pauseActiveTiming(id);
      // 任务可能正在 resume/retry 后执行 init（此时状态仍为 waiting），需一并中止。
      running.get(id)?.controller.abort();
      flushProgress(task);
      disposeProgressState(id);
      return;
    }
    if (task.status !== 'hashing' && task.status !== 'uploading') {
      return;
    }
    task.status = 'paused';
    pauseActiveTiming(id);
    running.get(id)?.controller.abort();
    flushProgress(task);
    disposeProgressState(id);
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
    disposeProgressState(id);
    disposeCredentialRefresh(id);
    disposeActiveTiming(id);
    tasks.value.splice(index, 1);
    schedule();
    if (shouldCancelOnServer && sessionId) {
      try {
        // DELETE 成功（含 204 无响应体）即完成；失败/已取消不阻塞本地清理，由服务端过期清理兜底。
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
      disposeProgressState(id);
      disposeCredentialRefresh(id);
      disposeActiveTiming(id);
      tasks.value = tasks.value.filter((item) => item.id !== id);
      return;
    }
    await cancelTask(id);
  }

  function clearCompleted(): void {
    for (const task of tasks.value) {
      if (task.status === 'success') {
        disposeProgressState(task.id);
        disposeCredentialRefresh(task.id);
        disposeActiveTiming(task.id);
      }
    }
    tasks.value = tasks.value.filter((task) => task.status !== 'success');
  }

  /**
   * 覆盖临时凭证续期钩子：默认已启用内置单飞续期；传入自定义实现可替换，
   * 传入 null 可禁用自动续期/403 刷新（鉴权错误直接上报）。
   */
  function setOssCredentialRefreshHandler(handler: OssCredentialRefreshHandler | null): void {
    ossCredentialRefreshHandler = handler;
  }

  return {
    tasks,
    completedVersion,
    lastCompletedFile,
    hasUnfinishedTasks,
    addFiles,
    pauseTask,
    resumeTask,
    retryTask,
    cancelTask,
    removeTask,
    clearCompleted,
    setOssCredentialRefreshHandler,
  };
});
