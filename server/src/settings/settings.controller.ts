import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UpdateStorageModeDto } from './settings.dto';
import { StorageSettingsResponse, StorageSettingsService } from './storage-settings.service';
import {
  StorageConnectionTestResult,
  StorageConnectionTestService,
} from './storage-connection-test.service';

@Roles('SUPER_ADMIN')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly storageConnectionTest: StorageConnectionTestService,
    private readonly storageSettings: StorageSettingsService,
  ) {}

  /**
   * 查询当前存储模式、OSS 配置就绪快照与最后更新信息。
   * 仅超级管理员可访问；响应禁止缓存且不返回任何密钥。
   */
  @Get('storage')
  @Header('Cache-Control', 'no-store')
  getStorageSettings(): Promise<StorageSettingsResponse> {
    return this.storageSettings.getStorageSettings();
  }

  /**
   * 切换当前存储模式（LOCAL | OSS）。
   * 切 OSS 前执行配置校验 + STS AssumeRole + Bucket 探针读写删，失败不修改原设置；
   * 切 LOCAL 始终允许。仅超级管理员可访问；响应禁止缓存且不返回任何密钥。
   */
  @Put('storage')
  @Header('Cache-Control', 'no-store')
  updateStorageSettings(
    @Body() dto: UpdateStorageModeDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StorageSettingsResponse> {
    return this.storageSettings.updateStorageSettings(dto.mode, user);
  }

  /**
   * 测试 OSS 连接：校验配置、短期 STS AssumeRole、Bucket 探针读写删并确保清理。
   * 仅超级管理员可调用；响应禁止缓存且不返回任何密钥/临时凭证/签名 URL。
   */
  @Post('storage/test')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  testStorageConnection(): Promise<StorageConnectionTestResult> {
    return this.storageConnectionTest.testOssConnection();
  }
}
