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
import { File, StorageType } from '@prisma/client';
import { Request, Response } from 'express';
import { AppException, conflict } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { ossSignFailed, storageTypeMismatch } from '../common/errors/storage-errors';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { FileStreamService } from './file-stream.service';
import { isInlinePreviewCategory, requiresServerProxyPreview } from './file-preview-policy';
import { DEFAULT_MIME_TYPE } from './file-utils';
import { FileItem } from './file.types';
import { FilesService, FileListResult } from './files.service';
import { FileSignedUrlQueryDto, ListFilesQueryDto } from './files.dto';
import { OssFileSignedUrlService } from './oss-file-signed-url.service';

export const SVG_PREVIEW_REQUIRES_PROXY_REASON = 'svg_preview_requires_proxy';

/** OSS SVG 服务端代理尚未接入（TODO 7.4）时的明确提示；此分支绝不返回 302 或签发直链。 */
export const OSS_SVG_PROXY_NOT_IMPLEMENTED_MESSAGE =
  'OSS SVG 文件预览必须通过服务端代理访问，当前服务端代理尚未实现，请稍后重试';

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

  /**
   * 在线预览内联内容：
   * - 本地文件保持现有流式响应（仅 PDF/图片/视频/音频内联，其余类型强制附件 + octet-stream）；
   * - OSS 文件 302 到短期签名 URL（按既有内联/附件规则设置响应覆盖参数）；
   *   OSS SVG 必须由服务端代理（TODO 7.4），不得 302 或签发无沙箱直链。
   */
  @Get(':id/content')
  async content(@Req() req: Request, @Res() res: Response, @Param('id') id: string): Promise<void> {
    const file = await this.filesService.getFileRecord(id);
    if (file.storageType === StorageType.OSS) {
      await this.serveOssContent(req, res, file);
      return;
    }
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

  /**
   * 附件下载：
   * - 本地文件保持现有流式下载（保留原始中文文件名，支持 Range/HEAD）；
   * - OSS 文件（含 SVG）302 到 attachment 签名 URL，保留原始中文文件名，不经过 ECS 文件流。
   */
  @Get(':id/download')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') id: string,
  ): Promise<void> {
    const file = await this.filesService.getFileRecord(id);
    if (file.storageType === StorageType.OSS) {
      await this.serveOssDownload(req, res, file);
      return;
    }
    await this.fileStreamService.serveFile(req, res, file, {
      disposition: 'attachment',
      contentType: file.mimeType || DEFAULT_MIME_TYPE,
    });
  }

  /** OSS /content：SVG 走服务端代理占位；其余按本地一致的 inline/attachment 规则 302 到签名 URL。 */
  private async serveOssContent(req: Request, res: Response, file: File): Promise<void> {
    if (requiresServerProxyPreview(file)) {
      // TODO(7.4): 接入 OSS SVG 服务端流式代理（含 CSP sandbox / nosniff / Range）。
      // 当前阶段明确报错，绝不 302 到 OSS 直链或让浏览器无沙箱内联执行 SVG。
      throw new AppException(
        ErrorCode.INTERNAL_ERROR,
        OSS_SVG_PROXY_NOT_IMPLEMENTED_MESSAGE,
        HttpStatus.NOT_IMPLEMENTED,
      );
    }
    const requestId = (req as RequestWithId).id;
    if (isInlinePreviewCategory(file.category)) {
      const result = await this.ossFileSignedUrlService.createSignedUrlForFile(file, 'preview', {
        requestId,
        contentType: file.mimeType || DEFAULT_MIME_TYPE,
      });
      this.redirectToSignedUrl(res, result.url);
      return;
    }
    // 与本地 /content 一致：不可内联预览的类型强制 attachment + application/octet-stream。
    const result = await this.ossFileSignedUrlService.createSignedUrlForFile(file, 'download', {
      requestId,
      contentType: DEFAULT_MIME_TYPE,
    });
    this.redirectToSignedUrl(res, result.url);
  }

  /** OSS /download：始终 302 到 attachment 签名 URL（含 SVG），保留原始中文文件名。 */
  private async serveOssDownload(req: Request, res: Response, file: File): Promise<void> {
    const result = await this.ossFileSignedUrlService.createSignedUrlForFile(file, 'download', {
      requestId: (req as RequestWithId).id,
      contentType: file.mimeType || DEFAULT_MIME_TYPE,
    });
    this.redirectToSignedUrl(res, result.url);
  }

  /**
   * 输出 302 跳转：不返回文件体、不记录签名 URL；禁止缓存；
   * Location 仅使用签名服务校验过的 HTTPS 自定义域名地址，并拒绝含 CR/LF 的头注入值。
   */
  private redirectToSignedUrl(res: Response, url: string): void {
    if (typeof url !== 'string' || url.length === 0 || /[\r\n]/.test(url)) {
      throw ossSignFailed(undefined, { message: '生成的 OSS 访问地址不合法' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Location', url);
    res.status(HttpStatus.FOUND).end();
  }

  private toSignedUrlResponse(result: { url: string; expiresAt: string }): FileSignedUrlResponse {
    return {
      url: result.url,
      expiresAt: result.expiresAt,
      storageType: StorageType.OSS,
    };
  }
}
