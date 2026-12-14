import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, Dirent } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import {
  assertChunkIndex,
  assertFinalStorageKey,
  assertSessionId,
  assertTempMergeKey,
  generateFinalStorageKey,
  generateTempMergeKey,
  resolveWithinRoot,
  sanitizeExtension,
} from './storage-path';
import {
  StorageDiskSpace,
  StorageError,
  StorageFileStat,
  StorageReadRange,
  StorageService,
  StorageWriteResult,
} from './storage.types';

const FILES_DIR = 'files';
const CHUNKS_DIR = 'chunks';
const TMP_DIR = 'tmp';

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

const NODE_FS_ERROR_PATTERN = /^E[A-Z0-9]+$/;

function isNodeFsError(error: unknown): error is NodeJS.ErrnoException {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && NODE_FS_ERROR_PATTERN.test(code);
}

function toStorageError(error: unknown, action: string): StorageError {
  if (error instanceof StorageError) {
    return error;
  }
  if (isNodeFsError(error) && error.code === 'ENOSPC') {
    return new StorageError('INSUFFICIENT_SPACE', '存储空间不足，无法写入文件', {
      cause: error,
    });
  }
  return new StorageError('IO_ERROR', `${action}失败`, { cause: error });
}

function assertValidRange(range?: StorageReadRange): void {
  if (!range) {
    return;
  }
  if (!Number.isSafeInteger(range.start) || range.start < 0) {
    throw new StorageError('INVALID_PATH', '非法的读取范围');
  }
  if (range.end !== undefined && (!Number.isSafeInteger(range.end) || range.end < range.start)) {
    throw new StorageError('INVALID_PATH', '非法的读取范围');
  }
}

@Injectable()
export class LocalDiskStorage extends StorageService implements OnModuleInit {
  private readonly rootDir: string;

  constructor(config: AppConfigService) {
    super();
    this.rootDir = path.resolve(config.dataDir);
  }

  async onModuleInit(): Promise<void> {
    await this.init();
  }

  private dir(name: string): string {
    return path.join(this.rootDir, name);
  }

  async init(): Promise<void> {
    try {
      await Promise.all([
        mkdir(this.dir(FILES_DIR), { recursive: true }),
        mkdir(this.dir(CHUNKS_DIR), { recursive: true }),
        mkdir(this.dir(TMP_DIR), { recursive: true }),
      ]);
    } catch (error) {
      throw new StorageError('IO_ERROR', '初始化数据目录失败，请检查 DATA_DIR 配置与目录权限', {
        cause: error,
      });
    }
    await this.checkWritable();
  }

  async checkWritable(): Promise<void> {
    const dirs = [this.rootDir, this.dir(FILES_DIR), this.dir(CHUNKS_DIR), this.dir(TMP_DIR)];
    try {
      await Promise.all(
        dirs.map(async (dir) => {
          const probe = path.join(dir, `.write-probe-${randomUUID()}`);
          await writeFile(probe, 'ok', 'utf8');
          await unlink(probe);
        }),
      );
    } catch (error) {
      throw new StorageError('IO_ERROR', '数据目录不可写，请检查 DATA_DIR 权限', {
        cause: error,
      });
    }
  }

  async getDiskSpace(): Promise<StorageDiskSpace> {
    try {
      const info = await statfs(this.rootDir);
      return {
        totalBytes: Number(info.blocks) * Number(info.bsize),
        availableBytes: Number(info.bavail) * Number(info.bsize),
      };
    } catch (error) {
      throw new StorageError('IO_ERROR', '获取磁盘空间信息失败', { cause: error });
    }
  }

