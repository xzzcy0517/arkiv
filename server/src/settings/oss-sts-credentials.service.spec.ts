import { DynamicModule, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { AliyunStsClient, type StsHttpTransport } from '../storage/oss/aliyun-sts.client';
import { StsClientError } from '../storage/oss/sts-client.errors';
import {
  STS_CLIENT,
  type StsAssumeRoleResult,
  type StsClient,
} from '../storage/oss/sts-client.types';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { OssConfigStatusService } from './oss-config-status.service';
import {
  buildOssUploadRoleSessionName,
  buildOssUploadSessionPolicy,
  OSS_UPLOAD_HASHED_SESSION_NAME_PREFIX,
  OSS_UPLOAD_SESSION_NAME_PREFIX,
  OssStsCredentialsService,
  type OssUploadCredentialsInput,
} from './oss-sts-credentials.service';
import { SettingsModule } from './settings.module';
import { SystemSettingsService } from './system-settings.service';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const BUCKET = 'arkiv-files-prod-7k2m';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tUploadStsMockAccessKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'upload-sts-permanent-secret-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.uploadTempAccessKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'upload-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'upload-temp-token+/=marker';
const FIXED_NOW = new Date('2026-12-24T01:00:00.000Z');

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
  OSS_STS_DURATION_SECONDS: '1800',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const OBJECT_KEY = `dev/files/${SESSION_ID}/8f3c2a9e-0b7d-4c5e-9a1f-1234567890ab.pdf`;

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

interface CaptureLogger {
  logger: PinoLogger;
  entries: LogEntry[];
}

function createCaptureLogger(): CaptureLogger {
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
  // 与生产 AppConfigModule 一致：只读取校验后的配置，避免回退读取 process.env 中由 .env 加载的原始值
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

function createStatusService(config: AppConfigService): OssConfigStatusService {
  return new OssConfigStatusService(config, {
    getStorageMode: jest.fn(),
  } as unknown as SystemSettingsService);
}

function createStsFake(overrides: Partial<ConstructorParameters<typeof StsFakeClient>[0]> = {}) {
  return new StsFakeClient({
    now: () => FIXED_NOW,
    roleArn: ROLE_ARN,
    accessKeyId: TEMP_ACCESS_KEY_ID,
    accessKeySecret: TEMP_ACCESS_KEY_SECRET,
    securityToken: TEMP_SECURITY_TOKEN,
    ...overrides,
  });
}

interface CreateServiceOptions {
  env?: Record<string, string | undefined>;
  stsClient?: StsClient;
  logger?: PinoLogger;
}

function createService(options: CreateServiceOptions = {}): {
  service: OssStsCredentialsService;
  config: AppConfigService;
  stsClient: StsClient;
} {
  const config = createConfig(options.env ?? {});
  const status = createStatusService(config);
  const stsClient = options.stsClient ?? createStsFake();
  const service = new OssStsCredentialsService(config, status, stsClient, options.logger);
  return { service, config, stsClient };
}

function parsePolicy(policy: string): {
  Version?: unknown;
  Statement?: Array<{
    Effect?: unknown;
    Action?: unknown;
    Resource?: unknown;
  }>;
} {
  return JSON.parse(policy) as {
    Version?: unknown;
    Statement?: Array<{ Effect?: unknown; Action?: unknown; Resource?: unknown }>;
  };
}

function expectSinglePutObjectPolicy(policy: string, bucket: string, objectKey: string): void {
  const parsed = parsePolicy(policy);
  expect(parsed).toEqual({
    Version: '1',
    Statement: [
      {
        Effect: 'Allow',
        Action: ['oss:PutObject'],
        Resource: [`acs:oss:*:*:${bucket}/${objectKey}`],
      },
    ],
  });
  expect(parsed.Statement).toHaveLength(1);
  expect(parsed.Statement?.[0]?.Action).toEqual(['oss:PutObject']);
  expect(parsed.Statement?.[0]?.Resource).toEqual([`acs:oss:*:*:${bucket}/${objectKey}`]);
  // 对象部分不允许出现通配符；ARN 前缀中的两个 `*` 是固定格式
  const resource = `acs:oss:*:*:${bucket}/${objectKey}`;
  expect((parsed.Statement?.[0]?.Resource as string[])[0]).toBe(resource);
  expect(resource.slice(`acs:oss:*:*:${bucket}/`.length)).toBe(objectKey);
  expect(resource.slice(`acs:oss:*:*:${bucket}/`.length)).not.toContain('*');
  expect(policy).not.toContain('oss:GetObject');
  expect(policy).not.toContain('oss:DeleteObject');
  expect(policy).not.toContain('oss:AbortMultipartUpload');
}

function expectNoSensitiveMarkers(value: unknown): void {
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
  expect(serialized).not.toContain('sig-marker');
  expect(serialized).not.toContain('raw-token-marker');
}

function createGlobalMockModule(
  providers: Array<{ provide: unknown; useValue: unknown }>,
  exports: unknown[],
): DynamicModule {
  return {
    global: true,
    module: class MockGlobalModule {},
    providers: providers as Provider[],
    exports: exports as NonNullable<DynamicModule['exports']>,
  };
}

describe('OSS 上传 STS 凭证与 Session Policy', () => {
  it('为单个 objectKey 生成精确 PutObject Session Policy 并返回四项临时凭证', async () => {
    const { logger, entries } = createCaptureLogger();
    const stsClient = createStsFake();
    const { service } = createService({ stsClient, logger });

    const result = await service.createUploadCredentials({
      sessionId: SESSION_ID,
      objectKey: OBJECT_KEY,
    });

    expect(result).toEqual({
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
      expiration: new Date(FIXED_NOW.getTime() + 1800_000).toISOString(),
    });
    expect(Object.keys(result).sort()).toEqual([
      'accessKeyId',
      'accessKeySecret',
      'expiration',
      'securityToken',
    ]);
    // 返回值仅包含临时凭证，绝不包含服务端永久 AccessKey/Secret
    const resultJson = JSON.stringify(result);
    expect(resultJson).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(resultJson).not.toContain(PERMANENT_ACCESS_KEY_SECRET);

    expect(stsClient.calls).toHaveLength(1);
    const call = stsClient.calls[0];
    expect(call?.input.roleArn).toBeUndefined();
    expect(call?.roleArn).toBe(ROLE_ARN);
    expect(call?.input.roleSessionName).toBe(`${OSS_UPLOAD_SESSION_NAME_PREFIX}${SESSION_ID}`);
    expect(call?.input.roleSessionName.length).toBeLessThanOrEqual(64);
    expect(call?.durationSeconds).toBe(1800);
    expect(call?.input.policy).toBe(buildOssUploadSessionPolicy(BUCKET, OBJECT_KEY));
    expectSinglePutObjectPolicy(call?.input.policy ?? '', BUCKET, OBJECT_KEY);
    expect(call?.input.policy).not.toContain('wildcard');

    // 成功日志仅输出安全元数据，不包含任何临时/永久凭证
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'debug',
      fields: {
        storageType: 'OSS',
        operation: 'assumeRoleForUpload',
        sessionId: SESSION_ID,
        objectKey: OBJECT_KEY,
        durationSeconds: 1800,
        outcome: 'success',
      },
      message: '签发 OSS 上传临时凭证成功',
    });
    expectNoSensitiveMarkers(entries);
  });

  it('不同 objectKey 的策略各自精确匹配且不共享权限', async () => {
    const stsClient = createStsFake();
    const { service } = createService({ stsClient });
    const objectKeyA = 'dev/files/session-a/object-a.pdf';
    const objectKeyB = 'dev/files/session-b/nested/object-b.docx';
    const sessionIdA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const sessionIdB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const first = await service.createUploadCredentials({
      sessionId: sessionIdA,
      objectKey: objectKeyA,
    });
    const second = await service.createUploadCredentials({
      sessionId: sessionIdB,
      objectKey: objectKeyB,
    });

    expect(first.accessKeyId).toBe(TEMP_ACCESS_KEY_ID);
    expect(second.accessKeyId).toBe(TEMP_ACCESS_KEY_ID);
    expect(stsClient.calls).toHaveLength(2);
    const policyA = stsClient.calls[0]?.input.policy ?? '';
    const policyB = stsClient.calls[1]?.input.policy ?? '';
    expectSinglePutObjectPolicy(policyA, BUCKET, objectKeyA);
    expectSinglePutObjectPolicy(policyB, BUCKET, objectKeyB);
    expect(policyA).not.toBe(policyB);
    expect(policyA).not.toContain(objectKeyB);
    expect(policyB).not.toContain(objectKeyA);
    expect(parsePolicy(policyA).Statement?.[0]?.Resource).toEqual([
      `acs:oss:*:*:${BUCKET}/${objectKeyA}`,
    ]);
    expect(parsePolicy(policyB).Statement?.[0]?.Resource).toEqual([
      `acs:oss:*:*:${BUCKET}/${objectKeyB}`,
    ]);
    expect(stsClient.calls[0]?.input.roleSessionName).not.toBe(
      stsClient.calls[1]?.input.roleSessionName,
    );
  });

  it('会话名按 sessionId 唯一并满足 STS 长度/字符规则', async () => {
    const uuidSessionId = SESSION_ID;
    expect(buildOssUploadRoleSessionName(uuidSessionId)).toBe(
      `${OSS_UPLOAD_SESSION_NAME_PREFIX}${uuidSessionId}`,
    );
    expect(buildOssUploadRoleSessionName(uuidSessionId)).toBe(
      buildOssUploadRoleSessionName(uuidSessionId),
    );

    const maxSafeSessionId = 'a'.repeat(58);
    expect(buildOssUploadRoleSessionName(maxSafeSessionId)).toBe(
      `${OSS_UPLOAD_SESSION_NAME_PREFIX}${maxSafeSessionId}`,
    );
    expect(buildOssUploadRoleSessionName(maxSafeSessionId).length).toBe(64);

    const longSessionIdA = `session-${'a'.repeat(120)}`;
    const longSessionIdB = `session-${'a'.repeat(119)}b`;
    const longNameA = buildOssUploadRoleSessionName(longSessionIdA);
    const longNameB = buildOssUploadRoleSessionName(longSessionIdB);
    expect(longNameA).toMatch(/^arkiv-h-[0-9a-f]{48}$/);
    expect(longNameA.startsWith(OSS_UPLOAD_HASHED_SESSION_NAME_PREFIX)).toBe(true);
    expect(longNameA.length).toBeLessThanOrEqual(64);
    expect(longNameB).toMatch(/^arkiv-h-[0-9a-f]{48}$/);
    expect(longNameA).not.toBe(longNameB);

    const unsafeSessionId = 'session:with/unsafe chars*?';
    const unsafeName = buildOssUploadRoleSessionName(unsafeSessionId);
    expect(unsafeName).toMatch(/^arkiv-h-[0-9a-f]{48}$/);
    expect(unsafeName).not.toContain(' ');
    expect(unsafeName).not.toContain('*');
    expect(unsafeName).not.toContain('?');
    expect(unsafeName).toMatch(/^[A-Za-z0-9._@-]{2,64}$/);

    const names = new Set(
      Array.from({ length: 100 }, (_, index) => buildOssUploadRoleSessionName(`session-${index}`)),
    );
    expect(names.size).toBe(100);
    for (const name of names) {
      expect(name).toMatch(/^[A-Za-z0-9._@-]{2,64}$/);
    }

    for (const invalidSessionId of [
      '',
      '   ',
      'bad\nsession',
      'bad\rsession',
      'bad\0session',
      null,
      undefined,
      123,
    ]) {
      const error = (() => {
        try {
          buildOssUploadRoleSessionName(invalidSessionId as never);
          return undefined;
        } catch (caught: unknown) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
    }

    // 服务调用时不同会话的 RoleSessionName 不同，同会话重复签发保持同名
    const stsClient = createStsFake();
    const { service } = createService({ stsClient });
    await service.createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY });
    await service.createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY });
    await service.createUploadCredentials({
      sessionId: '22222222-3333-4444-8555-666666666666',
      objectKey: OBJECT_KEY,
    });
    const roleSessionNames = stsClient.calls.map((call) => call.input.roleSessionName);
    expect(roleSessionNames[0]).toBe(`${OSS_UPLOAD_SESSION_NAME_PREFIX}${SESSION_ID}`);
    expect(roleSessionNames[1]).toBe(roleSessionNames[0]);
    expect(roleSessionNames[2]).not.toBe(roleSessionNames[0]);
  });

  it('有效期取 OSS_STS_DURATION_SECONDS（默认 3600），支持合法覆盖并拒绝越界值', async () => {
    const durationCases: Array<{ env?: string; expected: number }> = [
      { env: undefined, expected: 3600 },
      { env: '900', expected: 900 },
      { env: '1800', expected: 1800 },
      { env: '3600', expected: 3600 },
    ];
    for (const testCase of durationCases) {
      const stsClient = createStsFake();
      const { service } = createService({
        env: { OSS_STS_DURATION_SECONDS: testCase.env },
        stsClient,
      });
      await service.createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY });
      expect(stsClient.calls[0]?.durationSeconds).toBe(testCase.expected);
      expect(stsClient.calls[0]?.input.durationSeconds).toBe(testCase.expected);
    }

    const overrideSts = createStsFake();
    const { service: overrideService } = createService({
      env: { OSS_STS_DURATION_SECONDS: '1800' },
      stsClient: overrideSts,
    });
    await overrideService.createUploadCredentials({
      sessionId: SESSION_ID,
      objectKey: OBJECT_KEY,
      durationSeconds: 1200,
    });
    expect(overrideSts.calls[0]?.durationSeconds).toBe(1200);

    const invalidSts = createStsFake();
    const { service: invalidService } = createService({ stsClient: invalidSts });
    for (const durationSeconds of [0, 899, 3601, 900.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const error = await invalidService
        .createUploadCredentials({
          sessionId: SESSION_ID,
          objectKey: OBJECT_KEY,
          durationSeconds,
        })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
      expect((error as AppException).getStatus()).toBe(502);
      expect(JSON.stringify(error)).not.toContain('3601');
    }
    expect(invalidSts.calls).toHaveLength(0);
  });

  it('OSS 配置不完整或非法时返回 STORAGE_NOT_CONFIGURED，不调用 STS', async () => {
    const cases: Array<{ env: Record<string, string | undefined>; withOss?: boolean }> = [
      { env: {}, withOss: false },
      { env: { OSS_BUCKET: undefined } },
      { env: { OSS_ACCESS_KEY_SECRET: undefined } },
      { env: { OSS_ROLE_ARN: undefined } },
      { env: { OSS_ENDPOINT: 'not-a-url' } },
      { env: { OSS_USE_INTERNAL_ENDPOINT: 'true', OSS_INTERNAL_ENDPOINT: undefined } },
    ];
    for (const testCase of cases) {
      const stsClient = createStsFake();
      const config = createConfig(testCase.env, { withOss: testCase.withOss });
      const service = new OssStsCredentialsService(config, createStatusService(config), stsClient);
      const error = await service
        .createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect((error as AppException).getStatus()).toBe(503);
      expectNoSensitiveMarkers(error);
      expect(stsClient.calls).toHaveLength(0);
    }
  });

  it('拒绝通配符或非法 objectKey/bucket，错误不包含对象键等输入与密钥', async () => {
    const stsClient = createStsFake();
    const { service } = createService({ stsClient });
    const invalidObjectKeys: unknown[] = [
      '',
      '   ',
      '/dev/files/a.pdf',
      'dev/files/../secret-marker.pdf',
      'dev/files/./secret-marker.pdf',
      'dev/files/secret-marker*',
      'dev/files/secret-marker*.pdf',
      'dev/files/secret-marker?.pdf',
      'dev/files/secret-marker#x.pdf',
      'dev/files/secret-marker?x=1',
      'dev/files/secret-marker\n.pdf',
      'dev/files/secret-marker\r.pdf',
      'dev/files/secret-marker\0.pdf',
      'dev/files/secret-marker\\.pdf',
      'a'.repeat(1024),
      null,
      undefined,
      123,
    ];
    for (const objectKey of invalidObjectKeys) {
      const error = await service
        .createUploadCredentials({
          sessionId: SESSION_ID,
          objectKey: objectKey as never,
        })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
      expect((error as AppException).getStatus()).toBe(502);
      expect(JSON.stringify(error)).not.toContain('secret-marker');
      expectNoSensitiveMarkers(error);
    }
    expect(stsClient.calls).toHaveLength(0);

    const invalidBuckets = [
      '',
      'a',
      'UPPER',
      'bad/bucket',
      'bad bucket',
      'bad*bucket',
      'bad?bucket',
      'a'.repeat(64),
      'bucket\n',
    ];
    for (const bucket of invalidBuckets) {
      const error = (() => {
        try {
          buildOssUploadSessionPolicy(bucket, OBJECT_KEY);
          return undefined;
        } catch (caught: unknown) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
      expect(JSON.stringify(error)).not.toContain('UPPER');
      expect(JSON.stringify(error)).not.toContain('bad/bucket');
    }

    // 合法对象键中的空格/中文/符号保持原样精确进入策略
    const specialObjectKey = 'dev/files/s 1/报告(1)!+.pdf';
    const policy = buildOssUploadSessionPolicy(BUCKET, specialObjectKey);
    expectSinglePutObjectPolicy(policy, BUCKET, specialObjectKey);
    const specialSts = createStsFake();
    const { service: specialService } = createService({ stsClient: specialSts });
    await specialService.createUploadCredentials({
      sessionId: SESSION_ID,
      objectKey: specialObjectKey,
    });
    expectSinglePutObjectPolicy(specialSts.calls[0]?.input.policy ?? '', BUCKET, specialObjectKey);
  });

  it('AssumeRole 失败映射为脱敏 OSS_STS_FAILED，响应与日志不含密钥/签名', async () => {
    const sensitiveMessage = `AccessKeyId=${PERMANENT_ACCESS_KEY_ID} AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} Signature=sig-marker Authorization=OSS ${PERMANENT_ACCESS_KEY_ID}:sig-marker`;
    const stsClient = createStsFake();
    stsClient.failNext(
      Object.assign(new Error(sensitiveMessage), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'sts-upload-denied',
      }),
    );
    const { logger, entries } = createCaptureLogger();
    const { service } = createService({ stsClient, logger });

    const error = await service
      .createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      ossCode: 'AccessDenied',
      requestId: 'sts-upload-denied',
    });
    expect((error as AppException).getStatus()).toBe(502);
    expect(stsClient.calls).toHaveLength(1);
    expectNoSensitiveMarkers({
      message: (error as Error).message,
      details: (error as AppException).details,
      error,
    });

    // 失败日志保留安全排查字段，但绝不包含凭据、签名或底层敏感错误文本
    const failureEntry = entries.find((entry) => entry.level === 'error');
    expect(failureEntry).toBeDefined();
    expect(failureEntry?.fields).toMatchObject({
      storageType: 'OSS',
      operation: 'assumeRoleForUpload',
      sessionId: SESSION_ID,
      objectKey: OBJECT_KEY,
      outcome: 'failure',
      errorCode: ErrorCode.OSS_STS_FAILED,
      ossCode: 'AccessDenied',
      requestId: 'sts-upload-denied',
      retryable: false,
    });
    expectNoSensitiveMarkers(entries);
  });

  it('mock AssumeRole 超时/异常返回脱敏 OSS_STS_FAILED，且不泄露配置中的永久密钥', async () => {
    const timeoutError = Object.assign(
      new Error(`Request timed out raw-secret ${PERMANENT_ACCESS_KEY_SECRET} sig-marker`),
      { code: 'ETIMEDOUT' },
    );
    const assumeRole = jest.fn().mockRejectedValue(timeoutError);
    const rawStsClient: StsClient = { assumeRole };
    const { logger, entries } = createCaptureLogger();
    const { service } = createService({ stsClient: rawStsClient, logger });

    const error = await service
      .createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
    expect((error as StsClientError).retryable).toBe(true);
    expect((error as AppException).getStatus()).toBe(502);
    expect(assumeRole).toHaveBeenCalledTimes(1);
    expectNoSensitiveMarkers({
      message: (error as Error).message,
      details: (error as AppException).details,
      error,
    });
    expect(JSON.stringify(error)).not.toContain('raw-secret');
    expect(entries.some((entry) => entry.level === 'error')).toBe(true);
    expectNoSensitiveMarkers(entries);
    expect(JSON.stringify(entries)).not.toContain('raw-secret');
  });

  it('复用 0.5 STS 客户端的请求超时，超时后返回 OSS_STS_FAILED 且不无限等待', async () => {
    const hangingTransport: StsHttpTransport = {
      request: () => new Promise(() => undefined),
    };
    const { logger, entries } = createCaptureLogger();
    const realStsClient = new AliyunStsClient({
      accessKeyId: PERMANENT_ACCESS_KEY_ID,
      accessKeySecret: PERMANENT_ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      endpoint: 'https://sts.aliyuncs.com',
      timeoutMs: 15,
      maxRetries: 0,
      transport: hangingTransport,
    });
    const { service } = createService({ stsClient: realStsClient, logger });

    const startedAt = Date.now();
    const error = await service
      .createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY })
      .catch((caught: unknown) => caught);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(2000);
    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED, retryable: true });
    expect((error as AppException).getStatus()).toBe(502);
    expectNoSensitiveMarkers({
      message: (error as Error).message,
      details: (error as AppException).details,
      error,
    });
    expectNoSensitiveMarkers(entries);
  });

  it('拒绝非 STS. 开头、缺失字段、非法过期时间或含永久密钥的临时凭证结果', async () => {
    const baseResult: StsAssumeRoleResult = {
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
      expiration: new Date(FIXED_NOW.getTime() + 1800_000).toISOString(),
    };
    const invalidResults: unknown[] = [
      {
        ...baseResult,
        accessKeyId: PERMANENT_ACCESS_KEY_ID,
      },
      {
        ...baseResult,
        accessKeySecret: PERMANENT_ACCESS_KEY_SECRET,
      },
      {
        ...baseResult,
        accessKeyId: 'temp-without-sts-prefix',
      },
      {
        ...baseResult,
        securityToken: '',
      },
      {
        ...baseResult,
        accessKeySecret: '',
      },
      {
        ...baseResult,
        expiration: 'not-a-date',
      },
      {
        ...baseResult,
        expiration: undefined,
      },
      null,
      'not-an-object',
    ];

    for (const invalidResult of invalidResults) {
      const stsClient: StsClient = {
        assumeRole: () => Promise.resolve(invalidResult as StsAssumeRoleResult),
      };
      const { logger, entries } = createCaptureLogger();
      const { service } = createService({ stsClient, logger });
      const error = await service
        .createUploadCredentials({ sessionId: SESSION_ID, objectKey: OBJECT_KEY })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_STS_FAILED });
      expect((error as AppException).getStatus()).toBe(502);
      expectNoSensitiveMarkers(error);
      expect(JSON.stringify(error)).not.toContain('temp-without-sts-prefix');
      expectNoSensitiveMarkers(entries);
      expect(JSON.stringify(entries)).not.toContain('temp-without-sts-prefix');
    }
  });

  it('通过 SettingsModule 签发凭证时不写数据库、不记录凭证（临时凭证仅存在于返回值）', async () => {
    const config = createConfig();
    const stsClient = createStsFake();
    const { logger, entries } = createCaptureLogger();
    const systemSetting = {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    };
    const prisma = { systemSetting } as unknown as PrismaService;
    const moduleRef = await Test.createTestingModule({
      imports: [
        createGlobalMockModule(
          [{ provide: AppConfigService, useValue: config }],
          [AppConfigService],
        ),
        createGlobalMockModule(
          [
            { provide: PinoLogger, useValue: logger },
            { provide: PrismaService, useValue: prisma },
          ],
          [PinoLogger, PrismaService],
        ),
        SettingsModule,
      ],
    })
      .overrideProvider(STS_CLIENT)
      .useValue(stsClient)
      .compile();

    try {
      const service = moduleRef.get(OssStsCredentialsService);
      expect(service).toBeInstanceOf(OssStsCredentialsService);
      const input: OssUploadCredentialsInput = {
        sessionId: SESSION_ID,
        objectKey: OBJECT_KEY,
      };
      const result = await service.createUploadCredentials(input);
      expect(result).toEqual({
        accessKeyId: TEMP_ACCESS_KEY_ID,
        accessKeySecret: TEMP_ACCESS_KEY_SECRET,
        securityToken: TEMP_SECURITY_TOKEN,
        expiration: new Date(FIXED_NOW.getTime() + 1800_000).toISOString(),
      });
      expect(stsClient.calls).toHaveLength(1);

      // 服务无数据库依赖：签发过程不产生任何读写
      expect(systemSetting.findUnique).not.toHaveBeenCalled();
      expect(systemSetting.upsert).not.toHaveBeenCalled();
      expect(systemSetting.update).not.toHaveBeenCalled();
      expect(systemSetting.create).not.toHaveBeenCalled();
      expect(entries.length).toBeGreaterThan(0);
      expectNoSensitiveMarkers(entries);
    } finally {
      await moduleRef.close();
    }
  });

  it('Session Policy 为合法 JSON 且长度满足 STS 限制，Action 集合不包含其他写操作', () => {
    const policy = buildOssUploadSessionPolicy(BUCKET, OBJECT_KEY);
    expect(Buffer.byteLength(policy, 'utf8')).toBeLessThanOrEqual(2048);
    expect(() => {
      JSON.parse(policy);
    }).not.toThrow();
    const parsed = parsePolicy(policy);
    expect(parsed.Statement?.[0]?.Action).toEqual(['oss:PutObject']);
    expect(parsed.Statement?.[0]?.Effect).toBe('Allow');
    expect(parsed.Statement?.[0]?.Resource).toHaveLength(1);
    expect(policy).not.toContain('"Action":["*"]');
    expect(policy).not.toContain('acs:oss:*:*:*');
    expect(policy).not.toContain(`${BUCKET}/*`);
  });
});
