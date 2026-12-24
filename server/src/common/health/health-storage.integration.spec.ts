import http from 'node:http';
import https from 'node:https';
import { inspect } from 'node:util';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configureApplication } from '../../app.setup';
import { AppConfigService } from '../../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../../config/env.validation';
import { OSS_REQUIRED_VARIABLES } from '../../config/oss-config';
import { PrismaService } from '../../prisma/prisma.service';
import { STORAGE_MODE_SETTING_KEY } from '../../settings/system-settings.service';
import { OSS_CLIENT } from '../../storage/oss/oss-client.types';
import { STS_CLIENT } from '../../storage/oss/sts-client.types';
import { StorageService } from '../../storage/storage.types';
import { resetTestDatabase } from '../../test-utils/database';
import { OssFakeClient } from '../../test-utils/oss-fake.client';
import { StsFakeClient } from '../../test-utils/sts-fake.client';
import { StartupCheckService } from '../startup/startup-check.service';
import { HealthService } from './health.service';

const BUCKET = 'arkiv-health-integration-bucket';
const ACCESS_KEY_ID = 'LTAI5tHealthIntegrationKeyIdMarker';
const ACCESS_KEY_SECRET = 'health-integration-secret-marker-never-leak';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.healthIntegrationTempKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'health-integration-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'health-integration-temp-security-token-marker';

const VALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

const INVALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'Health Integration Region',
  OSS_BUCKET: 'Health_Integration_Bad_Bucket',
  OSS_ENDPOINT: 'not-a-url?token=health-invalid-endpoint-marker',
  OSS_INTERNAL_ENDPOINT: 'health-invalid-internal-endpoint-marker',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: 'health invalid key id marker',
  OSS_ACCESS_KEY_SECRET: 'health invalid secret marker',
  OSS_ROLE_ARN: 'not-an-arn',
  OSS_UPLOAD_PREFIX: '../health-secret-prefix/',
  OSS_STS_DURATION_SECONDS: '60',
  OSS_SIGNED_URL_TTL_SECONDS: '999999',
};

const SENSITIVE_MARKERS = [
  ACCESS_KEY_ID,
  ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_ID,
  TEMP_ACCESS_KEY_SECRET,
  TEMP_SECURITY_TOKEN,
  'Signature=',
  'OSSAccessKeyId',
  'security-token',
  'SecurityToken',
];

const INVALID_CONFIG_MARKERS = [
  'Health Integration Region',
  'Health_Integration_Bad_Bucket',
  'not-a-url',
  'health-invalid-endpoint-marker',
  'health-invalid-internal-endpoint-marker',
  'http://oss.iwujiang.cc',
  'health invalid key id marker',
  'health invalid secret marker',
  'not-an-arn',
  'health-secret-prefix',
];

function createAppConfig(
  overrides: Record<string, string | undefined> = {},
  options: { withOss?: boolean } = {},
): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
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
  // 与生产 AppConfigModule 一致：仅使用校验后的配置，避免回退读取 process.env 中的原始值
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

async function createApp(options: {
  ossFake: OssFakeClient;
  stsFake: StsFakeClient;
  appConfig: AppConfigService;
}): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OSS_CLIENT)
    .useValue(options.ossFake)
    .overrideProvider(STS_CLIENT)
    .useValue(options.stsFake)
    .overrideProvider(AppConfigService)
    .useValue(options.appConfig)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return app;
}

async function setStoredMode(prisma: PrismaService, mode: 'LOCAL' | 'OSS'): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key: STORAGE_MODE_SETTING_KEY },
    create: { key: STORAGE_MODE_SETTING_KEY, value: mode },
    update: { value: mode },
  });
}

interface LogSpies {
  trace: jest.SpyInstance;
  debug: jest.SpyInstance;
  info: jest.SpyInstance;
  warn: jest.SpyInstance;
  error: jest.SpyInstance;
  fatal: jest.SpyInstance;
}

function allLogsText(spies: LogSpies): string {
  return inspect(
    [
      spies.trace.mock.calls,
      spies.debug.mock.calls,
      spies.info.mock.calls,
      spies.warn.mock.calls,
      spies.error.mock.calls,
      spies.fatal.mock.calls,
    ],
    { depth: 12, maxArrayLength: 2000, breakLength: Infinity },
  );
}

