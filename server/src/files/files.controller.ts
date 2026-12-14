import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { FileCategory } from '@prisma/client';
import { Request, Response } from 'express';
import { FileStreamService } from './file-stream.service';
import { DEFAULT_MIME_TYPE } from './file-utils';
import { FileItem } from './file.types';
import { FilesService, FileListResult } from './files.service';
import { ListFilesQueryDto } from './files.dto';

const INLINE_PREVIEW_CATEGORIES = new Set<FileCategory>([
  FileCategory.PDF,
  FileCategory.IMAGE,
  FileCategory.VIDEO,
  FileCategory.AUDIO,
]);

@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly fileStreamService: FileStreamService,
  ) {}

  @Get()
  async list(@Query() query: ListFilesQueryDto): Promise<FileListResult> {
    return this.filesService.list(query);
  }

  @Get(':id')
  async getById(@Param('id') id: string): Promise<FileItem> {
    return this.filesService.getById(id);
  }

  /** 在线预览内联内容：仅 PDF/图片/视频/音频内联，其余类型强制附件 + octet-stream。 */
  @Get(':id/content')
  async content(@Req() req: Request, @Res() res: Response, @Param('id') id: string): Promise<void> {
    const file = await this.filesService.getFileRecord(id);
    if (INLINE_PREVIEW_CATEGORIES.has(file.category)) {
      await this.fileStreamService.serveFile(req, res, file, {
        disposition: 'inline',
        contentType: file.mimeType || DEFAULT_MIME_TYPE,
      });
      return;
    }
    await this.fileStreamService.serveFile(req, res, file, {
      disposition: 'attachment',
      contentType: DEFAULT_MIME_TYPE,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string): Promise<void> {
    await this.filesService.remove(id);
  }

  /** 附件下载：保留原始中文文件名，支持 Range/HEAD。 */
  @Get(':id/download')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') id: string,
  ): Promise<void> {
    const file = await this.filesService.getFileRecord(id);
    await this.fileStreamService.serveFile(req, res, file, {
      disposition: 'attachment',
      contentType: file.mimeType || DEFAULT_MIME_TYPE,
    });
  }
}
