import { mkdtemp, readdir, rm, writeFile, mkdir, utimes } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { AppConfigService } from '../config/app-config.service';
import { LocalDiskStorage } from './local-disk.storage';
import { StorageError } from './storage.types';

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
}

function failingStream(data: Buffer): Readable {
  let sent = false;
  return new Readable({
    read() {
      if (!sent) {
        sent = true;
        this.push(data);
        return;
      }
      this.destroy(new Error('模拟上传中断'));
    },
  });
}

describe('LocalDiskStorage', () => {
  const sessionId = '123e4567-e89b-42d3-a456-426614174000';
  let rootDir: string;
  let storage: LocalDiskStorage;

  beforeEach(async () => {
    rootDir = await mkdtemp(path.join(os.tmpdir(), 'arkiv-storage-'));
    storage = new LocalDiskStorage({ dataDir: rootDir } as AppConfigService);
    await storage.init();
  });

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true });
  });

  it('init 创建 files/chunks/tmp 目录并可写', async () => {
    const entries = await readdir(rootDir);
    expect(entries).toEqual(expect.arrayContaining(['files', 'chunks', 'tmp']));
    await expect(storage.checkWritable()).resolves.toBeUndefined();
    const space = await storage.getDiskSpace();
    expect(space.totalBytes).toBeGreaterThan(0);
    expect(space.availableBytes).toBeGreaterThanOrEqual(0);
  });

  it('分片流式写入、读取、stat 与删除', async () => {
    const payload = Buffer.from('hello arkiv chunk');
    const result = await storage.writeChunk(sessionId, 0, Readable.from([payload]));
    expect(result.size).toBe(payload.length);
    expect(result.storageKey).toBe(`chunks/${sessionId}/0.part`);

    const info = await storage.statChunk(sessionId, 0);
    expect(info?.size).toBe(payload.length);
    expect(await storage.statChunk(sessionId, 1)).toBeNull();

    const readBack = await readAll(storage.createChunkReadStream(sessionId, 0));
    expect(readBack.equals(payload)).toBe(true);

    const ranged = await readAll(
      storage.createChunkReadStream(sessionId, 0, { start: 6, end: 10 }),
    );
    expect(ranged.toString()).toBe('arkiv');

    expect(await storage.deleteChunk(sessionId, 0)).toBe(true);
    expect(await storage.deleteChunk(sessionId, 0)).toBe(false);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
  });

  it('分片写入失败时清理临时文件且不留下目标文件', async () => {
    await expect(
      storage.writeChunk(sessionId, 2, failingStream(Buffer.from('partial'))),
    ).rejects.toThrow('模拟上传中断');
    const dir = path.join(rootDir, 'chunks', sessionId);
    expect(await readdir(dir)).toEqual([]);
  });

  it('deleteSessionChunks 幂等清理整个目录', async () => {
    await storage.writeChunk(sessionId, 0, Readable.from([Buffer.from('a')]));
    await storage.writeChunk(sessionId, 1, Readable.from([Buffer.from('b')]));
    await storage.deleteSessionChunks(sessionId);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    await expect(storage.deleteSessionChunks(sessionId)).resolves.toBeUndefined();
  });

  it('临时合并文件写入、提交最终文件、Range 读取与删除', async () => {
    const payload = Buffer.from('0123456789');
    const temp = await storage.writeTempMerge(sessionId, Readable.from([payload]));
    expect(temp.size).toBe(10);
    expect(temp.storageKey).toMatch(/^tmp\/merge-/);

    const finalKey = await storage.commitTempToFinal(temp.storageKey, '../PDF');
    expect(finalKey).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f-]{36}\.pdf$/);
    expect(await storage.deleteTemp(temp.storageKey)).toBe(false);

    const info = await storage.statFile(finalKey);
    expect(info?.size).toBe(10);

    expect(await readAll(storage.createFileReadStream(finalKey))).toEqual(payload);
    expect(
      (await readAll(storage.createFileReadStream(finalKey, { start: 0, end: 0 }))).toString(),
    ).toBe('0');
    expect(
      (await readAll(storage.createFileReadStream(finalKey, { start: 3, end: 5 }))).toString(),
    ).toBe('345');
    expect((await readAll(storage.createFileReadStream(finalKey, { start: 7 }))).toString()).toBe(
      '789',
    );

    expect(() => storage.createFileReadStream(finalKey, { start: 5, end: 2 })).toThrow(
      StorageError,
    );
    expect(() => storage.createFileReadStream(finalKey, { start: -1 })).toThrow(StorageError);

    expect(await storage.deleteFile(finalKey)).toBe(true);
    expect(await storage.deleteFile(finalKey)).toBe(false);
    expect(await storage.statFile(finalKey)).toBeNull();
  });

  it('清理某会话的临时合并文件', async () => {
    const first = await storage.writeTempMerge(sessionId, Readable.from([Buffer.from('a')]));
    const second = await storage.writeTempMerge(sessionId, Readable.from([Buffer.from('b')]));
    const extra = await storage.writeTempMerge(
      '223e4567-e89b-42d3-a456-426614174000',
      Readable.from([Buffer.from('c')]),
    );
    expect(await storage.deleteTemp(extra.storageKey)).toBe(true);
    expect(await storage.deleteTempMergeFiles(sessionId)).toBe(2);
    expect(await storage.deleteTemp(first.storageKey)).toBe(false);
    expect(await storage.deleteTemp(second.storageKey)).toBe(false);
    expect(await storage.deleteTempMergeFiles(sessionId)).toBe(0);
  });

  it('路径穿越与非法 key 被拒绝', async () => {
    expect(() => storage.createFileReadStream('files/../secret')).toThrow(StorageError);
    expect(() => storage.createFileReadStream('../etc/passwd')).toThrow(StorageError);
    await expect(storage.statFile('files/../../etc/passwd')).rejects.toThrow(StorageError);
    await expect(storage.deleteFile('files/ab/../x')).rejects.toThrow(StorageError);
    await expect(storage.statChunk('../x', 0)).rejects.toThrow(StorageError);
    await expect(storage.writeChunk('../x', 0, Readable.from([Buffer.from('x')]))).rejects.toThrow(
      StorageError,
    );
    await expect(
      storage.writeChunk(sessionId, -1, Readable.from([Buffer.from('x')])),
    ).rejects.toThrow(StorageError);
    await expect(storage.commitTempToFinal('../tmp/evil.part', 'txt')).rejects.toThrow(
      StorageError,
    );
    await expect(storage.deleteTemp('tmp/../files/x')).rejects.toThrow(StorageError);
  });

  it('列出并删除分片会话目录，拒绝非法目录名', async () => {
    const otherSession = '223e4567-e89b-42d3-a456-426614174000';
    await storage.writeChunk(sessionId, 0, Readable.from([Buffer.from('a')]));
    await storage.writeChunk(otherSession, 0, Readable.from([Buffer.from('b')]));
    const dirs = await storage.listChunkSessionDirs();
    expect(dirs).toEqual(expect.arrayContaining([sessionId, otherSession]));
    await storage.deleteChunkSessionDir(sessionId);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    expect(await storage.listChunkSessionDirs()).not.toContain(sessionId);
    await expect(storage.deleteChunkSessionDir('../files')).rejects.toThrow(StorageError);
    await expect(storage.deleteChunkSessionDir('a/b')).rejects.toThrow(StorageError);
    await expect(storage.deleteChunkSessionDir('..')).rejects.toThrow(StorageError);
  });

  it('清理超时临时文件，跳过活跃合并会话并支持限额', async () => {
    const sessionB = '223e4567-e89b-42d3-a456-426614174000';
    const a = await storage.writeTempMerge(sessionId, Readable.from([Buffer.from('a')]));
    const b = await storage.writeTempMerge(sessionB, Readable.from([Buffer.from('b')]));
    const fresh = await storage.writeTempMerge(
      '323e4567-e89b-42d3-a456-426614174000',
      Readable.from([Buffer.from('fresh')]),
    );
    const legacyName = '.writing-legacy.part';
    const tmpDir = path.join(rootDir, 'tmp');
    await writeFile(path.join(tmpDir, legacyName), 'legacy');
    const oldDate = new Date(Date.now() - 60 * 60 * 1000);
    await utimes(path.join(tmpDir, path.basename(a.storageKey)), oldDate, oldDate);
    await utimes(path.join(tmpDir, path.basename(b.storageKey)), oldDate, oldDate);
    await utimes(path.join(tmpDir, legacyName), oldDate, oldDate);

    const cutoff = new Date(Date.now() - 30 * 60 * 1000);
    const active = new Set([sessionB]);
    const removed = await storage.cleanupStaleTempFiles(cutoff, active, 1000);
    expect(removed).toBe(2);
    const entries = await readdir(tmpDir);
    expect(entries).not.toContain(path.basename(a.storageKey));
    expect(entries).not.toContain(legacyName);
    expect(entries).toContain(path.basename(b.storageKey));
    expect(entries).toContain(path.basename(fresh.storageKey));

    // 限额：每次最多删除指定数量
    const c = await storage.writeTempMerge(
      '423e4567-e89b-42d3-a456-426614174000',
      Readable.from([Buffer.from('c')]),
    );
    const d = await storage.writeTempMerge(
      '523e4567-e89b-42d3-a456-426614174000',
      Readable.from([Buffer.from('d')]),
    );
    await utimes(path.join(tmpDir, path.basename(c.storageKey)), oldDate, oldDate);
    await utimes(path.join(tmpDir, path.basename(d.storageKey)), oldDate, oldDate);
    const limited = await storage.cleanupStaleTempFiles(cutoff, new Set(), 1);
    expect(limited).toBe(1);
  });

  it('statChunk 遇到非普通文件报 IO 错误，文件不存在返回 null', async () => {
    await mkdir(path.join(rootDir, 'chunks', sessionId, '0.part'), { recursive: true });
    await expect(storage.statChunk(sessionId, 0)).rejects.toMatchObject({ code: 'IO_ERROR' });
    await writeFile(path.join(rootDir, 'chunks', sessionId, 'ignore'), 'x');
    expect(await storage.statChunk(sessionId, 3)).toBeNull();
  });
});
