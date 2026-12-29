import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import {
  DEFAULT_OSS_SIGNED_URL_TTL_SECONDS,
  MAX_OSS_SIGNED_URL_TTL_SECONDS,
  MIN_OSS_SIGNED_URL_TTL_SECONDS,
} from '../../config/oss-config';
import { AppConfigService } from '../../config/app-config.service';
import { AppException } from '../../common/errors/app.exception';
import { ossSignFailed, storageNotConfigured } from '../../common/errors/storage-errors';
import { buildContentDisposition } from '../../files/content-disposition';
import {
  buildOssUrlSignature,
  encodeOssObjectKeyPath,
  encodeOssQueryComponent,
  isValidOssObjectKey,
  type OssSignedSubresource,
} from './oss-protocol';
import { createStsClientError } from './sts-client.errors';
import {
  STS_MAX_DURATION_SECONDS,
  STS_MIN_DURATION_SECONDS,
  STS_POLICY_MAX_BYTES,
  type StsAssumeRoleResult,
  type StsClient,
} from './sts-client.types';

/**
 * 签名 URL 服务注入令牌。
 * 生产环境由 OssModule 提供 OssSignedUrlService（依赖 STS_CLIENT）；测试可替换为 OssFakeSignedUrlSigner。
 */
export const OSS_SIGNED_URL_SIGNER = Symbol('OSS_SIGNED_URL_SIGNER');

/** 便于注入签名 URL 服务：`constructor(@InjectOssSignedUrlSigner() private readonly signer: OssSignedUrlSigner)`。 */
export const InjectOssSignedUrlSigner = (): ParameterDecorator => Inject(OSS_SIGNED_URL_SIGNER);

export type OssSignedUrlPurpose = 'preview' | 'download';

const MAX_CONTENT_TYPE_LENGTH = 255;
const DEFAULT_SIGNED_URL_SESSION_PREFIX = 'arkiv-sign-';
const ROLE_SESSION_NAME_PATTERN = /^[A-Za-z0-9._@-]{2,64}$/;
/** OSS_BUCKET 命名规则（与 0.1 配置校验保持一致）。 */
const OSS_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export interface OssSignedUrlInput {
  /** OSS 对象键（服务端生成的随机键，必须以 `isValidOssObjectKey` 校验通过且不含通配符 `*`）。 */
  objectKey: string;
  /** preview：内联响应（inline）；download：附件响应（attachment）。 */
  purpose: OssSignedUrlPurpose;
  /** 原始文件名（中文安全编码为 RFC 5987）；不传时仅输出 inline/attachment。 */
  fileName?: string;
  /**
   * 可选：显式覆盖 response-content-type（以 SubResource 参与签名）。
   * 不传时不附加 response-content-type，响应沿用 OSS 对象自身 Content-Type。
   * 真实 OSS 对 GET 请求会拒绝 response-content-type（400 InvalidRequest，x-oss-ec 0017-00000902），
   * 业务签名（7.1/7.2/7.3）不得依赖该参数；此处保留通用签名能力供兼容场景使用。
   */
  contentType?: string;
  /** 有效期（秒），默认使用 OSS_SIGNED_URL_TTL_SECONDS（60–86400），实际不超过临时凭证剩余有效期。 */
  ttlSeconds?: number;
  /** 指定签名基准时间（测试注入）；默认当前时间。 */
  now?: Date;
}

export interface OssSignedUrlResult {
  /** HTTPS 自定义域名签名地址：OSSAccessKeyId(临时 STS)/Expires/Signature/security-token 与响应覆盖参数。 */
  url: string;
  /** 实际过期时间（ISO 8601 UTC），不会超过临时凭证 expiration。 */
  expiresAt: string;
}

/**
 * 签名 URL 使用的 STS 临时凭证。
 * accessKeyId 必须以 `STS.` 开头；不允许传入永久 AccessKey/Secret，且该结构不对外返回或写日志。
 */
export interface OssSignedUrlTemporaryCredentials {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  /** ISO 8601 UTC 过期时间。 */
  expiration: string;
}

