import { Module } from '@nestjs/common';
import { OssConfigStatusService } from './oss-config-status.service';
import { SystemSettingsService } from './system-settings.service';

/**
 * 系统设置模块：导出存储模式读写与 OSS 配置就绪检查/非敏感快照服务，
 * 供上传、健康检查、设置接口等模块显式导入使用。
 * 后续存储设置接口（1.4+）在同一模块内扩展。
 */
@Module({
  providers: [SystemSettingsService, OssConfigStatusService],
  exports: [SystemSettingsService, OssConfigStatusService],
})
export class SettingsModule {}
