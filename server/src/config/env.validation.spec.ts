import { ConfigService } from '@nestjs/config';
import * as path from 'node:path';
import { AppConfigService } from './app-config.service';
import { PROJECT_ROOT } from './config-paths';
import {
  DEFAULT_CHUNK_SIZE,
  DEFAULT_MAX_FILE_SIZE,
  EnvironmentValidationError,
  ValidatedEnv,
  validateEnvironment,
} from './env.validation';
import { OSS_REQUIRED_VARIABLES } from './oss-config';

const VALID_DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';

function createRawEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    DATABASE_URL: VALID_DATABASE_URL,
    ...overrides,
  };
}

function expectValidationError(raw: Record<string, string>): EnvironmentValidationError {
  try {
    validateEnvironment(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvironmentValidationError);
    return error as EnvironmentValidationError;
  }
  throw new Error('预期环境变量校验失败，但校验通过了');
}

describe('validateEnvironment', () => {
  it('仅提供 DATABASE_URL 时填充全部默认值', () => {
    const env = validateEnvironment(createRawEnv());

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.DATABASE_URL).toBe(VALID_DATABASE_URL);
    expect(env.DB_POOL_SIZE).toBe(10);
    expect(env.DATA_DIR).toBe(path.resolve(PROJECT_ROOT, 'data'));
    expect(env.MAX_FILE_SIZE).toBe(DEFAULT_MAX_FILE_SIZE);
    expect(env.CHUNK_SIZE).toBe(DEFAULT_CHUNK_SIZE);
    expect(env.UPLOAD_MAX_FILES).toBe(3);
    expect(env.UPLOAD_CHUNK_CONCURRENCY).toBe(3);
    expect(env.UPLOAD_CHUNK_RETRY).toBe(3);
    expect(env.AUTH_SESSION_TTL_DAYS).toBe(7);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.UPLOAD_SESSION_TTL_DAYS).toBe(7);
    expect(env.CLEANUP_CRON).toBe('0 * * * *');
    expect(env.MERGE_STALE_MINUTES).toBe(30);
    expect(env.PAGE_SIZE).toBe(20);
    expect(env.OSS_REGION).toBeUndefined();
    expect(env.OSS_BUCKET).toBeUndefined();
    expect(env.OSS_ENDPOINT).toBeUndefined();
    expect(env.OSS_INTERNAL_ENDPOINT).toBeUndefined();
    expect(env.OSS_USE_INTERNAL_ENDPOINT).toBe(false);
    expect(env.OSS_CUSTOM_DOMAIN).toBeUndefined();
    expect(env.OSS_CDN_DOMAIN).toBeUndefined();
    expect(env.OSS_ACCESS_KEY_ID).toBeUndefined();
    expect(env.OSS_ACCESS_KEY_SECRET).toBeUndefined();
    expect(env.OSS_ROLE_ARN).toBeUndefined();
    expect(env.OSS_UPLOAD_PREFIX).toBe('dev/');
    expect(env.OSS_STS_DURATION_SECONDS).toBe(3600);
    expect(env.OSS_SIGNED_URL_TTL_SECONDS).toBe(3600);
    expect(env.OSS_CONFIG_VALIDATION).toEqual({
      complete: false,
      valid: true,
      missingVariables: [...OSS_REQUIRED_VARIABLES],
      issues: [],
    });
  });

  it('将字符串配置转换为正确的类型并保留显式值', () => {
    const env = validateEnvironment(
      createRawEnv({
        NODE_ENV: 'production',
        PORT: '4001',
        LOG_LEVEL: 'debug',
        DB_POOL_SIZE: '25',
        DATA_DIR: '/tmp/arkiv-data',
        MAX_FILE_SIZE: '1048576',
        CHUNK_SIZE: '65536',
        UPLOAD_MAX_FILES: '5',
        UPLOAD_CHUNK_CONCURRENCY: '4',
        UPLOAD_CHUNK_RETRY: '0',
        AUTH_SESSION_TTL_DAYS: '14',
        COOKIE_SECURE: 'true',
        UPLOAD_SESSION_TTL_DAYS: '3',
        CLEANUP_CRON: '*/5 * * * *',
        MERGE_STALE_MINUTES: '15',
        PAGE_SIZE: '50',
      }),
    );

    expect(env).toEqual({
      NODE_ENV: 'production',
      PORT: 4001,
      LOG_LEVEL: 'debug',
      DATABASE_URL: VALID_DATABASE_URL,
      DB_POOL_SIZE: 25,
      DATA_DIR: '/tmp/arkiv-data',
      MAX_FILE_SIZE: 1048576,
      CHUNK_SIZE: 65536,
      UPLOAD_MAX_FILES: 5,
      UPLOAD_CHUNK_CONCURRENCY: 4,
      UPLOAD_CHUNK_RETRY: 0,
      AUTH_SESSION_TTL_DAYS: 14,
      COOKIE_SECURE: true,
      UPLOAD_SESSION_TTL_DAYS: 3,
      CLEANUP_CRON: '*/5 * * * *',
      MERGE_STALE_MINUTES: 15,
      PAGE_SIZE: 50,
      OSS_REGION: undefined,
      OSS_BUCKET: undefined,
      OSS_ENDPOINT: undefined,
      OSS_INTERNAL_ENDPOINT: undefined,
      OSS_USE_INTERNAL_ENDPOINT: false,
      OSS_CUSTOM_DOMAIN: undefined,
      OSS_CDN_DOMAIN: undefined,
      OSS_ACCESS_KEY_ID: undefined,
      OSS_ACCESS_KEY_SECRET: undefined,
      OSS_ROLE_ARN: undefined,
      OSS_UPLOAD_PREFIX: 'arkiv/',
      OSS_STS_DURATION_SECONDS: 3600,
      OSS_SIGNED_URL_TTL_SECONDS: 3600,
      OSS_CONFIG_VALIDATION: {
        complete: false,
        valid: true,
        missingVariables: [...OSS_REQUIRED_VARIABLES],
        issues: [],
      },
    });
  });

  it('相对 DATA_DIR 基于仓库根目录解析', () => {
    const env = validateEnvironment(createRawEnv({ DATA_DIR: './custom-data' }));
    expect(env.DATA_DIR).toBe(path.resolve(PROJECT_ROOT, 'custom-data'));
  });

  it('缺少 DATABASE_URL 时抛出明确错误', () => {
    const error = expectValidationError({});

    expect(error.message).toContain('DATABASE_URL 为必填项');
    expect(error.issues).toHaveLength(1);
  });

  it('DATABASE_URL 非法时报错且不回显原始值或密码', () => {
    const secret = 'super-secret-password';
    const error = expectValidationError({
      DATABASE_URL: `postgres://arkiv:${secret}@localhost:3306/arkiv`,
    });

    expect(error.message).toContain('DATABASE_URL 必须是合法的 MySQL 连接串');
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain('postgres://');
  });

  it('收集全部非法配置并只输出变量名与规则', () => {
    const secret = 'another-secret-password';
    const error = expectValidationError({
      NODE_ENV: 'staging',
      PORT: '70000',
      LOG_LEVEL: 'trace',
      DATABASE_URL: `http://arkiv:${secret}@localhost:3306/arkiv`,
      DB_POOL_SIZE: '0',
      CHUNK_SIZE: '100',
      UPLOAD_MAX_FILES: 'abc',
      UPLOAD_CHUNK_CONCURRENCY: '0',
      UPLOAD_CHUNK_RETRY: '-1',
      AUTH_SESSION_TTL_DAYS: '0',
      COOKIE_SECURE: 'yes',
      UPLOAD_SESSION_TTL_DAYS: '0',
      CLEANUP_CRON: 'every minute',
      MERGE_STALE_MINUTES: '0',
      PAGE_SIZE: '101',
    });

    expect(error.issues.length).toBeGreaterThanOrEqual(14);
    for (const key of [
      'NODE_ENV',
      'PORT',
      'LOG_LEVEL',
      'DATABASE_URL',
      'DB_POOL_SIZE',
      'CHUNK_SIZE',
      'UPLOAD_MAX_FILES',
      'UPLOAD_CHUNK_CONCURRENCY',
      'UPLOAD_CHUNK_RETRY',
      'AUTH_SESSION_TTL_DAYS',
      'COOKIE_SECURE',
      'UPLOAD_SESSION_TTL_DAYS',
      'CLEANUP_CRON',
      'MERGE_STALE_MINUTES',
      'PAGE_SIZE',
    ]) {
      expect(error.message).toContain(key);
    }
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain('staging');
    expect(error.message).not.toContain('every minute');
  });

  it('COOKIE_SECURE 仅接受 true/false（大小写不敏感）', () => {
    expect(validateEnvironment(createRawEnv({ COOKIE_SECURE: 'TRUE' })).COOKIE_SECURE).toBe(true);
    expect(validateEnvironment(createRawEnv({ COOKIE_SECURE: 'False' })).COOKIE_SECURE).toBe(false);
  });
});

describe('AppConfigService', () => {
  it('通过类型安全 getter 暴露校验后的配置', () => {
    const validated: ValidatedEnv = validateEnvironment(
      createRawEnv({
        NODE_ENV: 'test',
        PORT: '3100',
        COOKIE_SECURE: 'true',
        PAGE_SIZE: '30',
      }),
    );
    const configService = new ConfigService<ValidatedEnv, true>(validated);
    const appConfig = new AppConfigService(configService);

    expect(appConfig.nodeEnv).toBe('test');
    expect(appConfig.isProduction).toBe(false);
    expect(appConfig.port).toBe(3100);
    expect(appConfig.databaseUrl).toBe(VALID_DATABASE_URL);
    expect(appConfig.cookieSecure).toBe(true);
    expect(appConfig.pageSize).toBe(30);
    expect(appConfig.dataDir).toBe(path.resolve(PROJECT_ROOT, 'data'));
    expect(appConfig.uploadChunkRetry).toBe(3);
  });
});
