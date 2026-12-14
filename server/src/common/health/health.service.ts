import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.types';
import { redactSensitiveText } from '../logging/redact';

export interface HealthResult {
  ok: boolean;
  body: {
    status: 'ok' | 'error';
    checks: { database: 'ok' | 'error'; storage: 'ok' | 'error' };
    timestamp: string;
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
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

  async check(): Promise<HealthResult> {
    const [database, storage] = await Promise.all([this.checkDatabase(), this.checkStorage()]);
    const ok = database && storage;
    return {
      ok,
      body: {
        status: ok ? 'ok' : 'error',
        checks: {
          database: database ? 'ok' : 'error',
          storage: storage ? 'ok' : 'error',
        },
        timestamp: new Date().toISOString(),
      },
    };
  }
}
