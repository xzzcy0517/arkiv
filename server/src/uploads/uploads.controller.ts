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
import { unauthenticated } from '../common/errors/app.exception';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { InitUploadDto } from './uploads.dto';
import { UploadCompleteResult } from './uploads-complete.types';
import {
  OssPartReportResult,
  UploadChunkResult,
  UploadCredentialsResult,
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

  /**
   * 为 OSS 上传会话重新签发同一对象键的短期 STS 凭证（临时凭证续期）。
   * 仅 OSS ACTIVE 未过期会话可用；不返回新 uploadId、不改变对象键、不延长会话过期时间。
   * 响应禁止缓存，临时凭证不落库、不写日志。
   */
  @Post(':sessionId/credentials')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async renewCredentials(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ): Promise<UploadCredentialsResult> {
    return this.uploadsService.renewCredentials(requireUserId(user), sessionId);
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

  /**
   * 确认上传完成：按会话 storageType 分发（LOCAL 流式合并、OSS 走 OSS 完成服务）。
   * 本地与 OSS 共用归属、状态机、条件更新与并发互斥保护。
   */
  @Post(':sessionId/complete')
  @HttpCode(HttpStatus.OK)
  async complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ): Promise<UploadCompleteResult> {
    return this.uploadsService.complete(requireUserId(user), sessionId);
  }

  /**
   * 接收本地二进制分片（仅本地会话）。
   * 会话归属、存储类型与状态检查在 service 内按顺序执行；OSS 会话返回
   * `STORAGE_TYPE_MISMATCH`，不写记录也不触碰磁盘。
   */
  @Put(':sessionId/chunks/:index')
  async uploadChunk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Param('index') indexRaw: string,
    @Req() req: Request,
  ): Promise<UploadChunkResult> {
    return this.uploadsService.uploadChunk(requireUserId(user), sessionId, indexRaw, req);
  }

  /**
   * 上报已直传到 OSS 的分片（仅 OSS 会话）。
   * 索引/请求体校验由 service 在会话归属、存储类型与状态检查之后执行，
   * 确保本地会话、状态错误与非本人场景返回对应语义。
   */
  @Put(':sessionId/parts/:index')
  async reportOssPart(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Param('index') indexRaw: string,
    @Body() body: unknown,
  ): Promise<OssPartReportResult> {
    return this.uploadsService.reportOssPart(requireUserId(user), sessionId, indexRaw, body);
  }
}
