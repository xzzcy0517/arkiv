import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { validateEnvironment, type ValidatedEnv } from '../config/env.validation';
import { OSS_REQUIRED_VARIABLES } from '../config/oss-config';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import type { OssClient } from '../storage/oss/oss-client.types';
import type { StsClient } from '../storage/oss/sts-client.types';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { OssConfigStatusService } from './oss-config-status.service';
import { OssStsCredentialsService } from './oss-sts-credentials.service';
import {
  buildStorageProbeContent,
  buildStorageProbeObjectKey,
  STORAGE_CONNECTION_TEST_KEY_SEGMENT,
  StorageConnectionTestService,
} from './storage-connection-test.service';
import { SystemSettingsService } from './system-settings.service';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const BUCKET = 'arkiv-files-prod-7k2m';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tStorageTestAccessKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'storage-test-permanent-secret-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.storageTestTempAccessKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'storage-test-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'storage-test-temp-security-token-marker';

const VALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

function createCaptureLogger(): { logger: PinoLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const record =
    (level: LogEntry['level']) =>
    (fields: Record<string, unknown>, message: string): void => {
      entries.push({ level, fields, message });
    };
  const logger = {
    setContext: jest.fn(),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  } as unknown as PinoLogger;
  return { logger, entries };
}

function createConfig(
  overrides: Record<string, string | undefined> = {},
  options: { withOss?: boolean } = {},
): AppConfigService {
  const raw: Record<string, string> = {
    DATABASE_URL,
    ...(options.withOss === false ? {} : VALID_OSS_ENV),
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete raw[key];
    } else {
      raw[key] = value;
    }
  }
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
  // 与生产 AppConfigModule 保持一致：仅使用校验后的配置
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

function createStatusService(config: AppConfigService): OssConfigStatusService {
  return new OssConfigStatusService(config, {
    getStorageMode: jest.fn(),
  } as unknown as SystemSettingsService);
}

function createStsFake(): StsFakeClient {
  return new StsFakeClient({
    roleArn: ROLE_ARN,
    accessKeyId: TEMP_ACCESS_KEY_ID,
    accessKeySecret: TEMP_ACCESS_KEY_SECRET,
    securityToken: TEMP_SECURITY_TOKEN,
  });
}

interface CreateServiceOptions {
  env?: Record<string, string | undefined>;
  withOss?: boolean;
  ossClient?: OssClient;
  stsClient?: StsClient;
  logger?: PinoLogger;
}

function createService(options: CreateServiceOptions = {}): {
  service: StorageConnectionTestService;
  config: AppConfigService;
  statusService: OssConfigStatusService;
  stsClient: StsClient;
  ossClient: OssClient;
} {
  const config = createConfig(options.env ?? {}, { withOss: options.withOss });
  const statusService = createStatusService(config);
  const stsClient = options.stsClient ?? createStsFake();
  const ossClient = options.ossClient ?? new OssFakeClient({ bucket: BUCKET });
  const stsService = new OssStsCredentialsService(config, statusService, stsClient, options.logger);
  const service = new StorageConnectionTestService(
    config,
    statusService,
    stsService,
    ossClient,
    options.logger,
  );
  return { service, config, statusService, stsClient, ossClient };
}

function assertNoSecrets(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of [
    PERMANENT_ACCESS_KEY_ID,
    PERMANENT_ACCESS_KEY_SECRET,
    TEMP_ACCESS_KEY_ID,
    TEMP_ACCESS_KEY_SECRET,
    TEMP_SECURITY_TOKEN,
  ]) {
    expect(serialized).not.toContain(marker);
  }
}

