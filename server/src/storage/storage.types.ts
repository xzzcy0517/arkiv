import { Readable } from 'node:stream';

/** 存储层错误码（文件不存在通过 null/false 表达，不抛出）。 */
export type StorageErrorCode = 'INVALID_PATH' | 'IO_ERROR' | 'INSUFFICIENT_SPACE' | 'WRITE_FAILED';

/** 存储层统一异常：区分路径非法、IO 错误、空间不足等。 */
export class StorageError extends Error {
  public readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StorageError';
    this.code = code;
  }
}

/** 磁盘文件元信息。 */
export interface StorageFileStat {
  size: number;
  mtimeMs: number;
}

/** 关闭区间 [start, end]，与 HTTP Range / createReadStream 语义一致。 */
export interface StorageReadRange {
  start: number;
  end?: number;
}

/** 分片/临时文件写入结果。 */
export interface StorageWriteResult {
  /** 相对存储根目录的 key（写入数据库） */
  storageKey: string;
  size: number;
}

export interface StorageDiskSpace {
  totalBytes: number;
  availableBytes: number;
}

/**
 * 存储层接口抽象：本地磁盘实现为 LocalDiskStorage，后续可替换为对象存储。
 * 所有 key 均为相对存储根目录的路径，禁止传入用户提供的文件名/路径片段。
 */
export abstract class StorageService {
  /** 初始化目录并检查可写性；启动时调用。 */
  abstract init(): Promise<void>;

  /** 检查存储根目录及子目录可写，失败抛出 StorageError。 */
  abstract checkWritable(): Promise<void>;

  /** 获取磁盘空间信息。 */
  abstract getDiskSpace(): Promise<StorageDiskSpace>;

  // ===== 分片 =====

  /** 将分片源流式写入原子落盘（临时文件 + rename），失败自动清理临时文件。 */
  abstract writeChunk(
    sessionId: string,
    chunkIndex: number,
    source: Readable,
  ): Promise<StorageWriteResult>;

  /** 为已存在的分片创建流式读取流（可选 Range）。 */
  abstract createChunkReadStream(
    sessionId: string,
    chunkIndex: number,
    range?: StorageReadRange,
  ): Readable;

  /** 获取分片文件信息；不存在返回 null，其他 IO 错误抛出 StorageError。 */
  abstract statChunk(sessionId: string, chunkIndex: number): Promise<StorageFileStat | null>;

  /** 删除单个分片文件；返回是否实际删除（不存在返回 false）。 */
  abstract deleteChunk(sessionId: string, chunkIndex: number): Promise<boolean>;

  /** 删除整个上传会话的分片目录（幂等）。 */
  abstract deleteSessionChunks(sessionId: string): Promise<void>;

  /** 列出 chunks 目录下的会话目录名（用于清理磁盘孤儿）。 */
  abstract listChunkSessionDirs(): Promise<string[]>;

  /** 按目录名删除 chunks 下的会话目录（校验路径安全，幂等）。 */
  abstract deleteChunkSessionDir(name: string): Promise<void>;

  // ===== 临时合并文件 =====

  /** 将合并流写入临时目录中的唯一临时文件，失败自动清理。 */
  abstract writeTempMerge(sessionId: string, source: Readable): Promise<StorageWriteResult>;

  /** 将临时合并文件原子移动为最终文件（随机 uuid + 清洗扩展名 + hash 前缀目录）。 */
  abstract commitTempToFinal(tempKey: string, extension: string): Promise<string>;

  /** 删除临时合并文件；返回是否实际删除。 */
  abstract deleteTemp(tempKey: string): Promise<boolean>;

  /** 清理某上传会话遗留的所有临时合并文件，返回清理数量。 */
  abstract deleteTempMergeFiles(sessionId: string): Promise<number>;

  /**
   * 清理 tmp 目录中修改时间早于 cutoff 的残留文件（跳过 activeSessionIds 对应的合并临时文件）。
   * 每次最多删除 maxDelete 个，返回实际删除数量。
   */
  abstract cleanupStaleTempFiles(
    cutoff: Date,
    activeSessionIds: ReadonlySet<string>,
    maxDelete?: number,
  ): Promise<number>;

  // ===== 最终文件 =====

  /** 获取最终文件信息；不存在返回 null。 */
  abstract statFile(storageKey: string): Promise<StorageFileStat | null>;

  /** 读取最终文件内容流，支持 Range（关闭区间）。 */
  abstract createFileReadStream(storageKey: string, range?: StorageReadRange): Readable;

  /** 删除最终文件；返回是否实际删除（不存在返回 false，幂等）。 */
  abstract deleteFile(storageKey: string): Promise<boolean>;

  /** 扫描最终文件目录，返回最多 limit 个文件 key 与 mtimeMs（供清理孤儿文件使用）。 */
  abstract listStoredFiles(limit?: number): Promise<Array<{ storageKey: string; mtimeMs: number }>>;
}
