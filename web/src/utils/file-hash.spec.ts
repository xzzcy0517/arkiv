import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  HashFileRequest,
  HashMd5Request,
  HashWorkerRequest,
  HashWorkerResponse,
} from '../workers/hash-protocol';

/**
 * 仅模拟浏览器 Worker 的消息通道，不加载真实 Worker 文件；
 * 用于验证主线程封装（worker 复用、异常重建、取消、释放与 fileCrc64 透传）。
 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  static nextPostMessageError: Error | null = null;

  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  postMessage = vi.fn((message: unknown) => {
    void message;
    if (FakeWorker.nextPostMessageError) {
      const error = FakeWorker.nextPostMessageError;
      FakeWorker.nextPostMessageError = null;
      throw error;
    }
  });

  terminate = vi.fn();

  constructor(
    public readonly url: URL,
    public readonly options?: WorkerOptions,
  ) {
    FakeWorker.instances.push(this);
  }

  emit(message: HashWorkerResponse): void {
    this.onmessage?.({ data: message } as MessageEvent);
  }

  emitError(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  emitMessageError(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

import { computeChunkMd5, computeFileFingerprint, terminateHashWorker } from './file-hash';

const FILE_HASH = 'a'.repeat(64);
const FINGERPRINT = 'b'.repeat(64);
const FILE_CRC64 = '11051210869376104954';

function makeFile(name = 'sample.bin', content = 'hello'): File {
  return new File([content], name, { lastModified: 1700000000000 });
}

function posted(worker: FakeWorker): HashWorkerRequest[] {
  return worker.postMessage.mock.calls.map(([message]) => message as HashWorkerRequest);
}

function postedFileJob(worker: FakeWorker, offset = 0): HashFileRequest {
  const request = posted(worker)[offset];
  if (!request || request.type !== 'hash-file') {
    throw new Error('未找到 hash-file 请求');
  }
  return request;
}

function postedMd5Job(worker: FakeWorker, offset = 0): HashMd5Request {
  const request = posted(worker)[offset];
  if (!request || request.type !== 'hash-md5') {
    throw new Error('未找到 hash-md5 请求');
  }
  return request;
}

function fileHashMessage(id: number, fileCrc64 = FILE_CRC64): HashWorkerResponse {
  return {
    type: 'file-hash',
    id,
    fileHash: FILE_HASH,
    fingerprint: FINGERPRINT,
    fileCrc64,
  };
}

describe('哈希客户端封装（utils/file-hash）', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    FakeWorker.nextPostMessageError = null;
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    terminateHashWorker();
    vi.unstubAllGlobals();
  });

  it('computeFileFingerprint 返回含 fileCrc64 的结果、透传进度并清理监听', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const file = makeFile();
    const promise = computeFileFingerprint(file, {
      signal: controller.signal,
      onProgress,
    });

    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0]!;
    expect(worker.options).toEqual({ type: 'module' });
    const request = postedFileJob(worker);
    expect(request.file).toBe(file);

    worker.emit({ type: 'progress', id: request.id, loaded: 3, total: 5 });
    expect(onProgress).toHaveBeenCalledWith(3, 5);

    worker.emit(fileHashMessage(request.id));
    await expect(promise).resolves.toEqual({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });

    // 已结束任务的信号监听与待处理项已清理：取消不再发送 cancel，迟到的进度/结果被忽略
    controller.abort();
    worker.emit({ type: 'progress', id: request.id, loaded: 5, total: 5 });
    worker.emit(fileHashMessage(request.id));
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(posted(worker)).toHaveLength(1);
  });

  it('多个任务共用同一 Worker 并按 id 路由结果与进度', async () => {
    const progressA = vi.fn();
    const progressB = vi.fn();
    const filePromise = computeFileFingerprint(makeFile('a.bin'), { onProgress: progressA });
    const md5Blob = new Blob(['chunk']);
    const md5Promise = computeChunkMd5(md5Blob, { onProgress: progressB });

    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0]!;
    const [fileJob, md5Job] = posted(worker);
    if (!fileJob || fileJob.type !== 'hash-file' || !md5Job || md5Job.type !== 'hash-md5') {
      throw new Error('任务请求类型不符合预期');
    }
    expect(md5Job.blob).toBe(md5Blob);
    expect(fileJob.id).not.toBe(md5Job.id);

    worker.emit({ type: 'progress', id: md5Job.id, loaded: 2, total: 5 });
    expect(progressA).not.toHaveBeenCalled();
    expect(progressB).toHaveBeenCalledWith(2, 5);

    worker.emit({ type: 'md5', id: md5Job.id, checksum: 'c'.repeat(32) });
    await expect(md5Promise).resolves.toBe('c'.repeat(32));

    worker.emit(fileHashMessage(fileJob.id));
    await expect(filePromise).resolves.toEqual({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });
  });

  it('computeChunkMd5 保持原有 MD5 协议', async () => {
    const promise = computeChunkMd5(new Blob(['hello arkiv']));
    const worker = FakeWorker.instances[0]!;
    const request = postedMd5Job(worker);
    worker.emit({ type: 'md5', id: request.id, checksum: 'd'.repeat(32) });
    await expect(promise).resolves.toBe('d'.repeat(32));
  });

  it('取消：发送 cancel、拒绝 AbortError，且迟到消息不再触发回调', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const promise = computeFileFingerprint(makeFile(), {
      signal: controller.signal,
      onProgress,
    });
    const worker = FakeWorker.instances[0]!;
    const request = postedFileJob(worker);
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });

    controller.abort();
    await assertion;

    expect(posted(worker)).toEqual([request, { type: 'cancel', id: request.id }]);
    expect(worker.terminate).not.toHaveBeenCalled();

    worker.emit({ type: 'progress', id: request.id, loaded: 1, total: 5 });
    worker.emit(fileHashMessage(request.id));
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('已取消的 signal 直接拒绝且不创建 Worker', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      computeFileFingerprint(makeFile(), { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('Worker 返回 error 消息时拒绝任务但保留 Worker，后续任务仍可用', async () => {
    const promise = computeFileFingerprint(makeFile());
    const worker = FakeWorker.instances[0]!;
    const request = postedFileJob(worker);
    const assertion = expect(promise).rejects.toThrow('读取文件失败');

    worker.emit({ type: 'error', id: request.id, message: '读取文件失败' });
    await assertion;
    expect(worker.terminate).not.toHaveBeenCalled();

    const nextPromise = computeFileFingerprint(makeFile('next.bin'));
    expect(FakeWorker.instances).toHaveLength(1);
    const nextRequest = postedFileJob(worker, 1);
    worker.emit(fileHashMessage(nextRequest.id, '0'));
    await expect(nextPromise).resolves.toEqual({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: '0',
    });
  });

  it.each([
    ['缺少 fileCrc64', {}],
    ['非十进制', { fileCrc64: 'not-a-crc' }],
    ['带前导零', { fileCrc64: '01' }],
    ['超出无符号 64 位', { fileCrc64: '18446744073709551616' }],
  ])('Worker 返回无效 file-hash 结果（%s）时拒绝该任务', async (_label, override) => {
    const promise = computeFileFingerprint(makeFile());
    const worker = FakeWorker.instances[0]!;
    const request = postedFileJob(worker);
    const assertion = expect(promise).rejects.toThrow('哈希计算线程返回了无效的结果');
    const message = {
      type: 'file-hash',
      id: request.id,
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      ...override,
    } as unknown as HashWorkerResponse;

    worker.emit(message);
    await assertion;
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it('Worker 返回无效 md5 结果时拒绝任务', async () => {
    const promise = computeChunkMd5(new Blob(['x']));
    const worker = FakeWorker.instances[0]!;
    const request = postedMd5Job(worker);
    const assertion = expect(promise).rejects.toThrow('哈希计算线程返回了无效的结果');
    worker.emit({ type: 'md5', id: request.id } as unknown as HashWorkerResponse);
    await assertion;
  });

  it('Worker 运行时异常：拒绝全部待处理任务、终止旧实例并释放，下次调用自动重建', async () => {
    const first = computeFileFingerprint(makeFile('first.bin'));
    const second = computeChunkMd5(new Blob(['chunk']));
    const worker = FakeWorker.instances[0]!;
    const firstAssertion = expect(first).rejects.toThrow('哈希计算线程异常：worker crashed');
    const secondAssertion = expect(second).rejects.toThrow('哈希计算线程异常：worker crashed');

    worker.emitError('worker crashed');
    await Promise.all([firstAssertion, secondAssertion]);

    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    expect(worker.onmessageerror).toBeNull();
    expect(() => worker.emit(fileHashMessage(1))).not.toThrow();

    const next = computeFileFingerprint(makeFile('rebuilt.bin'));
    expect(FakeWorker.instances).toHaveLength(2);
    const rebuilt = FakeWorker.instances[1]!;
    expect(rebuilt).not.toBe(worker);
    const request = postedFileJob(rebuilt);
    rebuilt.emit(fileHashMessage(request.id));
    await expect(next).resolves.toEqual({
      fileHash: FILE_HASH,
      fingerprint: FINGERPRINT,
      fileCrc64: FILE_CRC64,
    });
  });

  it('Worker 消息异常同样拒绝任务、释放旧实例并自动重建', async () => {
    const promise = computeFileFingerprint(makeFile());
    const worker = FakeWorker.instances[0]!;
    const assertion = expect(promise).rejects.toThrow('哈希计算线程消息异常');
    worker.emitMessageError();
    await assertion;
    expect(worker.terminate).toHaveBeenCalledTimes(1);

    const next = computeFileFingerprint(makeFile('next.bin'));
    expect(FakeWorker.instances).toHaveLength(2);
    const request = postedFileJob(FakeWorker.instances[1]!);
    FakeWorker.instances[1]!.emit(fileHashMessage(request.id));
    await expect(next).resolves.toMatchObject({ fileCrc64: FILE_CRC64 });
  });

  it('terminateHashWorker 拒绝待处理任务、终止并释放 Worker，之后自动重建', async () => {
    const promise = computeFileFingerprint(makeFile());
    const worker = FakeWorker.instances[0]!;
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'AbortError',
      message: '哈希计算线程已终止',
    });

    terminateHashWorker();
    await assertion;
    expect(worker.terminate).toHaveBeenCalledTimes(1);

    const next = computeFileFingerprint(makeFile('after-terminate.bin'));
    expect(FakeWorker.instances).toHaveLength(2);
    const rebuilt = FakeWorker.instances[1]!;
    const request = postedFileJob(rebuilt);
    rebuilt.emit(fileHashMessage(request.id));
    await expect(next).resolves.toMatchObject({ fileCrc64: FILE_CRC64 });
  });

  it('postMessage 失败时拒绝任务并清理信号监听与待处理项，不泄漏', async () => {
    FakeWorker.nextPostMessageError = new Error('无法向 Worker 发送请求');
    const controller = new AbortController();
    await expect(computeFileFingerprint(makeFile(), { signal: controller.signal })).rejects.toThrow(
      '无法向 Worker 发送请求',
    );

    const worker = FakeWorker.instances[0]!;
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    controller.abort();
    expect(worker.postMessage).toHaveBeenCalledTimes(1);

    const next = computeFileFingerprint(makeFile('next.bin'));
    const request = postedFileJob(worker, 1);
    worker.emit(fileHashMessage(request.id));
    await expect(next).resolves.toMatchObject({ fileCrc64: FILE_CRC64 });
  });
});
