import { pipeline } from 'node:stream/promises';
import { Injectable } from '@nestjs/common';
import { File } from '@prisma/client';
import { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { parseBigIntId } from '../common/bigint';
import { notFound } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { buildContentDisposition } from './content-disposition';
import { FILE_CONTENT_SECURITY_POLICY } from './file-preview-policy';
import { parseRangeHeader } from './range';

export interface StreamFileOptions {
  disposition: 'inline' | 'attachment';
  contentType: string;
}

@Injectable()
export class FileStreamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FileStreamService.name);
  }

  /** 按文件 ID 查询记录并输出流式响应（支持 Range / HEAD / ETag）。 */
  async serveFileById(
    req: Request,
    res: Response,
    rawId: string,
    options: StreamFileOptions,
  ): Promise<void> {
    const id = parseBigIntId(rawId);
    if (!id) {
      throw notFound('文件不存在');
    }
    const file = await this.prisma.file.findUnique({ where: { id } });
    if (!file) {
      throw notFound('文件不存在');
    }
    await this.serveFile(req, res, file, options);
  }

  /** 输出单个文件记录的流式响应。 */
  async serveFile(
    req: Request,
    res: Response,
    file: File,
    options: StreamFileOptions,
  ): Promise<void> {
    const stat = await this.storage.statFile(file.storageKey);
    if (!stat) {
      this.logger.error(
        {
          fileId: file.id.toString(),
          storageType: file.storageType,
          requestId: (req as { id?: string }).id,
          outcome: 'failure',
        },
        '文件记录存在但磁盘文件缺失',
      );
      throw notFound('文件内容不存在或已被移除');
    }

    const actualSize = stat.size;
    const dbSize = Number(file.size);
    if (dbSize !== actualSize) {
      this.logger.warn(
        {
          fileId: file.id.toString(),
          storageType: file.storageType,
          requestId: (req as { id?: string }).id,
          dbSize,
          diskSize: actualSize,
          outcome: 'warning',
        },
        '文件磁盘大小与数据库记录不一致，按磁盘实际大小处理',
      );
    }

    const etag = `"${file.id.toString()}-${actualSize}-${Math.floor(stat.mtimeMs)}"`;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', FILE_CONTENT_SECURITY_POLICY);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('ETag', etag);
    res.setHeader('Accept-Ranges', 'bytes');

    const rawRange: unknown = req.headers.range;
    const rangeSource = typeof rawRange === 'string' ? rawRange : undefined;
    const parsedRange = parseRangeHeader(rangeSource, actualSize);

    if (parsedRange.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${actualSize}`);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(416).json({
        code: ErrorCode.RANGE_NOT_SATISFIABLE,
        message: '请求的范围无法满足',
      });
      return;
    }

    if (
      parsedRange.kind === 'none' &&
      typeof req.headers['if-none-match'] === 'string' &&
      req.headers['if-none-match'] === etag
    ) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', options.contentType);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(options.disposition, file.originalName),
    );

    const status = parsedRange.kind === 'range' ? 206 : 200;
    const start = parsedRange.kind === 'range' ? parsedRange.start : undefined;
    const end = parsedRange.kind === 'range' ? parsedRange.end : undefined;
    const contentLength = parsedRange.kind === 'range' ? parsedRange.length : actualSize;

    if (parsedRange.kind === 'range') {
      res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${actualSize}`);
    }
    res.setHeader('Content-Length', String(contentLength));
    res.status(status);

    if (req.method === 'HEAD' || contentLength === 0) {
      res.end();
      return;
    }

    const stream =
      start !== undefined
        ? this.storage.createFileReadStream(file.storageKey, { start, end })
        : this.storage.createFileReadStream(file.storageKey);

    try {
      await pipeline(stream, res);
    } catch (error) {
      if (!res.headersSent) {
        throw error;
      }
      if (!res.destroyed) {
        res.destroy();
      }
    }
  }
}
