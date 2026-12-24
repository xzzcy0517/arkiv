import { Injectable } from '@nestjs/common';
import { Prisma, StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { bigIntToId } from '../common/bigint';
import { AppException, validationError } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import type { StorageMode } from '../config/oss-config';
import { PrismaService } from '../prisma/prisma.service';

export type { StorageMode } from '../config/oss-config';

/** system_settings 中保存当前上传目标的键。 */
export const STORAGE_MODE_SETTING_KEY = 'storage.mode';

/** 未配置或配置值非法时使用的默认存储模式。 */
export const DEFAULT_STORAGE_MODE: StorageMode = StorageType.LOCAL;

/** 允许写入的存储模式（与数据库 StorageType 枚举保持一致）。 */
export const STORAGE_MODES: readonly StorageMode[] = [StorageType.LOCAL, StorageType.OSS];

/** 严格判断值是否为合法的存储模式（仅 LOCAL | OSS，不接受大小写或空白差异）。 */
export function isStorageMode(value: unknown): value is StorageMode {
  return value === StorageType.LOCAL || value === StorageType.OSS;
}

/** 判断错误是否为指定错误码的 Prisma 已知请求错误。 */
function isPrismaKnownRequestError(
  error: unknown,
  code: string,
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

/** MySQL ER_NO_REFERENCED_ROW_2：写入时外键引用的父行不存在。 */
const MYSQL_FOREIGN_KEY_CONSTRAINT_ERRNO = '1452';

export interface StorageModeSetting {
  /** 当前生效的存储模式；未配置或值非法时为 LOCAL。 */
  mode: StorageMode;
  /** 数据库中是否存在合法的 storage.mode 配置。 */
  configured: boolean;
  /** 最后修改人；未配置或修改人已被删除时为 null。 */
  updatedBy: bigint | null;
  /** 最后修改时间；未配置时为 null。 */
  updatedAt: Date | null;
}

@Injectable()
export class SystemSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(SystemSettingsService.name);
  }

  /**
   * 读取当前存储模式。
   * 每次均直接读取数据库（不做进程内缓存），保证切换后新建上传会话立即使用最新模式，
   * 多实例部署与重启后也保持一致。
   * 未配置时返回 LOCAL；值非法时保守回退为 LOCAL 并记录告警（不记录原始值）。
   */
  async getStorageMode(): Promise<StorageMode> {
    const setting = await this.getStorageModeSetting();
    return setting.mode;
  }

  /**
   * 读取存储模式及最后修改信息。
   * 未配置时返回 LOCAL（configured=false）；数据库值非法时保守回退 LOCAL 并记录告警，
   * 告警仅包含设置键与回退结果，不输出原始值，避免意外写入的敏感信息进入日志。
   * 读取不会自动改写数据库中的非法值，需由管理员重新保存设置修正。
   */
  async getStorageModeSetting(): Promise<StorageModeSetting> {
    const row = await this.prisma.systemSetting.findUnique({
      where: { key: STORAGE_MODE_SETTING_KEY },
      select: { value: true, updatedBy: true, updatedAt: true },
    });

    if (!row) {
      return {
        mode: DEFAULT_STORAGE_MODE,
        configured: false,
        updatedBy: null,
        updatedAt: null,
      };
    }

    if (!isStorageMode(row.value)) {
      // 不输出 row.value：异常值可能意外包含 AccessKey/Secret 等敏感内容
      this.logger.warn(
        {
          settingKey: STORAGE_MODE_SETTING_KEY,
          fallbackMode: DEFAULT_STORAGE_MODE,
          outcome: 'invalid_value_fallback_local',
        },
        '系统设置 storage.mode 值非法，已回退为 LOCAL',
      );
      return {
        mode: DEFAULT_STORAGE_MODE,
        configured: false,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
      };
    }

    return {
      mode: row.value,
      configured: true,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };
  }

  /** 将 updated_by 外键冲突转换为统一的登录失效异常。 */
  private updaterMissingError(): AppException {
    return new AppException(
      ErrorCode.UNAUTHENTICATED,
      '更新用户不存在或登录已失效，无法保存存储模式',
      401,
    );
  }

  /**
   * 原子写入 storage.mode 行并返回本次写入后的字段。
   * 使用参数化 INSERT ... ON DUPLICATE KEY UPDATE 在单条语句内完成新增/更新，
   * 避免 Prisma MySQL upsert 在并发首次插入时出现 P2002 竞争；
   * 写入与读取放在同一事务内，保证返回值对应本次写入且 value / updated_by / updated_at 同源。
   */
  private async writeStorageModeSetting(
    mode: StorageMode,
    updatedBy: bigint,
    updatedAt: Date,
  ): Promise<{ value: string; updatedBy: bigint | null; updatedAt: Date }> {
    try {
      const [, row] = await this.prisma.$transaction([
        this.prisma.$executeRaw`
          INSERT INTO system_settings (\`key\`, value, updated_by, updated_at)
          VALUES (${STORAGE_MODE_SETTING_KEY}, ${mode}, ${updatedBy}, ${updatedAt})
          ON DUPLICATE KEY UPDATE
            value = ${mode},
            updated_by = ${updatedBy},
            updated_at = ${updatedAt}
        `,
        this.prisma.systemSetting.findUniqueOrThrow({
          where: { key: STORAGE_MODE_SETTING_KEY },
          select: { value: true, updatedBy: true, updatedAt: true },
        }),
      ]);
      return row;
    } catch (error) {
      if (
        isPrismaKnownRequestError(error, 'P2010') &&
        String(error.meta?.code) === MYSQL_FOREIGN_KEY_CONSTRAINT_ERRNO
      ) {
        throw this.updaterMissingError();
      }
      throw error;
    }
  }

  /**
   * 更新当前存储模式。
   * 仅允许 LOCAL | OSS；单条原子写入 value / updated_by / updated_at，
   * 并发更新不会产生多行或字段错配。不写入任何 OSS 密钥或凭证，
   * 也不修改已有 files 与 upload_sessions 的 storage_type（切换只影响之后新建的会话）。
   */
  async updateStorageMode(mode: StorageMode, updatedBy: bigint): Promise<StorageModeSetting> {
    if (!isStorageMode(mode)) {
      throw validationError('存储模式仅支持 LOCAL 或 OSS', [
        { field: 'mode', message: '存储模式仅支持 LOCAL 或 OSS' },
      ]);
    }
    if (typeof updatedBy !== 'bigint' || updatedBy <= 0n) {
      throw validationError('更新人 ID 不合法', [
        { field: 'updatedBy', message: '更新人 ID 必须为正整数' },
      ]);
    }

    const now = new Date();
    const row = await this.writeStorageModeSetting(mode, updatedBy, now);

    const setting: StorageModeSetting = {
      // 行内容来自同一事务内的本次写入；仍校验 value 合法性，保证返回值字段自洽。
      mode: isStorageMode(row.value) ? row.value : mode,
      configured: true,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };

    this.logger.info(
      {
        settingKey: STORAGE_MODE_SETTING_KEY,
        storageMode: setting.mode,
        updatedBy: bigIntToId(updatedBy),
        outcome: 'updated',
      },
      '存储模式设置已更新',
    );

    return setting;
  }
}
