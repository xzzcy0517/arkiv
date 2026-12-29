import { Injectable } from '@nestjs/common';
import {
  isOssConfigReady,
  OssConfigIssue,
  OssConfigValidation,
  OssRequiredVariable,
  StorageMode,
} from '../config/oss-config';
import { AppConfigService } from '../config/app-config.service';
import { SystemSettingsService } from './system-settings.service';

/** 服务端调用 OSS API 使用的 Endpoint 类型：外网（公网）/ 内网。 */
export type OssServerEndpointType = 'EXTERNAL' | 'INTERNAL';

/** OSS 配置完整性与合法性检查结果（仅变量名与规则，不包含任何配置值）。 */
export interface OssConfigCheck {
  /** OSS 模式必填项齐全且全部格式/范围/条件合法；OSS 模式就绪条件。 */
  complete: boolean;
  /** 已配置项无格式/范围/条件错误（不要求必填齐全）。 */
  valid: boolean;
  /** OSS 模式必填但缺失的变量名。 */
  missingVariables: OssRequiredVariable[];
  /** 已配置但格式/范围/条件非法的变量名与规则。 */
  issues: OssConfigIssue[];
}

/**
 * OSS 配置非敏感展示快照（供设置页与设置接口返回）。
 * 仅包含可展示的配置值与“是否已配置”布尔标记，
 * 严禁包含 OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET 值、临时凭证或签名 URL。
 */
export interface OssConfigSnapshot {
  /** OSS_REGION；缺失或非法时为 null。 */
  region: string | null;
  /** OSS_BUCKET；缺失或非法时为 null。 */
  bucket: string | null;
  /** 服务端 API Endpoint 使用类型：EXTERNAL 外网 / INTERNAL 内网。 */
  serverEndpointType: OssServerEndpointType;
  /** 当前生效的服务端 Endpoint；未配置或非法时为 null（浏览器直传使用 customDomain，签名使用 signedUrlDomain）。 */
  serverEndpoint: string | null;
  /** OSS_USE_INTERNAL_ENDPOINT 开关值（默认 false）。 */
  useInternalEndpoint: boolean;
  /** OSS_INTERNAL_ENDPOINT 是否已配置且格式合法（仅布尔标记，不返回地址值）。 */
  internalEndpointConfigured: boolean;
  /** OSS_CUSTOM_DOMAIN（浏览器直传与签名回退域名）；缺失或非法时为 null。 */
  customDomain: string | null;
  /** OSS_CDN_DOMAIN（预览/下载签名加速域名）；未配置或非法时为 null。 */
  cdnDomain: string | null;
  /** 实际生效的签名 URL 域名：OSS_CDN_DOMAIN 优先，否则回退 OSS_CUSTOM_DOMAIN；均不可用时为 null。 */
  signedUrlDomain: string | null;
  /** 规范化后的上传前缀（始终以 / 结尾；非法时回退默认前缀）。 */
  uploadPrefix: string;
  /** OSS_ACCESS_KEY_ID 与 OSS_ACCESS_KEY_SECRET 是否均已配置且格式合法（绝不返回值）。 */
  accessKeyConfigured: boolean;
  /** OSS_ROLE_ARN；缺失或非法时为 null（非密钥，可展示）。 */
  roleArn: string | null;
  /** OSS_ROLE_ARN 是否已配置且格式合法。 */
  roleArnConfigured: boolean;
}

/** OSS 配置检查结果与非敏感展示快照。 */
export interface OssConfigStatus extends OssConfigCheck {
  snapshot: OssConfigSnapshot;
}

/** 当前存储模式下的存储配置状态（供设置接口、测试连接与健康检查复用）。 */
export interface StorageConfigStatus {
  /** 当前系统存储模式；未配置时默认 LOCAL。 */
  mode: StorageMode;
  /** 当前模式是否就绪：LOCAL 恒为 true；OSS 要求配置 complete。 */
  ready: boolean;
  /** OSS 配置检查结果与展示快照（不含任何密钥值）。 */
  oss: OssConfigStatus;
}