  private async statPath(absolutePath: string): Promise<StorageFileStat | null> {
    try {
      const info = await stat(absolutePath);
      if (!info.isFile()) {
        throw new StorageError('IO_ERROR', '存储路径不是普通文件');
      }
      return { size: info.size, mtimeMs: info.mtimeMs };
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }
      if (error instanceof StorageError) {
        throw error;
      }
      throw new StorageError('IO_ERROR', '读取文件信息失败', { cause: error });
    }
  }

  private async writeStreamAtomically(
    source: Readable,
    finalPath: string,
    tempPath: string,
    action: string,
  ): Promise<number> {
    try {
      await pipeline(source, createWriteStream(tempPath, { flags: 'wx' }));
      await rename(tempPath, finalPath);
      const info = await stat(finalPath);
      return info.size;
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      if (error instanceof StorageError) {
        throw error;
      }
      if (isNodeFsError(error)) {
        throw toStorageError(error, action);
      }
      // 保留源流抛出的业务异常（例如分片校验失败），由调用方处理
      throw error;
    }
  }

  private chunkDir(sessionId: string): string {
    const safeSessionId = assertSessionId(sessionId);
    return resolveWithinRoot(this.rootDir, `${CHUNKS_DIR}/${safeSessionId}`);
  }

  private chunkPath(sessionId: string, chunkIndex: number): string {
    const safeSessionId = assertSessionId(sessionId);
    const safeIndex = assertChunkIndex(chunkIndex);
    return resolveWithinRoot(this.rootDir, `${CHUNKS_DIR}/${safeSessionId}/${safeIndex}.part`);
  }

  async writeChunk(
    sessionId: string,
    chunkIndex: number,
    source: Readable,
  ): Promise<StorageWriteResult> {
    const safeSessionId = assertSessionId(sessionId);
    const safeIndex = assertChunkIndex(chunkIndex);
    const finalPath = this.chunkPath(safeSessionId, safeIndex);
    const dir = path.dirname(finalPath);
    const storageKey = `${CHUNKS_DIR}/${safeSessionId}/${safeIndex}.part`;
    const tempPath = path.join(dir, `.${safeIndex}.part.tmp-${randomUUID()}`);

    try {
      await mkdir(dir, { recursive: true });
    } catch (error) {
      throw toStorageError(error, '创建分片目录');
    }

    const size = await this.writeStreamAtomically(source, finalPath, tempPath, '写入分片');
    return { storageKey, size };
  }

  createChunkReadStream(sessionId: string, chunkIndex: number, range?: StorageReadRange): Readable {
    assertValidRange(range);
    const absolutePath = this.chunkPath(sessionId, chunkIndex);
    return this.createRangeStream(absolutePath, range);
  }

  async statChunk(sessionId: string, chunkIndex: number): Promise<StorageFileStat | null> {
    return this.statPath(this.chunkPath(sessionId, chunkIndex));
  }

  async deleteChunk(sessionId: string, chunkIndex: number): Promise<boolean> {
    try {
      await unlink(this.chunkPath(sessionId, chunkIndex));
      return true;
    } catch (error) {
      if (isNotFound(error)) {
        return false;
      }
      throw toStorageError(error, '删除分片');
    }
  }

  async deleteSessionChunks(sessionId: string): Promise<void> {
    const dir = this.chunkDir(sessionId);
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      throw new StorageError('IO_ERROR', '删除分片目录失败', { cause: error });
    }
  }

  async listChunkSessionDirs(): Promise<string[]> {
    const chunksDir = this.dir(CHUNKS_DIR);
    let entries: Dirent[];
    try {
      entries = await readdir(chunksDir, { withFileTypes: true });
    } catch (error) {
      if (isNotFound(error)) {
        return [];
      }
      throw new StorageError('IO_ERROR', '读取分片目录失败', { cause: error });
    }
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  }

  async deleteChunkSessionDir(name: string): Promise<void> {
    if (
      typeof name !== 'string' ||
      name.length === 0 ||
      name === '.' ||
      name === '..' ||
      name.includes('/') ||
      name.includes('\\') ||
      name.includes('\0')
    ) {
      throw new StorageError('INVALID_PATH', '非法的分片目录名');
    }
    const dir = resolveWithinRoot(this.rootDir, `${CHUNKS_DIR}/${name}`);
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      throw new StorageError('IO_ERROR', '删除分片目录失败', { cause: error });
    }
  }

  private tempPath(tempKey: string): string {
    const safeKey = assertTempMergeKey(tempKey);
    return resolveWithinRoot(this.rootDir, safeKey);
  }

  async writeTempMerge(sessionId: string, source: Readable): Promise<StorageWriteResult> {
    const tempKey = generateTempMergeKey(sessionId);
    const finalTempPath = resolveWithinRoot(this.rootDir, tempKey);
    const tmpDir = this.dir(TMP_DIR);
    const writingPath = path.join(tmpDir, `.writing-${randomUUID()}.part`);
    try {
      await mkdir(tmpDir, { recursive: true });
    } catch (error) {
      throw toStorageError(error, '创建临时目录');
    }

    const size = await this.writeStreamAtomically(
      source,
      finalTempPath,
      writingPath,
      '写入临时文件',
    );
    return { storageKey: tempKey, size };
  }

  async commitTempToFinal(tempKey: string, extension: string): Promise<string> {
    const sourcePath = this.tempPath(tempKey);
    const finalKey = generateFinalStorageKey(sanitizeExtension(extension));
    const finalPath = resolveWithinRoot(this.rootDir, finalKey);
    try {
      await mkdir(path.dirname(finalPath), { recursive: true });
      await rename(sourcePath, finalPath);
      return finalKey;
    } catch (error) {
      if (isNotFound(error)) {
        throw new StorageError('IO_ERROR', '临时合并文件不存在，无法完成文件保存', {
          cause: error,
        });
      }
      throw toStorageError(error, '保存最终文件');
    }
  }

  async deleteTemp(tempKey: string): Promise<boolean> {
    try {
      await unlink(this.tempPath(tempKey));
      return true;
    } catch (error) {
      if (isNotFound(error)) {
        return false;
      }
      throw toStorageError(error, '删除临时文件');
    }
  }

  async deleteTempMergeFiles(sessionId: string): Promise<number> {
    const safeSessionId = assertSessionId(sessionId);
    const tmpDir = this.dir(TMP_DIR);
    const prefix = `merge-${safeSessionId}-`;
    let entries: string[];
    try {
      entries = await readdir(tmpDir);
    } catch (error) {
      if (isNotFound(error)) {
        return 0;
      }
      throw new StorageError('IO_ERROR', '读取临时目录失败', { cause: error });
    }

    let removed = 0;
    for (const entry of entries) {
      if (!entry.startsWith(prefix)) {
        continue;
      }
      try {
        await unlink(path.join(tmpDir, entry));
        removed += 1;
      } catch (error) {
        if (!isNotFound(error)) {
          throw new StorageError('IO_ERROR', '清理临时文件失败', { cause: error });
        }
      }
    }
    return removed;
  }

  async cleanupStaleTempFiles(
    cutoff: Date,
    activeSessionIds: ReadonlySet<string>,
    maxDelete = 1000,
  ): Promise<number> {
    const tmpDir = this.dir(TMP_DIR);
    let entries: Dirent[];
    try {
      entries = await readdir(tmpDir, { withFileTypes: true });
    } catch (error) {
      if (isNotFound(error)) {
        return 0;
      }
      throw new StorageError('IO_ERROR', '读取临时目录失败', { cause: error });
    }

    const cutoffMs = cutoff.getTime();
    const mergePattern =
      /^merge-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-[0-9a-f]{16}\.part$/i;
    let removed = 0;
    for (const entry of entries) {
      if (removed >= maxDelete) {
        break;
      }
      if (!entry.isFile()) {
        continue;
      }
      const match = mergePattern.exec(entry.name);
      if (match?.[1] && activeSessionIds.has(match[1].toLowerCase())) {
        continue;
      }
      const filePath = path.join(tmpDir, entry.name);
      try {
        const info = await stat(filePath);
        if (!info.isFile() || info.mtimeMs > cutoffMs) {
          continue;
        }
        await unlink(filePath);
        removed += 1;
      } catch (error) {
        if (isNotFound(error)) {
          continue;
        }
        throw new StorageError('IO_ERROR', '清理临时文件失败', { cause: error });
      }
    }
    return removed;
  }

  private createRangeStream(absolutePath: string, range?: StorageReadRange): Readable {
    if (!range) {
      return createReadStream(absolutePath);
    }
    if (range.end === undefined) {
      return createReadStream(absolutePath, { start: range.start });
    }
    return createReadStream(absolutePath, { start: range.start, end: range.end });
  }

  async statFile(storageKey: string): Promise<StorageFileStat | null> {
    const safeKey = assertFinalStorageKey(storageKey);
    return this.statPath(resolveWithinRoot(this.rootDir, safeKey));
  }

  createFileReadStream(storageKey: string, range?: StorageReadRange): Readable {
    assertValidRange(range);
    const safeKey = assertFinalStorageKey(storageKey);
    const absolutePath = resolveWithinRoot(this.rootDir, safeKey);
    return this.createRangeStream(absolutePath, range);
  }

  async listStoredFiles(limit = 5000): Promise<Array<{ storageKey: string; mtimeMs: number }>> {
    const filesDir = this.dir(FILES_DIR);
    let prefixes: Dirent[];
    try {
      prefixes = await readdir(filesDir, { withFileTypes: true });
    } catch (error) {
      if (isNotFound(error)) {
        return [];
      }
      throw new StorageError('IO_ERROR', '读取文件存储目录失败', { cause: error });
    }

    const result: Array<{ storageKey: string; mtimeMs: number }> = [];
    for (const prefix of prefixes) {
      if (result.length >= limit) {
        break;
      }
      if (!prefix.isDirectory()) {
        continue;
      }
      let entries: Dirent[];
      try {
        entries = await readdir(path.join(filesDir, prefix.name), { withFileTypes: true });
      } catch (error) {
        if (isNotFound(error)) {
          continue;
        }
        throw new StorageError('IO_ERROR', '读取文件存储目录失败', { cause: error });
      }
      for (const entry of entries) {
        if (result.length >= limit) {
          break;
        }
        if (!entry.isFile()) {
          continue;
        }
        const storageKey = `${FILES_DIR}/${prefix.name}/${entry.name}`;
        try {
          const info = await stat(path.join(filesDir, prefix.name, entry.name));
          if (!info.isFile()) {
            continue;
          }
          result.push({ storageKey, mtimeMs: info.mtimeMs });
        } catch (error) {
          if (!isNotFound(error)) {
            throw new StorageError('IO_ERROR', '读取文件信息失败', { cause: error });
          }
        }
      }
    }
    return result;
  }

  async deleteFile(storageKey: string): Promise<boolean> {
    const safeKey = assertFinalStorageKey(storageKey);
    const absolutePath = resolveWithinRoot(this.rootDir, safeKey);
    try {
      await unlink(absolutePath);
      return true;
    } catch (error) {
      if (isNotFound(error)) {
        return false;
      }
      throw toStorageError(error, '删除文件');
    }
  }
}