function assertNoSensitiveLeak(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of SENSITIVE_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

describe('启动自检与健康检查的存储状态（集成）', () => {
  let localApp: NestExpressApplication;
  let ossReadyApp: NestExpressApplication;
  let ossMissingApp: NestExpressApplication;
  let ossInvalidApp: NestExpressApplication;
  let prisma: PrismaService;
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let logs: LogSpies;

  beforeAll(async () => {
    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });

    localApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({}, { withOss: false }),
    });
    prisma = localApp.get(PrismaService);

    ossReadyApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig(VALID_OSS_ENV),
    });
    ossMissingApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({}, { withOss: false }),
    });
    ossInvalidApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig(INVALID_OSS_ENV),
    });
  });

  afterAll(async () => {
    await resetTestDatabase(prisma);
    await ossInvalidApp?.close();
    await ossMissingApp?.close();
    await ossReadyApp?.close();
    await localApp?.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    ossFake.reset();
    stsFake.reset();
    logs = {
      trace: jest.spyOn(PinoLogger.prototype, 'trace').mockImplementation(() => undefined),
      debug: jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined),
      info: jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined),
      warn: jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined),
      error: jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined),
      fatal: jest.spyOn(PinoLogger.prototype, 'fatal').mockImplementation(() => undefined),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('LOCAL 且无 OSS 配置：启动成功，健康检查 200 且 storage.mode=LOCAL、ready=true', async () => {
    await expect(localApp.get(StartupCheckService).assertReady()).resolves.toBeUndefined();

    expect(logs.error).not.toHaveBeenCalled();
    expect(logs.info).toHaveBeenCalledWith(
      expect.objectContaining({
        storageMode: 'LOCAL',
        outcome: 'oss_config_not_ready_in_local_mode',
      }),
      expect.stringContaining('仅提示，不影响启动'),
    );

    const res = await request(localApp.getHttpServer()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'LOCAL', ready: true },
    });
    expect(Object.keys(res.body as object).sort()).toEqual(
      ['checks', 'status', 'storage', 'timestamp'].sort(),
    );
    expect(Object.keys((res.body as { storage: object }).storage).sort()).toEqual([
      'mode',
      'ready',
    ]);
    expect(new Date((res.body as { timestamp: string }).timestamp).toISOString()).toBe(
      (res.body as { timestamp: string }).timestamp,
    );
    expect(JSON.stringify(res.body)).not.toContain('mysql://');
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('OSS 且配置完整：启动成功，健康检查 200 且 storage.mode=OSS、ready=true，不泄露配置', async () => {
    await setStoredMode(prisma, 'OSS');

    await expect(ossReadyApp.get(StartupCheckService).assertReady()).resolves.toBeUndefined();

    expect(logs.error).not.toHaveBeenCalled();
    expect(logs.info).toHaveBeenCalledWith(
      expect.objectContaining({ storageMode: 'OSS', outcome: 'storage_config_ready' }),
      expect.any(String),
    );

    const res = await request(ossReadyApp.getHttpServer()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'OSS', ready: true },
    });
    expect((res.body as { storage: object }).storage).toEqual({ mode: 'OSS', ready: true });
    const serialized = JSON.stringify(res.body);
    assertNoSensitiveLeak(serialized);
    expect(serialized).not.toContain(BUCKET);
    expect(serialized).not.toContain(ROLE_ARN);
    expect(serialized).not.toContain('oss.iwujiang.cc');
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('OSS 且缺配置：应用仍启动成功并输出脱敏 error 日志，健康检查 503 且 storage.mode=OSS、ready=false', async () => {
    await setStoredMode(prisma, 'OSS');

    await expect(ossMissingApp.get(StartupCheckService).assertReady()).resolves.toBeUndefined();

    expect(logs.error).toHaveBeenCalledTimes(1);
    const [fields, message] = logs.error.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toMatchObject({
      storageMode: 'OSS',
      outcome: 'oss_config_not_ready',
      missingVariables: [...OSS_REQUIRED_VARIABLES],
      issues: [],
    });
    expect(message).toContain('当前存储模式为 OSS');
    expect(message).toContain('应用将继续启动');
    for (const variable of OSS_REQUIRED_VARIABLES) {
      expect(message).toContain(variable);
    }
    expect(allLogsText(logs)).not.toContain('mysql://');
    assertNoSensitiveLeak(allLogsText(logs));

    const res = await request(ossMissingApp.getHttpServer()).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      status: 'error',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'OSS', ready: false },
    });
    expect((res.body as { storage: object }).storage).toEqual({ mode: 'OSS', ready: false });
    expect(JSON.stringify(res.body)).not.toContain('missingVariables');
    expect(JSON.stringify(res.body)).not.toContain('OSS_');
    assertNoSensitiveLeak(res.body);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    // 切回 LOCAL 后健康检查恢复 200，证明应用启动后仍可由管理员切回本地
    await setStoredMode(prisma, 'LOCAL');
    const recovered = await request(ossMissingApp.getHttpServer()).get('/api/health');
    expect(recovered.status).toBe(200);
    expect(recovered.body).toMatchObject({
      status: 'ok',
      storage: { mode: 'LOCAL', ready: true },
    });
  });

  it('OSS 且配置非法：启动日志只列变量名/规则，健康检查 503 且响应非敏感', async () => {
    await setStoredMode(prisma, 'OSS');

    await expect(ossInvalidApp.get(StartupCheckService).assertReady()).resolves.toBeUndefined();

    expect(logs.error).toHaveBeenCalledTimes(1);
    const [fields, message] = logs.error.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toMatchObject({
      storageMode: 'OSS',
      outcome: 'oss_config_not_ready',
    });
    const logged = allLogsText(logs);
    expect(logged).toContain('OSS_ACCESS_KEY_ID');
    expect(logged).toContain('不能包含空白或控制字符');
    expect(logged).toContain('OSS_CUSTOM_DOMAIN');
    expect(logged).toContain('必须是合法的 HTTPS 地址且不带结尾 /');
    expect(message).toContain('非法项');
    for (const marker of INVALID_CONFIG_MARKERS) {
      expect(logged).not.toContain(marker);
    }
    assertNoSensitiveLeak(logged);

    const res = await request(ossInvalidApp.getHttpServer()).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'error',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'OSS', ready: false },
    });
    expect((res.body as { storage: object }).storage).toEqual({ mode: 'OSS', ready: false });
    const serialized = JSON.stringify(res.body);
    assertNoSensitiveLeak(serialized);
    for (const marker of INVALID_CONFIG_MARKERS) {
      expect(serialized).not.toContain(marker);
    }
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('健康检查期间不触发任何 OSS/STS 客户端或底层 HTTP 网络调用', async () => {
    await setStoredMode(prisma, 'OSS');
    const healthService = ossReadyApp.get(HealthService);

    const httpSpy = jest.spyOn(http, 'request');
    const httpsSpy = jest.spyOn(https, 'request');
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    try {
      const result = await healthService.check();
      expect(result.ok).toBe(true);
      expect(result.body.storage).toEqual({ mode: 'OSS', ready: true });
      expect(httpSpy).not.toHaveBeenCalled();
      expect(httpsSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(ossFake.calls).toHaveLength(0);
      expect(stsFake.calls).toHaveLength(0);
    } finally {
      httpSpy.mockRestore();
      httpsSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it('DB 与本地数据目录异常时健康检查保持 503 与既有检查结构', async () => {
    await setStoredMode(prisma, 'OSS');
    const healthService = localApp.get(HealthService);

    const querySpy = jest
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValue(new Error('mysql://root:secret@localhost/arkiv'));
    try {
      const result = await healthService.check();
      expect(result.ok).toBe(false);
      expect(result.body).toMatchObject({
        status: 'error',
        checks: { database: 'error', storage: 'ok' },
        storage: { mode: 'OSS', ready: false },
      });
      expect(JSON.stringify(result.body)).not.toContain('secret');
    } finally {
      querySpy.mockRestore();
    }

    const storage = localApp.get(StorageService);
    const writableSpy = jest
      .spyOn(storage, 'checkWritable')
      .mockRejectedValue(new Error('EACCES: /secret/data'));
    try {
      const result = await healthService.check();
      expect(result.ok).toBe(false);
      expect(result.body).toMatchObject({
        status: 'error',
        checks: { database: 'ok', storage: 'error' },
      });
      expect(JSON.stringify(result.body)).not.toContain('secret');
    } finally {
      writableSpy.mockRestore();
    }
  });
});
