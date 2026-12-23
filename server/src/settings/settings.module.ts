import { Module } from '@nestjs/common';
import { StsModule } from '../storage/oss/sts.module';
import { OssConfigStatusService } from './oss-config-status.service';
import { OssStsCredentialsService } from './oss-sts-credentials.service';
import { SystemSettingsService } from './system-settings.service';

/**
 * 系统设置模块：导出存储模式读写、OSS 配置就绪检查/非敏感快照与上传 STS 凭证签发服务，
 * 供上传、健康检查、设置接口等模块显式导入使用。
 * 后续存储设置接口（1.4+）在同一模块内扩展。
 */
@Module({
  imports: [StsModule],
  providers: [SystemSettingsService, OssConfigStatusService, OssStsCredentialsService],
  exports: [SystemSettingsService, OssConfigStatusService, OssStsCredentialsService],
})
export class SettingsModule {}