/** 构建非敏感快照所需的字段（只传已解析值或布尔标记，不传密钥值）。 */
export interface OssConfigSnapshotInput {
  region: string | undefined;
  bucket: string | undefined;
  serverEndpoint: string | undefined;
  useInternalEndpoint: boolean;
  internalEndpoint: string | undefined;
  customDomain: string | undefined;
  cdnDomain: string | undefined;
  signedUrlDomain: string | undefined;
  uploadPrefix: string;
  accessKeyConfigured: boolean;
  roleArn: string | undefined;
}

/** 将已解析配置转换为非敏感展示快照；不包含任何密钥值。 */
export function buildOssConfigSnapshot(input: OssConfigSnapshotInput): OssConfigSnapshot {
  return {
    region: input.region ?? null,
    bucket: input.bucket ?? null,
    serverEndpointType: input.useInternalEndpoint ? 'INTERNAL' : 'EXTERNAL',
    serverEndpoint: input.serverEndpoint ?? null,
    useInternalEndpoint: input.useInternalEndpoint,
    internalEndpointConfigured: input.internalEndpoint !== undefined,
    customDomain: input.customDomain ?? null,
    cdnDomain: input.cdnDomain ?? null,
    signedUrlDomain: input.signedUrlDomain ?? null,
    uploadPrefix: input.uploadPrefix,
    accessKeyConfigured: input.accessKeyConfigured,
    roleArn: input.roleArn ?? null,
    roleArnConfigured: input.roleArn !== undefined,
  };
}

/** 将配置校验结果转为对外检查结果（复制数组与对象，避免调用方修改内部校验对象）。 */
export function buildOssConfigCheck(validation: OssConfigValidation): OssConfigCheck {
  return {
    complete: validation.complete,
    valid: validation.valid,
    missingVariables: [...validation.missingVariables],
    issues: validation.issues.map((issue) => ({ ...issue })),
  };
}

/**
 * OSS 配置就绪检查与非敏感展示快照服务。
 * 仅读取 AppConfigService 与系统设置，不调用 OSS/STS 客户端，不触发任何网络请求，也不输出密钥值。
 */
@Injectable()
export class OssConfigStatusService {
  constructor(
    private readonly config: AppConfigService,
    private readonly settings: SystemSettingsService,
  ) {}

  /**
   * 检查 OSS 配置本身是否完整/合法（与当前存储模式无关）。
   * 供测试连接、切换 OSS 前校验等场景复用；不触发任何 OSS/STS 网络调用。
   */
  checkOssConfig(): OssConfigCheck {
    return buildOssConfigCheck(this.config.ossConfigValidation);
  }

  /**
   * 构建设置页展示所需的非敏感快照。
   * AccessKey 仅判断两项是否均已配置，不返回其值；不触发任何 OSS/STS 网络调用。
   */
  getSnapshot(): OssConfigSnapshot {
    return buildOssConfigSnapshot({
      region: this.config.ossRegion,
      bucket: this.config.ossBucket,
      serverEndpoint: this.config.ossServerEndpoint,
      useInternalEndpoint: this.config.ossUseInternalEndpoint,
      internalEndpoint: this.config.ossInternalEndpoint,
      customDomain: this.config.ossCustomDomain,
      cdnDomain: this.config.ossCdnDomain,
      signedUrlDomain: this.config.ossSignedUrlDomain,
      uploadPrefix: this.config.ossUploadPrefix,
      accessKeyConfigured:
        this.config.ossAccessKeyId !== undefined && this.config.ossAccessKeySecret !== undefined,
      roleArn: this.config.ossRoleArn,
    });
  }

  /**
   * 按给定存储模式组合检查结果与快照（同步、不读数据库、不触发网络）。
   * LOCAL 恒为就绪；OSS 要求必填齐全且配置合法。
   */
  getStatusForMode(mode: StorageMode): StorageConfigStatus {
    const validation = this.config.ossConfigValidation;
    return {
      mode,
      ready: isOssConfigReady(validation, mode),
      oss: {
        ...buildOssConfigCheck(validation),
        snapshot: this.getSnapshot(),
      },
    };
  }

  /**
   * 读取当前系统存储模式并返回配置状态。
   * 仅查询 MySQL 中的 storage.mode 设置，不触发任何 OSS/STS 网络调用。
   */
  async getStatus(): Promise<StorageConfigStatus> {
    const mode = await this.settings.getStorageMode();
    return this.getStatusForMode(mode);
  }
}
