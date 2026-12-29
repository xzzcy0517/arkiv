import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogLevel, NodeEnv, ValidatedEnv } from './env.validation';
import { isOssConfigReady, OssConfigValidation, StorageMode } from './oss-config';

/**
 * 类型安全的配置访问封装。
 * 业务代码统一通过本服务读取配置，不直接访问 process.env。
 */
@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  private get<K extends keyof ValidatedEnv>(key: K): ValidatedEnv[K] {
    return this.configService.get<ValidatedEnv[K]>(key);
  }

  get nodeEnv(): NodeEnv {
    return this.get('NODE_ENV');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.get('PORT');
  }

  get logLevel(): LogLevel {
    return this.get('LOG_LEVEL');
  }

  get databaseUrl(): string {
    return this.get('DATABASE_URL');
  }

  get dbPoolSize(): number {
    return this.get('DB_POOL_SIZE');
  }

  get dataDir(): string {
    return this.get('DATA_DIR');
  }

  get maxFileSize(): number {
    return this.get('MAX_FILE_SIZE');
  }

  get chunkSize(): number {
    return this.get('CHUNK_SIZE');
  }

  get uploadMaxFiles(): number {
    return this.get('UPLOAD_MAX_FILES');
  }

  get uploadChunkConcurrency(): number {
    return this.get('UPLOAD_CHUNK_CONCURRENCY');
  }

  get uploadChunkRetry(): number {
    return this.get('UPLOAD_CHUNK_RETRY');
  }

  get authSessionTtlDays(): number {
    return this.get('AUTH_SESSION_TTL_DAYS');
  }

  get cookieSecure(): boolean {
    return this.get('COOKIE_SECURE');
  }

  get uploadSessionTtlDays(): number {
    return this.get('UPLOAD_SESSION_TTL_DAYS');
  }

  get cleanupCron(): string {
    return this.get('CLEANUP_CRON');
  }

  get mergeStaleMinutes(): number {
    return this.get('MERGE_STALE_MINUTES');
  }

  get pageSize(): number {
    return this.get('PAGE_SIZE');
  }

  get ossRegion(): string | undefined {
    return this.get('OSS_REGION');
  }

  get ossBucket(): string | undefined {
    return this.get('OSS_BUCKET');
  }

  get ossEndpoint(): string | undefined {
    return this.get('OSS_ENDPOINT');
  }

  get ossInternalEndpoint(): string | undefined {
    return this.get('OSS_INTERNAL_ENDPOINT');
  }

  get ossUseInternalEndpoint(): boolean {
    return this.get('OSS_USE_INTERNAL_ENDPOINT');
  }

  /**
   * 服务端调用 OSS API 使用的 Endpoint：按 OSS_USE_INTERNAL_ENDPOINT 选择内网或公网。
   * 浏览器直传与签名 URL 同样不得使用该地址，必须使用 ossCustomDomain / ossSignedUrlDomain。
   */
  get ossServerEndpoint(): string | undefined {
    return this.ossUseInternalEndpoint ? this.ossInternalEndpoint : this.ossEndpoint;
  }

  /** 浏览器分片直传与 CDN 未启用时签名 URL 使用的 HTTPS 自定义域名（不带结尾 /）。 */
  get ossCustomDomain(): string | undefined {
    return this.get('OSS_CUSTOM_DOMAIN');
  }

  /** 预览/下载签名 URL 使用的 CDN 加速域名（可选，不带结尾 /）。 */
  get ossCdnDomain(): string | undefined {
    return this.get('OSS_CDN_DOMAIN');
  }

  /** 预览/下载签名 URL 实际使用的 HTTPS 域名：配置 CDN 时用 CDN，否则回退自定义域名。 */
  get ossSignedUrlDomain(): string | undefined {
    return this.ossCdnDomain ?? this.ossCustomDomain;
  }

  get ossAccessKeyId(): string | undefined {
    return this.get('OSS_ACCESS_KEY_ID');
  }

  get ossAccessKeySecret(): string | undefined {
    return this.get('OSS_ACCESS_KEY_SECRET');
  }

  get ossRoleArn(): string | undefined {
    return this.get('OSS_ROLE_ARN');
  }

  get ossUploadPrefix(): string {
    return this.get('OSS_UPLOAD_PREFIX');
  }

  get ossStsDurationSeconds(): number {
    return this.get('OSS_STS_DURATION_SECONDS');
  }

  get ossSignedUrlTtlSeconds(): number {
    return this.get('OSS_SIGNED_URL_TTL_SECONDS');
  }

  get ossConfigValidation(): OssConfigValidation {
    return this.get('OSS_CONFIG_VALIDATION');
  }

  /** 当前存储模式下 OSS 配置是否就绪：LOCAL 恒为 true，OSS 需完整且合法。 */
  isOssConfigReady(mode: StorageMode): boolean {
    return isOssConfigReady(this.ossConfigValidation, mode);
  }
}
