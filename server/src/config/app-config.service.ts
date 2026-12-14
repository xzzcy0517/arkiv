import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogLevel, NodeEnv, ValidatedEnv } from './env.validation';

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
}
