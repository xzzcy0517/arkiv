import { Controller, Get, Header } from '@nestjs/common';
import { SystemSettingsService, type StorageMode } from './system-settings.service';

/**
 * 当前上传目标只读响应：仅包含存储模式，
 * 不包含 Bucket、Endpoint、AccessKey、Role ARN、缺失变量等任何 OSS 配置信息。
 */
export interface StorageTargetResponse {
  mode: StorageMode;
}

/**
 * 当前上传目标只读接口（GET /api/storage/target）。
 * - 任意已登录管理员（超级管理员 / 子管理员）均可调用；未登录由全局会话守卫返回 401。
 * - 每次请求直接经 SystemSettingsService 读取数据库最新模式（无缓存），
 *   超级管理员切换存储模式后立即返回新值；重复读取不会修改任何设置。
 * - 不触发 OSS/STS 网络调用，不返回任何密钥或配置细节。
 */
@Controller('storage')
export class StorageTargetController {
  constructor(private readonly systemSettings: SystemSettingsService) {}

  @Get('target')
  @Header('Cache-Control', 'no-store')
  async getStorageTarget(): Promise<StorageTargetResponse> {
    const mode = await this.systemSettings.getStorageMode();
    return { mode };
  }
}
