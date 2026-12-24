/// <reference lib="webworker" />
import { computeBlobMd5, computeFileHashAndFingerprint } from './hash-core';
import type { HashWorkerRequest, HashWorkerResponse } from './hash-protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const activeIds = new Set<number>();
const cancelledIds = new Set<number>();

function postMessageSafe(message: HashWorkerResponse): void {
  ctx.postMessage(message);
}

ctx.onmessage = (event: MessageEvent<HashWorkerRequest>): void => {
  const message = event.data;
  if (message.type === 'cancel') {
    // 仅记录仍在处理的任务取消，避免完成后才到达的 cancel 让 id 永久残留。
    if (activeIds.has(message.id)) {
      cancelledIds.add(message.id);
    }
    return;
  }
  const { id } = message;
  activeIds.add(id);
  if (message.type === 'hash-file') {
    void computeFileHashAndFingerprint(message.file, {
      isCancelled: () => cancelledIds.has(id),
      onProgress: (loaded, total) => {
        if (!cancelledIds.has(id)) {
          postMessageSafe({ type: 'progress', id, loaded, total });
        }
      },
    })
      .then((result) => {
        if (cancelledIds.delete(id)) {
          postMessageSafe({ type: 'cancelled', id });
          return;
        }
        postMessageSafe({
          type: 'file-hash',
          id,
          fileHash: result.fileHash,
          fingerprint: result.fingerprint,
          fileCrc64: result.fileCrc64,
        });
      })
      .catch((error: unknown) => {
        const cancelled = cancelledIds.delete(id);
        const errorName = error instanceof Error ? error.name : '';
        if (cancelled || errorName === 'AbortError') {
          postMessageSafe({ type: 'cancelled', id });
          return;
        }
        postMessageSafe({
          type: 'error',
          id,
          message: error instanceof Error ? error.message : '文件哈希计算失败',
        });
      })
      .finally(() => {
        activeIds.delete(id);
      });
    return;
  }

  if (message.type === 'hash-md5') {
    void computeBlobMd5(message.blob, { isCancelled: () => cancelledIds.has(id) })
      .then((checksum) => {
        if (cancelledIds.delete(id)) {
          postMessageSafe({ type: 'cancelled', id });
          return;
        }
        postMessageSafe({ type: 'md5', id, checksum });
      })
      .catch((error: unknown) => {
        const cancelled = cancelledIds.delete(id);
        const errorName = error instanceof Error ? error.name : '';
        if (cancelled || errorName === 'AbortError') {
          postMessageSafe({ type: 'cancelled', id });
          return;
        }
        postMessageSafe({
          type: 'error',
          id,
          message: error instanceof Error ? error.message : '分片校验值计算失败',
        });
      })
      .finally(() => {
        activeIds.delete(id);
      });
  }
};