/** 签名 URL 生成接口；供文件/下载等业务模块注入，测试可替换为 Fake。 */
export interface OssSignedUrlSigner {
  /**
   * 使用 STS 临时凭证为单个 objectKey 生成短期签名 URL。
   * 每次调用均以精确到该 objectKey 的 `oss:GetObject` Session Policy 调用 AssumeRole，不跨对象缓存凭证。
   */
  createSignedUrl(input: OssSignedUrlInput): Promise<OssSignedUrlResult>;
}

export interface OssSignedUrlServiceOptions {
  bucket?: string;
  /** HTTPS 签名域名（不带结尾 /）；来自 OSS_CDN_DOMAIN，未配置时由配置层回退 OSS_CUSTOM_DOMAIN。 */
  signedUrlDomain?: string;
  /** 默认有效期（秒），通常来自 OSS_SIGNED_URL_TTL_SECONDS。 */
  defaultTtlSeconds?: number;
  /** 签名用 STS 临时凭证有效期（通常来自 OSS_STS_DURATION_SECONDS，范围 900–3600）。 */
  stsDurationSeconds?: number;
  /** 可注入 STS 客户端（生产为 AliyunStsClient，测试为 StsFakeClient）；入参不可注入永久凭证。 */
  stsClient?: StsClient;
  /** 唯一会话名生成器；默认 `arkiv-sign-<randomUUID>`，测试可注入固定值。 */
  sessionName?: (objectKey: string) => string;
  now?: () => Date;
}

