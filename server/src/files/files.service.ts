import { Injectable } from '@nestjs/common';
import { File, FileCategory, Prisma } from '@prisma/client';
import { parseBigIntId } from '../common/bigint';
import { notFound, validationError } from '../common/errors/app.exception';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { decodeFileCursor, encodeFileCursor } from './file-cursor';
import { escapeLikePattern } from './file-utils';
import { FileItem, toFileItem } from './file.types';
import { ListFilesQueryDto } from './files.dto';

interface RawFileRow {
  id: bigint;
  original_name: string;
  extension: string;
  category: FileCategory;
  mime_type: string;
  size: bigint;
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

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
             f.uploader_id, f.uploader_username, f.uploaded_at, f.created_at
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
}
