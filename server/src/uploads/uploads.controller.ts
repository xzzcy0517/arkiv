import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { parseBigIntId } from '../common/bigint';
import { unauthenticated } from '../common/errors/app.exception';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { InitUploadDto } from './uploads.dto';
import { UploadInitResult, UploadsService } from './uploads.service';

@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  @Post('init')
  @HttpCode(HttpStatus.OK)
  async init(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: InitUploadDto,
  ): Promise<UploadInitResult> {
    const userId = parseBigIntId(user.id);
    if (!userId) {
      throw unauthenticated('请先登录或登录已过期');
    }
    return this.uploadsService.init(userId, dto);
  }
}