interface ResolvedSignedUrlConfig {
  bucket: string;
  signedUrlOrigin: string;
  stsClient: StsClient;
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 构建签名 URL 专用 Session Policy：仅允许对单个 objectKey 执行 `oss:GetObject`。
 * 资源精确到 `acs:oss:*:*:<bucket>/<objectKey>`，禁止通配符与其他操作；
 * 非法 Bucket/对象键（含 `*`、`\`、路径穿越、控制字符等）直接拒绝，且错误不包含输入值。
 */
export function buildOssSignedUrlSessionPolicy(bucket: string, objectKey: string): string {
  if (
    typeof bucket !== 'string' ||
    !OSS_BUCKET_PATTERN.test(bucket) ||
    hasControlChars(bucket) ||
    /\s/.test(bucket)
  ) {
    throw ossSignFailed(undefined, { message: 'OSS 签名权限策略参数不合法' });
  }
  if (
    typeof objectKey !== 'string' ||
    !isValidOssObjectKey(objectKey) ||
    objectKey.includes('*') ||
    objectKey.includes('\\') ||
    objectKey.trim().length === 0
  ) {
    throw ossSignFailed(undefined, { message: 'OSS 签名权限策略参数不合法' });
  }
  return JSON.stringify({
    Version: '1',
    Statement: [
      {
        Effect: 'Allow',
        Action: ['oss:GetObject'],
        Resource: [`acs:oss:*:*:${bucket}/${objectKey}`],
      },
    ],
  });
}

function resolveTemporaryCredentials(
  result: StsAssumeRoleResult,
): OssSignedUrlTemporaryCredentials {
  if (!isRecord(result)) {
    throw ossSignFailed(undefined, { message: '签名临时凭证不合法' });
  }
  const { accessKeyId, accessKeySecret, securityToken, expiration } = result;
  if (
    typeof accessKeyId !== 'string' ||
    accessKeyId.length <= 4 ||
    accessKeyId.length > 256 ||
    !accessKeyId.startsWith('STS.') ||
    hasControlChars(accessKeyId) ||
    /\s/.test(accessKeyId)
  ) {
    throw ossSignFailed(undefined, { message: '签名临时凭证不合法' });
  }
  if (
    typeof accessKeySecret !== 'string' ||
    accessKeySecret.length === 0 ||
    accessKeySecret.length > 512 ||
    hasControlChars(accessKeySecret)
  ) {
    throw ossSignFailed(undefined, { message: '签名临时凭证不合法' });
  }
  if (
    typeof securityToken !== 'string' ||
    securityToken.length === 0 ||
    securityToken.length > 8192 ||
    hasControlChars(securityToken)
  ) {
    throw ossSignFailed(undefined, { message: '签名临时凭证不合法' });
  }
  if (typeof expiration !== 'string' || Number.isNaN(Date.parse(expiration))) {
    throw ossSignFailed(undefined, { message: '签名临时凭证不合法' });
  }
  return { accessKeyId, accessKeySecret, securityToken, expiration };
}

/**
 * 服务端 OSS 签名 URL 适配层。
 * - 始终使用 HTTPS 签名域名（优先 OSS_CDN_DOMAIN，未配置时回退 OSS_CUSTOM_DOMAIN；
 *   不使用服务端内外网 Endpoint 或 Bucket 默认域名）；
 * - 通过注入的 STS 客户端按单个 objectKey 获取仅 `oss:GetObject` 的短期临时凭证，
 *   使用临时 AccessKeyId（STS. 开头）、临时 Secret 与 security-token 生成 OSS V1 查询串签名；
 * - `security-token`、`response-content-disposition` 与显式传入的 `response-content-type`
 *   均作为 SubResource 以原始值参与 CanonicalizedResource（未传入的参数不参与签名）；
 * - 永久 AccessKey/Secret 不进入本服务；不记录日志；异常不含 URL、签名、凭证或配置值。
 */
export class OssSignedUrlService implements OssSignedUrlSigner {
  private readonly bucket?: string;
  private readonly signedUrlDomain?: string;
  private readonly defaultTtlSeconds: number;
  private readonly stsDurationSeconds: number;
  private readonly stsClient?: StsClient;
  private readonly sessionName: (objectKey: string) => string;
  private readonly now: () => Date;

  constructor(options: OssSignedUrlServiceOptions = {}) {
    this.bucket = options.bucket?.trim() || undefined;
    this.signedUrlDomain = options.signedUrlDomain?.trim() || undefined;
    this.stsClient = options.stsClient;
    const defaultTtl = options.defaultTtlSeconds ?? DEFAULT_OSS_SIGNED_URL_TTL_SECONDS;
    if (
      !Number.isInteger(defaultTtl) ||
      defaultTtl < MIN_OSS_SIGNED_URL_TTL_SECONDS ||
      defaultTtl > MAX_OSS_SIGNED_URL_TTL_SECONDS
    ) {
      throw new RangeError(
        `defaultTtlSeconds 必须为 ${MIN_OSS_SIGNED_URL_TTL_SECONDS} 到 ${MAX_OSS_SIGNED_URL_TTL_SECONDS} 的整数`,
      );
    }
    this.defaultTtlSeconds = defaultTtl;
    const stsDuration = options.stsDurationSeconds ?? STS_MAX_DURATION_SECONDS;
    if (
      !Number.isInteger(stsDuration) ||
      stsDuration < STS_MIN_DURATION_SECONDS ||
      stsDuration > STS_MAX_DURATION_SECONDS
    ) {
      throw new RangeError(
        `stsDurationSeconds 必须为 ${STS_MIN_DURATION_SECONDS} 到 ${STS_MAX_DURATION_SECONDS} 的整数`,
      );
    }
    this.stsDurationSeconds = stsDuration;
    this.sessionName =
      options.sessionName ?? (() => `${DEFAULT_SIGNED_URL_SESSION_PREFIX}${randomUUID()}`);
    this.now = options.now ?? (() => new Date());
  }

  private resolveConfig(): ResolvedSignedUrlConfig {
    if (!this.bucket || !this.signedUrlDomain || !this.stsClient) {
      throw storageNotConfigured();
    }
    if (this.bucket.includes('/') || /\s/.test(this.bucket)) {
      throw storageNotConfigured();
    }
    let domainUrl: URL;
    try {
      domainUrl = new URL(this.signedUrlDomain);
    } catch {
      throw storageNotConfigured();
    }
    if (
      domainUrl.protocol !== 'https:' ||
      domainUrl.hostname.length === 0 ||
      domainUrl.username.length > 0 ||
      domainUrl.password.length > 0 ||
      (domainUrl.pathname !== '/' && domainUrl.pathname !== '') ||
      domainUrl.search.length > 0 ||
      domainUrl.hash.length > 0
    ) {
      throw storageNotConfigured();
    }
    return {
      bucket: this.bucket,
      signedUrlOrigin: domainUrl.origin,
      stsClient: this.stsClient,
    };
  }

  private resolveContentType(contentType: string | undefined): string | undefined {
    if (contentType === undefined) {
      return undefined;
    }
    if (typeof contentType !== 'string') {
      throw ossSignFailed(undefined, { message: '签名 URL 响应类型不合法' });
    }
    const trimmed = contentType.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MAX_CONTENT_TYPE_LENGTH ||
      hasControlChars(trimmed)
    ) {
      throw ossSignFailed(undefined, { message: '签名 URL 响应类型不合法' });
    }
    for (let index = 0; index < trimmed.length; index += 1) {
      const code = trimmed.charCodeAt(index);
      if (code < 0x20 || code > 0x7e) {
        throw ossSignFailed(undefined, { message: '签名 URL 响应类型不合法' });
      }
    }
    return trimmed;
  }

  private resolveDisposition(purpose: OssSignedUrlPurpose, fileName: string | undefined): string {
    if (fileName === undefined) {
      return purpose === 'download' ? 'attachment' : 'inline';
    }
    if (typeof fileName !== 'string') {
      throw ossSignFailed(undefined, { message: '签名 URL 文件名不合法' });
    }
    return buildContentDisposition(purpose === 'download' ? 'attachment' : 'inline', fileName);
  }

  private async obtainCredentials(
    stsClient: StsClient,
    input: { objectKey: string; bucket: string },
  ): Promise<OssSignedUrlTemporaryCredentials> {
    const policy = buildOssSignedUrlSessionPolicy(input.bucket, input.objectKey);
    if (Buffer.byteLength(policy, 'utf8') > STS_POLICY_MAX_BYTES) {
      throw ossSignFailed(undefined, { message: '签名 URL 权限策略不合法' });
    }
    const roleSessionName = this.sessionName(input.objectKey);
    if (typeof roleSessionName !== 'string' || !ROLE_SESSION_NAME_PATTERN.test(roleSessionName)) {
      throw ossSignFailed(undefined, { message: '签名 URL 会话名不合法' });
    }
    try {
      const result = await stsClient.assumeRole({
        roleSessionName,
        durationSeconds: this.stsDurationSeconds,
        policy,
      });
      return resolveTemporaryCredentials(result);
    } catch (error) {
      if (error instanceof AppException) throw error;
      throw createStsClientError(error);
    }
  }

  async createSignedUrl(input: OssSignedUrlInput): Promise<OssSignedUrlResult> {
    try {
      const config = this.resolveConfig();
      if (typeof input !== 'object' || input === null) {
        throw ossSignFailed(undefined, { message: '签名 URL 请求参数不合法' });
      }
      const { objectKey, purpose } = input;
      if (purpose !== 'preview' && purpose !== 'download') {
        throw ossSignFailed(undefined, { message: '签名 URL 用途不合法' });
      }
      if (!isValidOssObjectKey(objectKey) || objectKey.includes('*') || objectKey.includes('\\')) {
        throw ossSignFailed(undefined, { message: 'OSS 对象键不合法' });
      }
      const ttlSeconds = input.ttlSeconds ?? this.defaultTtlSeconds;
      if (
        !Number.isInteger(ttlSeconds) ||
        ttlSeconds < MIN_OSS_SIGNED_URL_TTL_SECONDS ||
        ttlSeconds > MAX_OSS_SIGNED_URL_TTL_SECONDS
      ) {
        throw ossSignFailed(undefined, { message: '签名 URL 有效期不合法' });
      }
      const baseTime = input.now ?? this.now();
      if (!(baseTime instanceof Date) || Number.isNaN(baseTime.getTime())) {
        throw ossSignFailed(undefined, { message: '签名 URL 基准时间不合法' });
      }
      const nowEpoch = Math.floor(baseTime.getTime() / 1000);
      const requestedExpires = nowEpoch + ttlSeconds;
      if (!Number.isSafeInteger(requestedExpires)) {
        throw ossSignFailed(undefined, { message: '签名 URL 过期时间不合法' });
      }

      const contentType = this.resolveContentType(input.contentType);
      const disposition = this.resolveDisposition(purpose, input.fileName);
      const credentials = await this.obtainCredentials(config.stsClient, {
        bucket: config.bucket,
        objectKey,
      });

      const credentialExpirationMs = Date.parse(credentials.expiration);
      if (
        !Number.isFinite(credentialExpirationMs) ||
        credentialExpirationMs <= baseTime.getTime()
      ) {
        throw ossSignFailed(undefined, { message: '签名临时凭证已过期，请稍后重试' });
      }
      const credentialExpires = Math.floor(credentialExpirationMs / 1000);
      const expires = Math.min(requestedExpires, credentialExpires);
      if (expires <= nowEpoch) {
        throw ossSignFailed(undefined, { message: '签名临时凭证已过期，请稍后重试' });
      }

      const subresources: OssSignedSubresource[] = [
        { key: 'response-content-disposition', value: disposition },
        ...(contentType !== undefined
          ? [{ key: 'response-content-type', value: contentType } as const]
          : []),
        { key: 'security-token', value: credentials.securityToken },
      ];

      let signature: string;
      try {
        signature = buildOssUrlSignature({
          method: 'GET',
          bucket: config.bucket,
          objectKey,
          expires,
          subresources,
          accessKeySecret: credentials.accessKeySecret,
        }).signature;
      } catch {
        throw ossSignFailed(undefined, { message: '生成 OSS 文件访问地址失败，请稍后重试' });
      }

      const queryEntries: Array<{ name: string; value: string }> = [
        { name: 'OSSAccessKeyId', value: credentials.accessKeyId },
        { name: 'Expires', value: String(expires) },
        { name: 'Signature', value: signature },
        ...subresources.map((item) => ({
          name: item.key,
          value: item.value ?? '',
        })),
      ];
      const query = queryEntries
        .map(
          (entry) =>
            `${encodeOssQueryComponent(entry.name)}=${encodeOssQueryComponent(entry.value)}`,
        )
        .join('&');
      const url = `${config.signedUrlOrigin}/${encodeOssObjectKeyPath(objectKey)}?${query}`;
      return {
        url,
        expiresAt: new Date(expires * 1000).toISOString(),
      };
    } catch (error) {
      // 已是业务异常时直接抛出（消息均为静态安全文案，不含配置值/URL/密钥）
      if (error instanceof AppException) {
        throw error;
      }
      throw ossSignFailed(undefined, { message: '生成 OSS 文件访问地址失败，请稍后重试' });
    }
  }
}

/** 根据应用配置与可注入 STS 客户端创建签名 URL 服务（默认有效期取 OSS_SIGNED_URL_TTL_SECONDS）。 */
export function createOssSignedUrlSignerFromConfig(
  config: Pick<
    AppConfigService,
    'ossBucket' | 'ossSignedUrlDomain' | 'ossSignedUrlTtlSeconds' | 'ossStsDurationSeconds'
  >,
  stsClient: StsClient,
  options: {
    now?: () => Date;
    sessionName?: (objectKey: string) => string;
  } = {},
): OssSignedUrlService {
  return new OssSignedUrlService({
    bucket: config.ossBucket,
    signedUrlDomain: config.ossSignedUrlDomain,
    defaultTtlSeconds: config.ossSignedUrlTtlSeconds,
    stsDurationSeconds: config.ossStsDurationSeconds,
    stsClient,
    ...(options.now ? { now: options.now } : {}),
    ...(options.sessionName ? { sessionName: options.sessionName } : {}),
  });
}
