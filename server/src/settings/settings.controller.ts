import { Controller, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  StorageConnectionTestResult,
  StorageConnectionTestService,
} from './storage-connection-test.service';

@Roles('SUPER_ADMIN')
@Controller('settings')
export class SettingsController {
  constructor(private readonly storageConnectionTest: StorageConnectionTestService) {}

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