describe('StorageConnectionTestService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('buildStorageProbeObjectKey', () => {
    it('在规范化前缀下的隔离目录中生成探针对象键，内容极小且含随机标识', () => {
      const probeId = '11111111-2222-4333-8444-555555555555';
      expect(buildStorageProbeObjectKey('dev/', probeId)).toBe(
        `dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/${probeId}`,
      );
      expect(buildStorageProbeObjectKey('arkiv', probeId)).toBe(
        `arkiv/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/${probeId}`,
      );
      expect(buildStorageProbeObjectKey('/dev/', probeId)).toBe(
        `dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/${probeId}`,
      );
      expect(buildStorageProbeObjectKey('dev/', probeId)).not.toContain('/files/');

      const content = buildStorageProbeContent(probeId);
      expect(content.length).toBeGreaterThan(0);
      expect(content.length).toBeLessThanOrEqual(128);
      expect(content.toString('utf8')).toContain(probeId);
    });

    it('非法前缀/探针标识被拒绝且错误不包含原始输入值', () => {
      for (const badPrefix of ['../secret-prefix', 'a/../b/', '', 'bad\u0000prefix']) {
        let thrown: unknown;
        try {
          buildStorageProbeObjectKey(badPrefix, 'probe-id');
        } catch (caught: unknown) {
          thrown = caught;
        }
        expect(thrown).toBeInstanceOf(AppException);
        expect(thrown).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
        expect((thrown as AppException).getStatus()).toBe(503);
        const serialized = JSON.stringify({
          message: (thrown as Error).message,
          code: (thrown as AppException).code,
          details: (thrown as AppException).details,
        });
        expect(serialized).not.toContain('secret-prefix');
        expect(serialized).not.toContain('bad');
      }

      let thrown: unknown;
      try {
        buildStorageProbeObjectKey('dev/', '../evil');
      } catch (caught: unknown) {
        thrown = caught;
      }
      expect(thrown).toBeInstanceOf(AppException);
      expect(thrown).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect((thrown as Error).message).not.toContain('../evil');
    });
  });

  it('配置缺失时返回 503 STORAGE_NOT_CONFIGURED（仅缺失变量名），不调用 STS/OSS', async () => {
    const ossFake = new OssFakeClient({ bucket: BUCKET });
    const stsClient = createStsFake();
    const { logger, entries } = createCaptureLogger();
    const { service } = createService({
      withOss: false,
      ossClient: ossFake,
      stsClient,
      logger,
    });

    const error = await service.testOssConnection().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.STORAGE_NOT_CONFIGURED,
      details: {
        missingVariables: [...OSS_REQUIRED_VARIABLES],
        issues: [],
      },
    });
    expect((error as AppException).getStatus()).toBe(503);
    expect((error as AppException).message).toContain('OSS 存储配置不完整或无效');
    expect(ossFake.calls).toHaveLength(0);
    expect(stsClient.calls).toHaveLength(0);

    const configEntry = entries.find((entry) => entry.fields.step === 'config');
    expect(configEntry).toMatchObject({
      level: 'error',
      fields: { errorCode: ErrorCode.STORAGE_NOT_CONFIGURED, outcome: 'failure' },
    });
    expect(JSON.stringify(error)).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(JSON.stringify(entries)).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
  });

  it('配置格式非法时返回 503，错误与日志仅含变量名/规则且不回显配置值', async () => {
    const ossFake = new OssFakeClient({ bucket: BUCKET });
    const stsClient = createStsFake();
    const { logger, entries } = createCaptureLogger();
    const { service } = createService({
      env: {
        OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc',
        OSS_UPLOAD_PREFIX: '../secret-prefix/',
        OSS_STS_DURATION_SECONDS: '60',
      },
      ossClient: ossFake,
      stsClient,
      logger,
    });

    const error = await service.testOssConnection().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect((error as AppException).getStatus()).toBe(503);
    const details = (error as AppException).details as {
      missingVariables: string[];
      issues: Array<{ variable: string; rule: string }>;
    };
    expect(details.missingVariables).toEqual([]);
    expect(details.issues.map((issue) => issue.variable).sort()).toEqual([
      'OSS_CUSTOM_DOMAIN',
      'OSS_STS_DURATION_SECONDS',
      'OSS_UPLOAD_PREFIX',
    ]);
    const serialized = JSON.stringify([error, entries]);
    expect(serialized).not.toContain('http://oss.iwujiang.cc');
    expect(serialized).not.toContain('secret-prefix');
    expect(serialized).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(serialized).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsClient.calls).toHaveLength(0);
  });

  it('读取内容与写入不一致时返回读取失败、销毁流并清理探针', async () => {
    const ossFake = new OssFakeClient({ bucket: BUCKET });
    const originalGetObject = ossFake.getObject.bind(ossFake);
    const tamperedStream = Readable.from(Buffer.from('x'.repeat(256)));
    jest.spyOn(ossFake, 'getObject').mockImplementation(async (input) => {
      const result = await originalGetObject(input);
      return { ...result, stream: tamperedStream };
    });
    const { service } = createService({ ossClient: ossFake });

    const error = await service.testOssConnection().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      details: { step: 'read' },
    });
    expect((error as AppException).getStatus()).toBe(502);
    expect((error as AppException).message).toContain('读取 OSS 探针对象失败');
    expect((error as AppException).message).toContain('内容与写入不一致');
    expect(tamperedStream.destroyed).toBe(true);

    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const probeKey = ossFake.calls[0]?.objectKey ?? '';
    expect(probeKey.length).toBeGreaterThan(0);
    expect(ossFake.hasObject(probeKey)).toBe(false);
  });

  it('读取流报错时返回脱敏读取失败并清理探针', async () => {
    const ossFake = new OssFakeClient({ bucket: BUCKET });
    const originalGetObject = ossFake.getObject.bind(ossFake);
    jest.spyOn(ossFake, 'getObject').mockImplementation(async (input) => {
      const result = await originalGetObject(input);
      const failingStream = new Readable({
        read() {
          this.destroy(
            new Error(
              `stream failed SecurityToken=${TEMP_SECURITY_TOKEN} ` +
                `url=https://oss.iwujiang.cc/x?Signature=signed-secret`,
            ),
          );
        },
      });
      return { ...result, stream: failingStream };
    });
    const { service } = createService({ ossClient: ossFake });

    const error = await service.testOssConnection().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      details: { step: 'read' },
    });
    expect((error as AppException).message).toContain('读取 OSS 探针对象失败');
    assertNoSecrets(error);
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const probeKey = ossFake.calls[0]?.objectKey ?? '';
    expect(ossFake.hasObject(probeKey)).toBe(false);
  });

  it('写入失败且清理也失败时返回主错误，并在日志记录脱敏清理失败信息', async () => {
    const ossFake = new OssFakeClient({ bucket: BUCKET });
    ossFake.failNext('putObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'put-req-001',
      message: `AccessDenied: AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
    });
    ossFake.failNext('deleteObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'delete-req-001',
      message: `AccessDenied: SecurityToken=${TEMP_SECURITY_TOKEN}`,
    });
    const stsClient = createStsFake();
    const { logger, entries } = createCaptureLogger();
    const { service } = createService({ ossClient: ossFake, stsClient, logger });

    const error = await service.testOssConnection().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_UPLOAD_FAILED,
      details: {
        step: 'write',
        ossCode: 'AccessDenied',
        requestId: 'put-req-001',
      },
    });
    expect((error as AppException).getStatus()).toBe(502);
    expect(stsClient.calls).toHaveLength(1);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['putObject', 'deleteObject']);

    const cleanupEntry = entries.find(
      (entry) => entry.level === 'error' && entry.fields.step === 'delete',
    );
    expect(cleanupEntry).toMatchObject({
      fields: {
        outcome: 'failure',
        errorCode: 'OSS_UPLOAD_FAILED',
        ossCode: 'AccessDenied',
        requestId: 'delete-req-001',
      },
    });
    expect(cleanupEntry?.message).toContain('清理失败');
    const primaryEntry = entries.find(
      (entry) => entry.level === 'error' && entry.fields.step === 'write',
    );
    expect(primaryEntry).toMatchObject({
      fields: { outcome: 'failure', errorCode: 'OSS_UPLOAD_FAILED', requestId: 'put-req-001' },
    });
    assertNoSecrets(error);
    assertNoSecrets(entries);
  });
});
