import { Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import {
  OssConfigCheck,
  OssConfigStatusService,
  StorageConfigStatus,
} from '../../settings/oss-config-status.service';
import { StorageService } from '../../storage/storage.types';
import { UploadsService } from '../../uploads/uploads.service';
import { sanitizeLogErrorReason } from '../logging/log-redaction';
import { redactSensitiveText } from '../logging/redact';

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

/** 将 OSS 配置问题格式化为仅包含变量名与规则的提示文本（不含任何配置值）。 */
export function describeOssConfigProblems(oss: OssConfigCheck): string {
  const parts: string[] = [];
  if (oss.missingVariables.length > 0) {
    parts.push(`缺失变量：${oss.missingVariables.join('、')}`);
  }
  if (oss.issues.length > 0) {
    parts.push(
      `非法项：${oss.issues.map((issue) => `${issue.variable}（${issue.rule}）`).join('；')}`,
    );
  }
  return parts.join('；');
}

@Injectable()
export class StartupCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ossConfigStatus: OssConfigStatusService,
    private readonly logger: PinoLogger,
    @Optional() private readonly uploadsService?: UploadsService,
  ) {
    this.logger.setContext(StartupCheckService.name);
  }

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

  /**
   * 读取当前存储模式并检查存储配置就绪状态。
   * OSS 模式配置不完整/非法时仅输出醒目 error 日志并继续启动（不崩溃、不静默降级）；
   * LOCAL 模式保持本地存储检查，OSS 配置缺失只做非阻塞提示。
   * 仅读取数据库设置与配置校验结果，不调用任何 OSS/STS 网络接口。
   */
  private async checkStorageConfig(): Promise<void> {
    let status: StorageConfigStatus;
    try {
      status = await this.ossConfigStatus.getStatus();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        { err: redactSensitiveText(message), outcome: 'storage_mode_read_failed' },
        '启动自检：读取当前存储模式失败',
      );
      throw new StartupCheckError(
        '读取当前存储模式失败：请确认数据库连接正常且已执行 npm run db:migrate。',
        { cause: error },
      );
    }

    if (status.mode === 'OSS') {
      if (status.ready) {
        this.logger.info(
          { storageMode: status.mode, outcome: 'storage_config_ready' },
          '启动自检：当前存储模式为 OSS，OSS 配置完整且合法',
        );
        return;
      }

      const problems = describeOssConfigProblems(status.oss);
      this.logger.error(
        {
          storageMode: status.mode,
          outcome: 'oss_config_not_ready',
          missingVariables: [...status.oss.missingVariables],
          issues: status.oss.issues.map((issue) => ({ ...issue })),
        },
        `启动自检：当前存储模式为 OSS，但 OSS 配置不完整或非法，应用将继续启动；OSS 上传与访问不可用，请在服务器 .env 补全配置或由超级管理员在系统设置切回 LOCAL。${problems ? `（${problems}）` : ''}`,
      );
      return;
    }

    // LOCAL 模式：本地目录检查已在 checkStorage 完成，OSS 配置缺失/非法仅提示、不阻塞启动
    if (!status.oss.complete) {
      const problems = describeOssConfigProblems(status.oss);
      this.logger.info(
        {
          storageMode: status.mode,
          outcome: 'oss_config_not_ready_in_local_mode',
          missingVariables: [...status.oss.missingVariables],
          issues: status.oss.issues.map((issue) => ({ ...issue })),
        },
        `启动自检：当前存储模式为 LOCAL，OSS 配置尚未就绪（仅提示，不影响启动）；如需切换 OSS 请补全配置。${problems ? `（${problems}）` : ''}`,
      );
      return;
    }

    this.logger.info(
      { storageMode: status.mode, outcome: 'storage_config_ready' },
      '启动自检：当前存储模式为 LOCAL，本地存储检查通过',
    );
  }

  /**
   * 触发卡住的合并会话恢复（4.7）：交由 UploadsService 后台异步调度（LOCAL 回退 ACTIVE，
   * OSS 按 4.7 四分支恢复），不等待慢/失败的 OSS 请求，确保启动自检不阻塞应用监听。
   * 调度失败仅记录脱敏错误日志；单元测试未注入 UploadsService 时安全跳过。
   */
  private triggerStaleMergingRecovery(): void {
    if (!this.uploadsService) {
      return;
    }
    try {
      this.uploadsService.scheduleStaleMergingRecovery('startup_check');
    } catch (error) {
      this.logger.error(
        { outcome: 'failure', err: sanitizeLogErrorReason(error) },
        '启动自检调度合并会话恢复失败',
      );
    }
  }

  /** 启动自检：DB 连通性与必要表、数据目录可写、当前存储模式配置状态（OSS 未就绪不阻塞）；卡住合并会话恢复仅后台触发、不等待。失败抛出 StartupCheckError。 */
  async assertReady(): Promise<void> {
    await this.checkDatabase();
    await this.checkStorage();
    await this.checkStorageConfig();
    this.triggerStaleMergingRecovery();
  }
}
