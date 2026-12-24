import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { StorageType } from '@prisma/client';
import { Request, Response } from 'express';
import { conflict } from '../common/errors/app.exception';
import { storageTypeMismatch } from '../common/errors/storage-errors';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { FileStreamService } from './file-stream.service';
import { isInlinePreviewCategory, requiresServerProxyPreview } from './file-preview-policy';
import { DEFAULT_MIME_TYPE } from './file-utils';
import { FileItem } from './file.types';
import { FilesService, FileListResult } from './files.service';
import { FileSignedUrlQueryDto, ListFilesQueryDto } from './files.dto';
import { OssFileSignedUrlService } from './oss-file-signed-url.service';

export const SVG_PREVIEW_REQUIRES_PROXY_REASON = 'svg_preview_requires_proxy';

export interface FileSignedUrlResponse {
  url: string;
  expiresAt: string;
  storageType: StorageType;
}

@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly fileStreamService: FileStreamService,
    private readonly ossFileSignedUrlService: OssFileSignedUrlService,
  ) {}

  @Get()
  async list(@Query() query: ListFilesQueryDto): Promise<FileListResult> {
    return this.filesService.list(query);
  }

  /**
   * OSS 文件短期签名地址：仅 OSS 文件可用（本地返回 STORAGE_TYPE_MISMATCH）；
   * - preview：PDF/栅格图片/视频/音频内联，无法内联类型强制附件 + octet-stream；
   *   SVG 需服务端代理预览，拒绝直连并提示使用 /content；
   * - download：attachment + RFC 5987 编码的原始文件名；
   * 响应仅返回 url/expiresAt/storageType，禁止缓存且不把签名 URL 写入日志。
   */
  @Get(':id/signed-url')
  @Header('Cache-Control', 'no-store')
  async signedUrl(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: FileSignedUrlQueryDto,
  ): Promise<FileSignedUrlResponse> {
    const file = await this.filesService.getFileRecord(id);
    if (file.storageType !== StorageType.OSS) {
      throw storageTypeMismatch();
    }

    const requestId = (req as RequestWithId).id;
    if (query.purpose === 'preview') {
      if (requiresServerProxyPreview(file)) {
        throw conflict('SVG 文件不支持直连预览，请使用 /api/files/:id/content 服务端代理访问', {
          reason: SVG_PREVIEW_REQUIRES_PROXY_REASON,
          field: 'purpose',
        });
      }
      if (!isInlinePreviewCategory(file.category)) {
        // 与 /content 保持一致：无法内联预览的类型强制附件 + octet-stream，
        // 避免 HTML 等主动内容被浏览器通过 OSS 直链内联渲染。
        const result = await this.ossFileSignedUrlService.createSignedUrlForFile(file, 'download', {
          requestId,
          contentType: DEFAULT_MIME_TYPE,
        });
        return this.toSignedUrlResponse(result);
      }
    }

    const result = await this.ossFileSignedUrlService.createSignedUrlForFile(file, query.purpose, {
      requestId,
    });
    return this.toSignedUrlResponse(result);
  }

  @Get(':id')
  async getById(@Param('id') id: string): Promise<FileItem> {
    return this.filesService.getById(id);
  }

  /** 在线预览内联内容：仅 PDF/图片/视频/音频内联，其余类型强制附件 + octet-stream。 */
  @Get(':id/content')
  async content(@Req() req: Request, @Res() res: Response, @Param('id') id: string): Promise<void> {
    const file = await this.filesService.getFileRecord(id);
    if (isInlinePreviewCategory(file.category)) {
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

  private toSignedUrlResponse(result: { url: string; expiresAt: string }): FileSignedUrlResponse {
    return {
      url: result.url,
      expiresAt: result.expiresAt,
      storageType: StorageType.OSS,
    };
  }
}
