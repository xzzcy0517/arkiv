import { Module } from '@nestjs/common';
import { SystemSettingsService } from './system-settings.service';

/**
 * 系统设置模块：导出存储模式读写服务，供上传、健康检查、设置接口等模块显式导入使用。
 * 后续存储设置接口（1.2+）在同一模块内扩展。
 */
@Module({
  providers: [SystemSettingsService],
  exports: [SystemSettingsService],
})
export class SettingsModule {}
