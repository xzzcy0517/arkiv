import { Injectable } from '@nestjs/common';
import { StorageType } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { bigIntToId, parseBigIntId } from '../common/bigint';
import { unauthenticated, validationError } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { OssConfigStatusService, StorageConfigStatus } from './oss-config-status.service';
import { StorageConnectionTestService } from './storage-connection-test.service';
import {
  isStorageMode,
  StorageModeSetting,
  SystemSettingsService,
  type StorageMode,
} from './system-settings.service';

/** 最后更新存储模式的用户信息（不包含密码哈希等敏感字段）。 */
export interface StorageSettingUpdater {
  id: string;
  username: string;
  displayName: string | null;
}

/**
 * 存储设置响应：当前模式、当前模式就绪状态、OSS 配置非敏感检查结果与展示快照，
 * 以及最后更新人与更新时间。不包含任何 AccessKey/Secret、临时凭证、签名 URL 或其他密钥值。
 */
export interface StorageSettingsResponse extends StorageConfigStatus {
  /** 最后更新人；未配置或更新人已被删除时为 null。 */
  updatedBy: StorageSettingUpdater | null;
  /** 最后更新时间（ISO 8601 UTC）；未配置时为 null。 */
  updatedAt: string | null;
}

const INVALID_STORAGE_MODE_MESSAGE = '存储模式仅支持 LOCAL 或 OSS';

/**
 * 系统存储设置查询与切换服务。
 * - 查询复用 SystemSettingsService（当前模式/更新时间）与 OssConfigStatusService（非敏感配置快照），
 *   不触发任何 OSS/STS 网络请求；不返回任何密钥。
 * - 切换到 OSS 前复用 StorageConnectionTestService 完成配置校验 + STS AssumeRole + Bucket 探针读写删，
 *   校验失败直接抛出对应业务异常且尚未写库，原设置保持不变。
 * - 切换到 LOCAL 始终允许，不依赖 OSS 配置与连通性；切换仅更新 system_settings，
 *   不修改已有文件/上传会话的 storage_type。
 */
@Injectable()
export class StorageSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SystemSettingsService,
    private readonly ossConfigStatus: OssConfigStatusService,
    private readonly storageConnectionTest: StorageConnectionTestService,
  ) {}

  /** 查询最后更新人信息；更新人已被删除或不存在时返回 null（不泄露其他字段）。 */
  private async resolveUpdater(updatedBy: bigint | null): Promise<StorageSettingUpdater | null> {
    if (updatedBy === null) {
      return null;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: updatedBy },
      select: { id: true, username: true, displayName: true },
    });
    if (!user) {
      return null;
    }
    return {
      id: bigIntToId(user.id),
      username: user.username,
      displayName: user.displayName,
    };
  }

  private async buildResponse(setting: StorageModeSetting): Promise<StorageSettingsResponse> {
    // getStatusForMode 同步读取配置校验结果与快照，不触发 OSS/STS 网络调用
    const status = this.ossConfigStatus.getStatusForMode(setting.mode);
    const updatedBy = await this.resolveUpdater(setting.updatedBy);
    return {
      mode: status.mode,
      ready: status.ready,
      oss: status.oss,
      updatedBy,
      updatedAt: setting.updatedAt ? setting.updatedAt.toISOString() : null,
    };
  }

  /** 读取当前存储设置与非敏感 OSS 配置就绪快照。 */
  async getStorageSettings(): Promise<StorageSettingsResponse> {
    const setting = await this.settings.getStorageModeSetting();
    return this.buildResponse(setting);
  }

  /**
   * 更新当前存储模式。
   * 切换到 OSS 时先完成配置与连通性校验（失败不写库、原设置保持不变）；
   * 切换到 LOCAL 不做任何 OSS/STS 校验，保证管理员可随时回退。
   */
  async updateStorageSettings(
    mode: StorageMode,
    user: AuthenticatedUser,
  ): Promise<StorageSettingsResponse> {
    if (!isStorageMode(mode)) {
      throw validationError('请求参数校验失败', [
        { field: 'mode', message: INVALID_STORAGE_MODE_MESSAGE },
      ]);
    }
    if (!user || typeof user.id !== 'string') {
      throw unauthenticated('请先登录或登录已过期');
    }
    const userId = parseBigIntId(user.id);
    if (!userId) {
      throw unauthenticated('请先登录或登录已过期');
    }

    if (mode === StorageType.OSS) {
      // 复用 1.4 探针流程：配置完整合法 → STS AssumeRole → 前缀下探针写入/读取/删除。
      // 任一步失败都会抛出 STORAGE_NOT_CONFIGURED / OSS_STS_FAILED / OSS_UPLOAD_FAILED，
      // 此时尚未持久化，原存储模式与更新时间保持不变。
      await this.storageConnectionTest.testOssConnection();
    }

    const setting = await this.settings.updateStorageMode(mode, userId);
    return this.buildResponse(setting);
  }
}
