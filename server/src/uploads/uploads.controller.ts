import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { parseBigIntId } from '../common/bigint';
import { badRequest, unauthenticated } from '../common/errors/app.exception';
import { AuthenticatedUser } from '../auth/auth.types';
import { FileItem } from '../files/file.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { InitUploadDto } from './uploads.dto';
import {
  UploadChunkResult,
  UploadInitResult,
  UploadSessionQueryResult,
  UploadsService,
} from './uploads.service';

function requireUserId(user: AuthenticatedUser): bigint {
  const userId = parseBigIntId(user.id);
  if (!userId) {
    throw unauthenticated('请先登录或登录已过期');
  }
  return userId;
}

function parseChunkIndex(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) {
    throw badRequest('分片序号不合法');
  }
  const index = Number(raw);
  if (!Number.isSafeInteger(index)) {
    throw badRequest('分片序号不合法');
  }
  return index;
}

@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  /**
   * 创建或续传上传会话；OSS 会话响应包含短期 STS 临时凭证，禁止任何缓存。
   */
  @Post('init')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async init(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: InitUploadDto,
  ): Promise<UploadInitResult> {
    return this.uploadsService.init(requireUserId(user), dto);
  }

  @Get(':sessionId')
  async getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ): Promise<UploadSessionQueryResult> {
    return this.uploadsService.getSession(requireUserId(user), sessionId);
  }

  @Delete(':sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ): Promise<void> {
    await this.uploadsService.cancel(requireUserId(user), sessionId);
  }

  @Post(':sessionId/complete')
  @HttpCode(HttpStatus.OK)
  async complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ): Promise<FileItem> {
    return this.uploadsService.complete(requireUserId(user), sessionId);
  }

  @Put(':sessionId/chunks/:index')
  async uploadChunk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Param('index') indexRaw: string,
    @Req() req: Request,
  ): Promise<UploadChunkResult> {
    const chunkIndex = parseChunkIndex(indexRaw);
    return this.uploadsService.uploadChunk(requireUserId(user), sessionId, chunkIndex, req);
  }
}
