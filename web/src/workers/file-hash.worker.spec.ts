import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { HashFileResponse, HashWorkerRequest, HashWorkerResponse } from './hash-protocol';

interface FakeWorkerScope {
  onmessage: ((event: MessageEvent<HashWorkerRequest>) => void) | null;
  postMessage: ReturnType<typeof vi.fn>;
}

let scope: FakeWorkerScope;

function send(message: HashWorkerRequest): void {
  if (!scope.onmessage) {
    throw new Error('Worker 未注册 onmessage');
  }
  scope.onmessage({ data: message } as MessageEvent<HashWorkerRequest>);
}

function postedMessages(): HashWorkerResponse[] {
  return scope.postMessage.mock.calls.map(([message]) => message as HashWorkerResponse);
}

beforeAll(async () => {
  scope = { onmessage: null, postMessage: vi.fn() };
  vi.stubGlobal('self', scope);
  await import('./file-hash.worker');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  scope.postMessage.mockClear();
});

describe('文件哈希 Worker', () => {
  it('hash-file 返回 fileHash、fingerprint、fileCrc64 并上报统一进度', async () => {
    const file = new File(['123456789'], 'sample.txt', { lastModified: 1700000000000 });
    send({ type: 'hash-file', id: 101, file });

    await vi.waitFor(() => {
      expect(postedMessages().some((m) => m.type === 'file-hash' && m.id === 101)).toBe(true);
    });

    const messages = postedMessages();
    const response = messages.find(
      (m): m is HashFileResponse => m.type === 'file-hash' && m.id === 101,
    );
    const expectedHash = createHash('sha256').update('123456789').digest('hex');
    expect(response).toEqual({
      type: 'file-hash',
      id: 101,
      fileHash: expectedHash,
      fingerprint: createHash('sha256')
        .update(`sample.txt\n9\n1700000000000\n${expectedHash}`)
        .digest('hex'),
      fileCrc64: '11051210869376104954',
    });
    expect(messages.filter((m) => m.type === 'progress' && m.id === 101)).toEqual([
      { type: 'progress', id: 101, loaded: 0, total: 9 },
      { type: 'progress', id: 101, loaded: 9, total: 9 },
    ]);
  });

  it('hash-file 支持取消：收到 cancel 后返回 cancelled 且不返回结果', async () => {
    const file = new File([new Uint8Array(1024 * 1024)], 'cancel.bin');
    send({ type: 'hash-file', id: 102, file });
    send({ type: 'cancel', id: 102 });

    await vi.waitFor(() => {
      expect(postedMessages().some((m) => m.type === 'cancelled' && m.id === 102)).toBe(true);
    });

    const messages = postedMessages();
    expect(messages.some((m) => m.type === 'file-hash' && m.id === 102)).toBe(false);
    expect(messages.some((m) => m.type === 'progress' && m.id === 102)).toBe(false);
  });

  it('任务完成后才到达的 cancel 不会残留并影响后续同 id 任务', async () => {
    const file = new File(['late cancel'], 'late.txt', { lastModified: 1700000000000 });
    send({ type: 'hash-file', id: 104, file });
    await vi.waitFor(() => {
      expect(postedMessages().some((m) => m.type === 'file-hash' && m.id === 104)).toBe(true);
    });

    // 迟到的 cancel 不应写入取消集合；即使后续复用同一 id 也应正常完成
    send({ type: 'cancel', id: 104 });
    send({ type: 'hash-file', id: 104, file });
    await vi.waitFor(() => {
      expect(postedMessages().filter((m) => m.type === 'file-hash' && m.id === 104)).toHaveLength(
        2,
      );
    });
    expect(postedMessages().some((m) => m.type === 'cancelled' && m.id === 104)).toBe(false);
  });

  it('hash-md5 仍返回分片 MD5', async () => {
    const blob = new Blob(['hello arkiv']);
    send({ type: 'hash-md5', id: 103, blob });

    await vi.waitFor(() => {
      expect(postedMessages()).toContainEqual({
        type: 'md5',
        id: 103,
        checksum: createHash('md5').update('hello arkiv').digest('hex'),
      });
    });
  });
});
