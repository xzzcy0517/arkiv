import { Module } from '@nestjs/common';
import { OssModule } from '../storage/oss/oss.module';
import { StsModule } from '../storage/oss/sts.module';
import { OssConfigStatusService } from './oss-config-status.service';
import { OssStsCredentialsService } from './oss-sts-credentials.service';
import { SettingsController } from './settings.controller';
import { StorageConnectionTestService } from './storage-connection-test.service';
import { StorageSettingsService } from './storage-settings.service';
import { StorageTargetController } from './storage-target.controller';
import { SystemSettingsService } from './system-settings.service';

/**
 * 系统设置模块：导出存储模式读写、OSS 配置就绪检查/非敏感快照、上传 STS 凭证签发与
 * 存储连通性测试服务，供上传、健康检查、设置接口等模块显式导入使用；
 * 同时暴露当前上传目标只读接口（GET /api/storage/target）。
 */
@Module({
  imports: [OssModule, StsModule],
  controllers: [SettingsController, StorageTargetController],
  providers: [
    SystemSettingsService,
    OssConfigStatusService,
    OssStsCredentialsService,
    StorageConnectionTestService,
    StorageSettingsService,
  ],
  exports: [
    SystemSettingsService,
    OssConfigStatusService,
    OssStsCredentialsService,
    StorageConnectionTestService,
    StorageSettingsService,
  ],
})
export class SettingsModule {}
