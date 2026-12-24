import { Injectable } from '@nestjs/common';
import { File, FileCategory, Prisma, StorageType } from '@prisma/client';
import { parseBigIntId } from '../common/bigint';
import { notFound, validationError } from '../common/errors/app.exception';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { decodeFileCursor, encodeFileCursor } from './file-cursor';
import { escapeLikePattern } from './file-utils';
import { FileItem, toFileItem } from './file.types';
import { ListFilesQueryDto } from './files.dto';
import { StorageDeletionTasksService } from './storage-deletion-tasks.service';

interface RawFileRow {
  id: bigint;
  original_name: string;
  extension: string;
  category: FileCategory;
  mime_type: string;
  size: bigint;
  storage_type: StorageType;
  uploader_id: bigint | null;
  uploader_username: string;
  uploaded_at: Date;
  created_at: Date;
}

export interface FileListResult {
  items: FileItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

@Injectable()
export class FilesService {
  /** 进程内去重：同一 OSS 对象键的立即删除尝试只允许一个后台任务在飞。 */
  private readonly ossDeletionAttemptsInFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly storage: StorageService,
    private readonly deletionTasks: StorageDeletionTasksService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FilesService.name);
  }

  async list(query: ListFilesQueryDto): Promise<FileListResult> {
    const pageSize = query.pageSize ?? this.config.pageSize;
    const keyword = query.keyword?.trim();

    let cursorSql: Prisma.Sql | undefined;
    if (query.cursor !== undefined && query.cursor.length > 0) {
      const cursor = decodeFileCursor(query.cursor);
      if (!cursor) {
        throw validationError('请求参数校验失败', [{ field: 'cursor', message: '游标不合法' }]);
      }
      cursorSql = Prisma.sql`(f.uploaded_at, f.id) < (${cursor.uploadedAt}, ${cursor.id})`;
    }

    const conditions: Prisma.Sql[] = [];
    if (query.category) {
      conditions.push(Prisma.sql`f.category = ${query.category}`);
    }
    if (query.storageType) {
      conditions.push(Prisma.sql`f.storage_type = ${query.storageType}`);
    }
    if (keyword && keyword.length > 0) {
      conditions.push(
        Prisma.sql`f.original_name LIKE ${`%${escapeLikePattern(keyword)}%`} ESCAPE '!'`,
      );
    }
    if (cursorSql) {
      conditions.push(cursorSql);
    }
    const whereSql =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;

    const rows = await this.prisma.$queryRaw<RawFileRow[]>`
      SELECT f.id, f.original_name, f.extension, f.category, f.mime_type, f.size,
             f.storage_type, f.uploader_id, f.uploader_username, f.uploaded_at, f.created_at
      FROM files f
      ${whereSql}
      ORDER BY f.uploaded_at DESC, f.id DESC
      LIMIT ${pageSize + 1}
    `;

    const hasMore = rows.length > pageSize;
    const pageRows = hasMore ? rows.slice(0, pageSize) : rows;
    const items = pageRows.map((row) =>
      toFileItem({
        id: row.id,
        originalName: row.original_name,
        extension: row.extension,
        category: row.category,
        mimeType: row.mime_type,
        size: row.size,
        storageType: row.storage_type,
        uploaderId: row.uploader_id,
        uploaderUsername: row.uploader_username,
        uploadedAt: row.uploaded_at,
        createdAt: row.created_at,
      }),
    );

    let nextCursor: string | null = null;
    if (hasMore && pageRows.length > 0) {
      const last = pageRows[pageRows.length - 1];
      if (last) {
        nextCursor = encodeFileCursor({ uploadedAt: last.uploaded_at, id: last.id });
      }
    }
    return { items, nextCursor, hasMore };
  }

  async getFileRecord(rawId: string): Promise<File> {
    const id = parseBigIntId(rawId);
    if (!id) {
      throw notFound('文件不存在');
    }
    const file = await this.prisma.file.findUnique({ where: { id } });
    if (!file) {
      throw notFound('文件不存在');
    }
    return file;
  }

  async getById(rawId: string): Promise<FileItem> {
    return toFileItem(await this.getFileRecord(rawId));
  }

  /**
   * 删除文件：先原子删除数据库记录（deleteMany），提交后尽力删除磁盘文件；
   * 磁盘删除失败仅记录日志（由清理任务兜底），数据库记录删除后所有访问立即失效。
   */
  async remove(rawId: string): Promise<void> {
    const startedAt = Date.now();
    const id = parseBigIntId(rawId);
    if (!id) {
      throw notFound('文件不存在');
    }
    const file = await this.prisma.file.findUnique({
      where: { id },
      select: { id: true, storageKey: true, storageType: true },
    });
    if (!file) {
      throw notFound('文件不存在');
    }
    if (file.storageType === StorageType.OSS) {
      await this.removeOssFile(file, startedAt);
      return;
    }
    const baseLogFields = {
      fileId: file.id.toString(),
      storageType: file.storageType,
    };
    const deleted = await this.prisma.file.deleteMany({ where: { id: file.id } });
    if (deleted.count === 0) {
      throw notFound('文件不存在');
    }
    try {
      const removed = await this.storage.deleteFile(file.storageKey);
      if (!removed) {
        this.logger.warn(
          {
            ...baseLogFields,
            operation: 'deleteFile',
            storageKey: file.storageKey,
            outcome: 'partial',
            durationMs: Date.now() - startedAt,
          },
          '删除文件记录成功但磁盘文件已不存在',
        );
      }
      this.logger.info(
        {
          ...baseLogFields,
          operation: 'deleteFile',
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '文件删除完成',
      );
    } catch (error) {
      this.logger.warn(
        {
          ...baseLogFields,
          operation: 'deleteFile',
          storageKey: file.storageKey,
          outcome: 'failure',
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '删除磁盘文件失败，已删除数据库记录，将由清理任务兜底',
      );
    }
  }

  /**
   * OSS 文件删除（TODO 8.1）：
   * 1. 同一数据库事务内读取对象键、删除 files 记录并 upsert storage_deletion_tasks
   *    （唯一约束 (storage_type, storage_key) 防重复入队）；并发删除仅一个事务删除成功，
   *    其余 deleteMany 返回 0 并抛 404；
   * 2. 事务提交后以不阻塞响应的方式后台触发 DeleteObject（对象不存在视为成功）：
   *    成功则移除待办任务；失败保留任务并记录脱敏错误与退避时间，接口立即返回 204，
   *    不等待 OSS 慢响应/超时/重试链，也不回滚数据库删除；
   * 3. 后台尝试按对象键进程内去重并完整捕获异常（含未处理 rejection 兜底），
   *    仅使用该文件记录中的精确 storageKey，不触碰其他会话/文件对象。
   */
  private async removeOssFile(
    file: { id: bigint; storageKey: string },
    startedAt: number,
  ): Promise<void> {
    const task = await this.prisma.$transaction(
      async (tx) => {
        const current = await tx.file.findUnique({
          where: { id: file.id },
          select: { id: true, storageKey: true, storageType: true },
        });
        if (!current || current.storageType !== StorageType.OSS) {
          throw notFound('文件不存在');
        }
        const deleted = await tx.file.deleteMany({
          where: { id: current.id, storageType: StorageType.OSS },
        });
        if (deleted.count === 0) {
          throw notFound('文件不存在');
        }
        return {
          ...(await this.upsertDeletionTask(tx, current.storageKey)),
          objectKey: current.storageKey,
        };
      },
      { timeout: 10_000, maxWait: 5_000 },
    );

    this.scheduleOssDeletionAttempt(task.id, task.objectKey, file.id, startedAt);
  }

  /**
   * 后台非阻塞触发 OSS 对象删除尝试：
   * - 不等待 OSS 网络/超时/重试链，删除接口提交事务后立即返回 204；
   * - 同一 storageType+objectKey 在进程内去重，避免重复在飞尝试；
   * - 所有异常（含日志异常）捕获并记录脱敏日志，不产生未处理 Promise rejection；
   * - 失败时待办任务已由服务记录 attempts/last_error/next_retry_at，后续由清理任务重试。
   */
  private scheduleOssDeletionAttempt(
    taskId: bigint,
    objectKey: string,
    fileId: bigint,
    startedAt: number,
  ): void {
    const inFlightKey = `${StorageType.OSS}:${objectKey}`;
    if (this.ossDeletionAttemptsInFlight.has(inFlightKey)) {
      return;
    }
    this.ossDeletionAttemptsInFlight.add(inFlightKey);
    void (async () => {
      try {
        await this.deletionTasks.retryDeletionTask(taskId, {
          trigger: 'file_delete',
          fileId: fileId.toString(),
        });
      } catch (error) {
        try {
          this.logger.warn(
            {
              fileId: fileId.toString(),
              storageType: StorageType.OSS,
              objectKey,
              taskId: taskId.toString(),
              operation: 'deleteOssObject',
              outcome: 'failure',
              err: sanitizeLogErrorReason(error),
              durationMs: Date.now() - startedAt,
            },
            'OSS 文件删除后处理异常，待删除任务已持久化，将由清理任务重试',
          );
        } catch {
          // 日志记录异常也不得逃逸为未处理 rejection
        }
      } finally {
        this.ossDeletionAttemptsInFlight.delete(inFlightKey);
      }
    })().catch(() => undefined);
  }

  /**
   * 事务内入队待删除任务：唯一约束 (storage_type, storage_key) 防止同一对象重复入队；
   * 已存在同对象键任务时复用现有行并保留历史重试次数/错误，交由本次立即尝试决定删除或继续退避。
   */
  private upsertDeletionTask(
    tx: Prisma.TransactionClient,
    objectKey: string,
  ): Promise<{ id: bigint }> {
    return tx.storageDeletionTask.upsert({
      where: {
        storageType_storageKey: {
          storageType: StorageType.OSS,
          storageKey: objectKey,
        },
      },
      create: {
        storageType: StorageType.OSS,
        storageKey: objectKey,
      },
      update: {},
      select: { id: true },
    });
  }
}
