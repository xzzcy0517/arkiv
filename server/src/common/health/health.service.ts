import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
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
    private readonly config: AppConfigService,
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
    const dir = this.config.dataDir;
    const probe = path.join(dir, `.health-${randomUUID()}`);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(probe, 'ok', 'utf8');
      await unlink(probe);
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
