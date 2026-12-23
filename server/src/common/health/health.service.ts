import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StorageMode } from '../../config/oss-config';
import { PrismaService } from '../../prisma/prisma.service';
import { OssConfigStatusService } from '../../settings/oss-config-status.service';
import { DEFAULT_STORAGE_MODE } from '../../settings/system-settings.service';
import { StorageService } from '../../storage/storage.types';
import { redactSensitiveText } from '../logging/redact';

export interface HealthResult {
  ok: boolean;
  body: {
    status: 'ok' | 'error';
    checks: { database: 'ok' | 'error'; storage: 'ok' | 'error' };
    storage: { mode: StorageMode; ready: boolean };
    timestamp: string;
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ossConfigStatus: OssConfigStatusService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(HealthService.name);
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: redactSensitiveText(message) }, '健康检查：数据库不可用');
      return false;
    }
  }

  private async checkStorage(): Promise<boolean> {
    try {
      await this.storage.checkWritable();
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: redactSensitiveText(message) }, '健康检查：数据目录不可写');
      return false;
    }
  }

  /**
   * 读取当前存储模式与配置就绪状态（仅查询 MySQL 设置与内存配置校验，不调用 OSS/STS）。
   * 读取设置异常时不抛出、不掩盖既有 DB/目录检查结果：返回默认模式且 ready=false，
   * 使健康检查保持 503 与既有非敏感响应结构。
   */
  private async checkStorageStatus(): Promise<{ mode: StorageMode; ready: boolean }> {
    try {
      const status = await this.ossConfigStatus.getStatus();
      return { mode: status.mode, ready: status.ready };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: redactSensitiveText(message) }, '健康检查：读取存储模式失败');
      return { mode: DEFAULT_STORAGE_MODE, ready: false };
    }
  }

  async check(): Promise<HealthResult> {
    const [database, storage, storageStatus] = await Promise.all([
      this.checkDatabase(),
      this.checkStorage(),
      this.checkStorageStatus(),
    ]);
    const ok = database && storage && storageStatus.ready;
    return {
      ok,
      body: {
        status: ok ? 'ok' : 'error',
        checks: {
          database: database ? 'ok' : 'error',
          storage: storage ? 'ok' : 'error',
        },
        storage: {
          mode: storageStatus.mode,
          ready: storageStatus.ready,
        },
        timestamp: new Date().toISOString(),
      },
    };
  }
}
