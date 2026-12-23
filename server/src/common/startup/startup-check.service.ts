import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.types';

/** 启动自检失败：message 为面向运维/开发的可读中文提示，不包含敏感配置值。 */
export class StartupCheckError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StartupCheckError';
    this.stack = undefined;
  }
}

export const REQUIRED_TABLES = [
  'users',
  'auth_sessions',
  'files',
  'upload_sessions',
  'upload_chunks',
  'system_settings',
  'storage_deletion_tasks',
] as const;

@Injectable()
export class StartupCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async checkDatabase(): Promise<void> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      throw new StartupCheckError(
        '数据库连接失败：请确认本机 MySQL 8.0 已启动，且根目录 .env 中 DATABASE_URL 配置正确。',
        { cause: error },
      );
    }

    let rows: Array<{ tableName: string }>;
    try {
      rows = await this.prisma.$queryRaw<Array<{ tableName: string }>>`
        SELECT TABLE_NAME AS tableName
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN (${Prisma.join([...REQUIRED_TABLES])})
      `;
    } catch (error) {
      throw new StartupCheckError('数据库结构检查失败：无法读取数据库表信息。', {
        cause: error,
      });
    }

    const existing = new Set(rows.map((row) => row.tableName));
    const missing = REQUIRED_TABLES.filter((table) => !existing.has(table));
    if (missing.length > 0) {
      throw new StartupCheckError(
        `数据库尚未初始化或迁移不完整（缺少表：${missing.join(', ')}），请先执行 npm run db:migrate。`,
      );
    }
  }

  private async checkStorage(): Promise<void> {
    try {
      await this.storage.init();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : '数据目录初始化失败，请检查 DATA_DIR 配置与目录权限。';
      throw new StartupCheckError(message, { cause: error });
    }
  }

  /** 启动自检：DB 连通性与必要表、数据目录可写。失败抛出 StartupCheckError。 */
  async assertReady(): Promise<void> {
    await this.checkDatabase();
    await this.checkStorage();
  }
}
