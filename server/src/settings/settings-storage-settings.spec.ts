import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { OSS_REQUIRED_VARIABLES } from '../config/oss-config';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { OssConfigStatusService } from './oss-config-status.service';
import {
  STORAGE_CONNECTION_TEST_KEY_SEGMENT,
  STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS,
} from './storage-connection-test.service';
import {
  STORAGE_MODE_SETTING_KEY,
  SystemSettingsService,
  type StorageMode,
} from './system-settings.service';

const BUCKET = 'arkiv-test-bucket';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tSettingsSwitchPermanentAccessKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'settings-switch-permanent-secret-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.settingsSwitchTempAccessKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'settings-switch-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'settings-switch-temp-security-token-marker';
const SIGNED_URL_SECRET = 'settings-switch-signed-url-secret-marker';
const SEED_OSS_UPLOAD_ID = 'seed-oss-upload-id';
const SEED_OSS_OBJECT_KEY = 'dev/files/seed/session/object.pdf';

const TEST_OSS_ENV: Record<string, string> = {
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

const INVALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'OSS CN Shenzhen',
  OSS_BUCKET: 'Arkiv_Files',
  OSS_ENDPOINT: 'not-a-url?token=invalid-endpoint-marker',
  OSS_INTERNAL_ENDPOINT: 'invalid-internal-endpoint-marker',
  OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc',
  OSS_ROLE_ARN: 'not-an-arn',
  OSS_UPLOAD_PREFIX: '../secret-prefix/',
  OSS_STS_DURATION_SECONDS: '60',
  OSS_SIGNED_URL_TTL_SECONDS: '999999',
};

const SENSITIVE_MARKERS = [
  PERMANENT_ACCESS_KEY_ID,
  PERMANENT_ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_ID,
  TEMP_ACCESS_KEY_SECRET,
  TEMP_SECURITY_TOKEN,
  SIGNED_URL_SECRET,
  'Signature=',
  'OSSAccessKeyId',
  'security-token',
  'SecurityToken',
];

const INVALID_CONFIG_MARKERS = [
  'not-a-url',
  'invalid-endpoint-marker',
  'invalid-internal-endpoint-marker',
  'OSS CN Shenzhen',
  'Arkiv_Files',
  'http://oss.iwujiang.cc',
  'not-an-arn',
  'secret-prefix',
];

const EXPECTED_SNAPSHOT = {
  region: 'oss-cn-shenzhen',
  bucket: BUCKET,
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
  useInternalEndpoint: false,
  internalEndpointConfigured: true,
  customDomain: 'https://oss.iwujiang.cc',
  cdnDomain: null,
  signedUrlDomain: 'https://oss.iwujiang.cc',
  uploadPrefix: 'dev/',
  accessKeyConfigured: true,
  roleArn: ROLE_ARN,
  roleArnConfigured: true,
};

const EXPECTED_MISSING_SNAPSHOT = {
  region: null,
  bucket: null,
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: null,
  useInternalEndpoint: false,
  internalEndpointConfigured: false,
  customDomain: null,
  cdnDomain: null,
  signedUrlDomain: null,
  uploadPrefix: 'dev/',
  accessKeyConfigured: false,
  roleArn: null,
  roleArnConfigured: false,
};

const EXPECTED_INVALID_SNAPSHOT = {
  region: null,
  bucket: null,
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: null,
  useInternalEndpoint: false,
  internalEndpointConfigured: false,
  customDomain: null,
  cdnDomain: null,
  signedUrlDomain: null,
  uploadPrefix: 'dev/',
  accessKeyConfigured: true,
  roleArn: null,
  roleArnConfigured: false,
};

const FIXED_INITIAL_UPDATED_AT = new Date('2026-01-02T03:04:05.678Z');

/** 覆盖任意响应/日志对象，断言不含永久密钥、临时凭证或签名信息。 */
function assertNoSensitiveLeak(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of SENSITIVE_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

function assertNoInvalidConfigValues(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of INVALID_CONFIG_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

function createAppConfig(
  overrides: Record<string, string | undefined> = {},
  options: { withOss?: boolean } = {},
): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...(options.withOss === false ? {} : TEST_OSS_ENV),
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
  appConfig?: AppConfigService;
}): Promise<NestExpressApplication> {
  const { AppModule } = await import('../app.module');
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OSS_CLIENT)
    .useValue(options.ossFake)
    .overrideProvider(STS_CLIENT)
    .useValue(options.stsFake);
  if (options.appConfig) {
    builder = builder.overrideProvider(AppConfigService).useValue(options.appConfig);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return app;
}

interface StorageSettingsBody {
  mode: StorageMode;
  ready: boolean;
  oss: {
    complete: boolean;
    valid: boolean;
    missingVariables: string[];
    issues: Array<{ variable: string; rule: string }>;
    snapshot: Record<string, unknown>;
  };
  updatedBy: { id: string; username: string; displayName: string | null } | null;
  updatedAt: string | null;
}

interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: unknown;
}

interface SeedBusinessRowsResult {
  localFileId: bigint;
  ossFileId: bigint;
  localSessionId: string;
  ossSessionId: string;
}

async function seedBusinessRows(
  prisma: PrismaService,
  uploaderId: bigint,
  uploaderUsername: string,
): Promise<SeedBusinessRowsResult> {
  const baseFile = {
    extension: 'pdf',
    category: 'PDF' as const,
    mimeType: 'application/pdf',
    size: 128n,
    uploaderId,
    uploaderUsername,
  };
  const localFile = await prisma.file.create({
    data: {
      ...baseFile,
      originalName: 'existing-local.pdf',
      storageType: 'LOCAL',
      storageKey: 'files/existing-local-key',
      fingerprint: 'd'.repeat(64),
      fileHash: 'e'.repeat(64),
    },
  });
  const ossFile = await prisma.file.create({
    data: {
      ...baseFile,
      originalName: 'existing-oss.pdf',
      storageType: 'OSS',
      storageKey: SEED_OSS_OBJECT_KEY,
      fingerprint: 'a'.repeat(64),
      fileHash: 'b'.repeat(64),
    },
  });

  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const baseSession = {
    userId: uploaderId,
    totalSize: 128n,
    chunkSize: 5 * 1024 * 1024,
    totalChunks: 1,
    fileHash: 'c'.repeat(64),
    expiresAt,
  };
  const localSession = await prisma.uploadSession.create({
    data: {
      ...baseSession,
      id: randomUUID(),
      fingerprint: '1'.repeat(64),
      originalName: 'local-session.pdf',
      storageType: 'LOCAL',
    },
  });
  const ossSession = await prisma.uploadSession.create({
    data: {
      ...baseSession,
      id: randomUUID(),
      fingerprint: '2'.repeat(64),
      originalName: 'oss-session.pdf',
      storageType: 'OSS',
      ossUploadId: SEED_OSS_UPLOAD_ID,
      ossObjectKey: SEED_OSS_OBJECT_KEY,
      ossBucket: BUCKET,
      fileCrc64: '123456789',
    },
  });
  await prisma.uploadChunk.create({
    data: {
      sessionId: localSession.id,
      chunkIndex: 0,
      chunkSize: 128,
      checksum: '3'.repeat(32),
      storageKey: 'chunks/seed-local/0',
    },
  });
  await prisma.uploadChunk.create({
    data: {
      sessionId: ossSession.id,
      chunkIndex: 0,
      chunkSize: 128,
      checksum: '4'.repeat(32),
      etag: 'seed-etag',
      storageKey: 'chunks/seed-oss/0',
    },
  });

  return {
    localFileId: localFile.id,
    ossFileId: ossFile.id,
    localSessionId: localSession.id,
    ossSessionId: ossSession.id,
  };
}

async function snapshotBusinessTables(prisma: PrismaService): Promise<{
  files: unknown[];
  uploadSessions: unknown[];
  uploadChunks: unknown[];
}> {
  return {
    files: await prisma.file.findMany({ orderBy: { id: 'asc' } }),
    uploadSessions: await prisma.uploadSession.findMany({ orderBy: { id: 'asc' } }),
    uploadChunks: await prisma.uploadChunk.findMany({ orderBy: { id: 'asc' } }),
  };
}

async function getSettingRow(prisma: PrismaService): Promise<{
  key: string;
  value: string;
  updatedBy: bigint | null;
  updatedAt: Date;
} | null> {
  return prisma.systemSetting.findUnique({ where: { key: STORAGE_MODE_SETTING_KEY } });
}

async function seedModeSetting(
  prisma: PrismaService,
  mode: StorageMode,
  updatedBy: bigint | null,
  updatedAt: Date,
): Promise<void> {
  await prisma.systemSetting.create({
    data: {
      key: STORAGE_MODE_SETTING_KEY,
      value: mode,
      updatedBy,
      updatedAt,
    },
  });
}

describe('GET/PUT /api/settings/storage（存储设置查询与切换接口）', () => {
  let validApp: NestExpressApplication;
  let missingConfigApp: NestExpressApplication;
  let invalidConfigApp: NestExpressApplication;
  let prisma: PrismaService;
  let validServer: ReturnType<NestExpressApplication['getHttpServer']>;
  let missingConfigServer: ReturnType<NestExpressApplication['getHttpServer']>;
  let invalidConfigServer: ReturnType<NestExpressApplication['getHttpServer']>;
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let superId: bigint;
  let superCookie: string;
  let subCookie: string;
  let logSpies: jest.SpyInstance[];
  const savedEnv = new Map<string, string | undefined>();

  function capturedLogsText(): string {
    const calls: unknown[] = logSpies.flatMap((spy) => spy.mock.calls as unknown[]);
    return inspect(calls, { depth: 12, maxArrayLength: 2000, breakLength: Infinity });
  }

  beforeAll(async () => {
    // 必须在动态导入 AppModule 之前写入测试用 OSS 环境变量，确保配置校验与客户端均使用测试标记值
    for (const [key, value] of Object.entries(TEST_OSS_ENV)) {
      savedEnv.set(key, process.env[key]);
      process.env[key] = value;
    }

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });

    validApp = await createApp({ ossFake, stsFake });
    prisma = validApp.get(PrismaService);
    validServer = validApp.getHttpServer();

    // 配置缺失与格式非法场景通过覆盖 AppConfigService 构造真实配置实例，避免修改全局环境变量
    missingConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({}, { withOss: false }),
    });
    missingConfigServer = missingConfigApp.getHttpServer();

    invalidConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig(INVALID_OSS_ENV),
    });
    invalidConfigServer = invalidConfigApp.getHttpServer();
  });

  afterAll(async () => {
    await missingConfigApp?.close();
    await invalidConfigApp?.close();
    await validApp?.close();
    for (const [key, value] of savedEnv) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    ossFake.reset();
    stsFake.reset();

    logSpies = [
      jest.spyOn(PinoLogger.prototype, 'trace').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'fatal').mockImplementation(() => undefined),
    ];

    const superAdmin = await createTestUser(prisma, {
      username: 'super_admin',
      password: 'SuperPass1',
      role: UserRole.SUPER_ADMIN,
      displayName: '超级管理员',
    });
    superId = superAdmin.id;
    await createTestUser(prisma, {
      username: 'sub_admin',
      password: 'SubPass1',
      role: UserRole.SUB_ADMIN,
      displayName: '子管理员',
    });
    superCookie = await loginTestUser(validApp, 'super_admin', 'SuperPass1');
    subCookie = await loginTestUser(validApp, 'sub_admin', 'SubPass1');
  });

  afterEach(() => {
    try {
      assertNoSensitiveLeak(capturedLogsText());
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('未登录 GET/PUT 返回 401，子管理员 GET/PUT 返回 403，且不触发 STS/OSS 或写库', async () => {
    const anonGet = await request(validServer).get('/api/settings/storage');
    expect(anonGet.status).toBe(401);
    expect(anonGet.headers['cache-control']).toBe('no-store');
    expect(anonGet.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });
    assertNoSensitiveLeak(anonGet.body);

    const anonPut = await request(validServer).put('/api/settings/storage').send({ mode: 'OSS' });
    expect(anonPut.status).toBe(401);
    expect(anonPut.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });

    const subGet = await request(validServer).get('/api/settings/storage').set('Cookie', subCookie);
    expect(subGet.status).toBe(403);
    expect(subGet.headers['cache-control']).toBe('no-store');
    expect(subGet.body).toEqual({ code: 'FORBIDDEN', message: '没有权限执行此操作' });

    const subPut = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', subCookie)
      .send({ mode: 'OSS' });
    expect(subPut.status).toBe(403);
    expect(subPut.body).toEqual({ code: 'FORBIDDEN', message: '没有权限执行此操作' });
    assertNoSensitiveLeak(subPut.body);

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.systemSetting.count()).toBe(0);
  });

  it('GET 默认返回 LOCAL、完整非敏感 OSS 快照，未配置时更新信息为空且不返回密钥', async () => {
    const res = await request(validServer).get('/api/settings/storage').set('Cookie', superCookie);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      mode: 'LOCAL',
      ready: true,
      oss: {
        complete: true,
        valid: true,
        missingVariables: [],
        issues: [],
        snapshot: EXPECTED_SNAPSHOT,
      },
      updatedBy: null,
      updatedAt: null,
    });
    assertNoSensitiveLeak(res.body);
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.systemSetting.count()).toBe(0);
  });

  it('PUT 切 OSS 成功：执行探针校验与清理、持久化并立即生效，GET 返回最新设置', async () => {
    const before = Date.now();
    const res = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      mode: 'OSS',
      ready: true,
      oss: {
        complete: true,
        valid: true,
        missingVariables: [],
        issues: [],
        snapshot: EXPECTED_SNAPSHOT,
      },
      updatedBy: {
        id: superId.toString(),
        username: 'super_admin',
        displayName: '超级管理员',
      },
    });
    const body = res.body as StorageSettingsBody;
    expect(typeof body.updatedAt).toBe('string');
    const updatedAtMs = Date.parse(body.updatedAt as string);
    expect(new Date(updatedAtMs).toISOString()).toBe(body.updatedAt);
    expect(updatedAtMs).toBeGreaterThanOrEqual(before);
    expect(updatedAtMs).toBeLessThanOrEqual(after + 1);
    assertNoSensitiveLeak(res.body);

    // 复用 1.4 连接探针：STS 短有效期、探针对象写入/读取/删除且无残留
    expect(stsFake.calls).toHaveLength(1);
    const stsCall = stsFake.calls[0];
    if (!stsCall) throw new Error('缺少 STS 调用记录');
    expect(stsCall.roleArn).toBe(ROLE_ARN);
    expect(stsCall.durationSeconds).toBe(STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS);
    expect(stsCall.input.durationSeconds).toBe(900);
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const [putCall, getCall, deleteCall] = ossFake.calls;
    if (!putCall || !getCall || !deleteCall) throw new Error('缺少 OSS 探针调用记录');
    const probeKey = putCall.objectKey ?? '';
    expect(probeKey.startsWith(`dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/`)).toBe(true);
    expect(getCall.objectKey).toBe(probeKey);
    expect(deleteCall.objectKey).toBe(probeKey);
    expect(ossFake.hasObject(probeKey)).toBe(false);
    expect(ossFake.getMultipartUploads()).toEqual([]);
    const policy = JSON.parse(stsCall.policy) as {
      Statement?: Array<{ Effect?: string; Action?: string[]; Resource?: string[] }>;
    };
    expect(policy.Statement).toEqual([
      {
        Effect: 'Allow',
        Action: ['oss:PutObject'],
        Resource: [`acs:oss:*:*:${BUCKET}/${probeKey}`],
      },
    ]);

    // 持久化到 system_settings，记录更新人与更新时间
    const row = await getSettingRow(prisma);
    expect(row?.value).toBe('OSS');
    expect(row?.updatedBy).toBe(superId);
    expect(row?.updatedAt.toISOString()).toBe(body.updatedAt);

    // 设置切换与连接探针不向任何数据库表写入永久密钥/临时凭证/签名信息
    const dbSnapshot = JSON.stringify(
      {
        users: await prisma.user.findMany({
          select: {
            id: true,
            username: true,
            displayName: true,
            role: true,
            status: true,
          },
        }),
        authSessions: await prisma.authSession.findMany({
          select: { id: true, userId: true, tokenHash: true, expiresAt: true },
        }),
        files: await prisma.file.findMany(),
        uploadSessions: await prisma.uploadSession.findMany(),
        uploadChunks: await prisma.uploadChunk.findMany(),
        systemSettings: await prisma.systemSetting.findMany(),
        storageDeletionTasks: await prisma.storageDeletionTask.findMany(),
      },
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    assertNoSensitiveLeak(dbSnapshot);

    // 无缓存：立即对之后新建上传会话读取模式的来源（SystemSettingsService）生效
    expect(await validApp.get(SystemSettingsService).getStorageMode()).toBe('OSS');
    expect(await validApp.get(OssConfigStatusService).getStatus()).toMatchObject({
      mode: 'OSS',
      ready: true,
    });

    const getRes = await request(validServer)
      .get('/api/settings/storage')
      .set('Cookie', superCookie);
    expect(getRes.status).toBe(200);
    expect(getRes.body).toEqual(res.body);
    assertNoSensitiveLeak(getRes.body);
  });

  it('切回 LOCAL 始终允许：即使 STS 与 OSS 故障也不触发远端调用，并更新更新人/时间', async () => {
    const first = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });
    expect(first.status).toBe(200);
    const firstBody = first.body as StorageSettingsBody;
    const firstUpdatedAt = Date.parse(firstBody.updatedAt as string);

    const superB = await createTestUser(prisma, {
      username: 'super_admin_b',
      password: 'SuperPassB1',
      role: UserRole.SUPER_ADMIN,
      displayName: '备用超管',
    });
    const superBCookie = await loginTestUser(validApp, 'super_admin_b', 'SuperPassB1');

    // 注入 STS/OSS 持续故障；若切 LOCAL 误调用远端将立即失败
    stsFake.setFailure(
      Object.assign(new Error(`STS down ${PERMANENT_ACCESS_KEY_ID}`), {
        code: 'ServiceUnavailable',
        requestId: 'local-switch-sts-should-not-run',
        status: 503,
      }),
    );
    ossFake.setFailure('putObject', {
      code: 'AccessDenied',
      status: 403,
      message: `put denied ${PERMANENT_ACCESS_KEY_SECRET}`,
    });
    stsFake.resetCalls();
    ossFake.resetCalls();

    await new Promise((resolve) => setTimeout(resolve, 5));
    const localRes = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superBCookie)
      .send({ mode: 'LOCAL' });

    expect(localRes.status).toBe(200);
    expect(localRes.headers['cache-control']).toBe('no-store');
    expect(localRes.body).toMatchObject({
      mode: 'LOCAL',
      ready: true,
      oss: {
        complete: true,
        valid: true,
        missingVariables: [],
        issues: [],
        snapshot: EXPECTED_SNAPSHOT,
      },
      updatedBy: { id: superB.id.toString(), username: 'super_admin_b', displayName: '备用超管' },
    });
    const localBody = localRes.body as StorageSettingsBody;
    const localUpdatedAt = Date.parse(localBody.updatedAt as string);
    expect(localUpdatedAt).toBeGreaterThan(firstUpdatedAt);
    assertNoSensitiveLeak(localBody);

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    const row = await getSettingRow(prisma);
    expect(row?.value).toBe('LOCAL');
    expect(row?.updatedBy).toBe(superB.id);
    expect(row?.updatedAt.toISOString()).toBe(localBody.updatedAt);
    expect(await validApp.get(SystemSettingsService).getStorageMode()).toBe('LOCAL');
  });

  it('PUT 请求 DTO 严格校验：非法模式/类型/未知字段返回中文 400 且不写库、不触发探针', async () => {
    const invalidPayloads: Array<{ label: string; body: Record<string, unknown> }> = [
      { label: '缺少 mode', body: {} },
      { label: '空字符串', body: { mode: '' } },
      { label: '小写 oss', body: { mode: 'oss' } },
      { label: '末尾空白', body: { mode: 'OSS ' } },
      { label: '数字类型', body: { mode: 123 } },
      { label: 'null', body: { mode: null } },
      { label: '数组', body: { mode: ['LOCAL'] } },
      { label: '未知字段', body: { mode: 'LOCAL', extra: 'unexpected-field-value' } },
      {
        label: '额外密钥字段',
        body: { mode: 'OSS', accessKeySecret: PERMANENT_ACCESS_KEY_SECRET },
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(validServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send(payload.body);

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: '请求参数校验失败',
      });
      const details = (res.body as ApiErrorBody).details as Array<{
        field: string;
        message: string;
      }>;
      expect(Array.isArray(details)).toBe(true);
      expect(details.length).toBeGreaterThan(0);
      for (const issue of details) {
        expect(typeof issue.field).toBe('string');
        expect(/[\u4e00-\u9fff]/.test(issue.message)).toBe(true);
      }
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
      expect(serialized).not.toContain('unexpected-field-value');
      if (payload.label === '未知字段') {
        expect(details.some((issue) => issue.field === 'extra')).toBe(true);
      } else if (payload.label !== '额外密钥字段') {
        expect(details).toEqual([{ field: 'mode', message: '存储模式仅支持 LOCAL 或 OSS' }]);
      }
      assertNoSensitiveLeak(res.body);
    }

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.systemSetting.count()).toBe(0);
  });

  const probeFailureCases: Array<{
    step: 'write' | 'read' | 'delete';
    operation: 'putObject' | 'getObject' | 'deleteObject';
    requestId: string;
    expectedMessage: string;
    expectedCalls: string[];
    expectProbeResidue: boolean;
  }> = [
    {
      step: 'write',
      operation: 'putObject',
      requestId: 'settings-put-req-001',
      expectedMessage: '写入 OSS 探针对象失败',
      expectedCalls: ['putObject', 'deleteObject'],
      expectProbeResidue: false,
    },
    {
      step: 'read',
      operation: 'getObject',
      requestId: 'settings-read-req-001',
      expectedMessage: '读取 OSS 探针对象失败',
      expectedCalls: ['putObject', 'getObject', 'deleteObject'],
      expectProbeResidue: false,
    },
    {
      step: 'delete',
      operation: 'deleteObject',
      requestId: 'settings-delete-req-001',
      expectedMessage: '删除 OSS 探针对象失败',
      expectedCalls: ['putObject', 'getObject', 'deleteObject'],
      expectProbeResidue: true,
    },
  ];

  it.each(probeFailureCases)(
    'Bucket 探针 $step 步骤失败返回 502 OSS_UPLOAD_FAILED，不修改原设置且错误/日志脱敏',
    async ({ step, operation, requestId, expectedMessage, expectedCalls, expectProbeResidue }) => {
      await seedModeSetting(prisma, 'OSS', superId, FIXED_INITIAL_UPDATED_AT);
      const rowBefore = await getSettingRow(prisma);

      ossFake.failNext(operation, {
        code: 'AccessDenied',
        status: 403,
        requestId,
        message:
          `AccessDenied: AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
          `SecurityToken=${TEMP_SECURITY_TOKEN} ` +
          `url=https://oss.iwujiang.cc/dev/object?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
          `&Signature=${SIGNED_URL_SECRET}`,
      });

      const res = await request(validServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'OSS' });

      expect(res.status).toBe(502);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        code: 'OSS_UPLOAD_FAILED',
        details: { step, ossCode: 'AccessDenied', requestId },
      });
      const errorBody = res.body as ApiErrorBody;
      expect(errorBody.message).toContain(expectedMessage);
      expect(errorBody.message).toContain('AccessDenied');
      expect(errorBody.message).toContain(requestId);
      assertNoSensitiveLeak(errorBody);
      assertNoSensitiveLeak(capturedLogsText());

      expect(stsFake.calls).toHaveLength(1);
      expect(ossFake.calls.map((call) => call.operation)).toEqual(expectedCalls);
      const probeKey = ossFake.calls[0]?.objectKey ?? '';
      expect(probeKey.startsWith(`dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/`)).toBe(true);
      for (const call of ossFake.calls) {
        expect(call.objectKey).toBe(probeKey);
      }
      expect(ossFake.hasObject(probeKey)).toBe(expectProbeResidue);
      expect(ossFake.getMultipartUploads()).toEqual([]);

      // 校验失败不得改写原设置（仍为 OSS，更新人与更新时间保持不变）
      const rowAfter = await getSettingRow(prisma);
      expect(rowAfter).toEqual(rowBefore);
      expect(rowAfter?.value).toBe('OSS');
      expect(rowAfter?.updatedAt.toISOString()).toBe(FIXED_INITIAL_UPDATED_AT.toISOString());
      const getRes = await request(validServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      const getBody = getRes.body as StorageSettingsBody;
      expect(getBody.mode).toBe('OSS');
      expect(getBody.updatedBy?.id).toBe(superId.toString());
    },
  );

  it('STS AssumeRole 失败返回 502 OSS_STS_FAILED，不执行 OSS 探针且不修改原设置', async () => {
    await seedModeSetting(prisma, 'LOCAL', superId, FIXED_INITIAL_UPDATED_AT);
    const rowBefore = await getSettingRow(prisma);

    stsFake.failNext(
      Object.assign(
        new Error(
          `AccessDenied: AssumeRole denied Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:${SIGNED_URL_SECRET} ` +
            `SecurityToken=${TEMP_SECURITY_TOKEN} url=https://oss.iwujiang.cc/x?Signature=${SIGNED_URL_SECRET}`,
        ),
        { code: 'AccessDenied', requestId: 'settings-sts-req-001', status: 403 },
      ),
    );

    const res = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });

    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: { ossCode: 'AccessDenied', requestId: 'settings-sts-req-001' },
    });
    const errorBody = res.body as ApiErrorBody;
    expect(errorBody.message).toContain('获取 OSS 临时凭证失败');
    expect(errorBody.message).toContain('AccessDenied');
    expect(errorBody.message).toContain('settings-sts-req-001');
    assertNoSensitiveLeak(errorBody);
    assertNoSensitiveLeak(capturedLogsText());

    expect(stsFake.calls).toHaveLength(1);
    expect(ossFake.calls).toHaveLength(0);
    expect(await getSettingRow(prisma)).toEqual(rowBefore);
    const getRes = await request(validServer)
      .get('/api/settings/storage')
      .set('Cookie', superCookie);
    const getBody = getRes.body as StorageSettingsBody;
    expect(getBody).toMatchObject({
      mode: 'LOCAL',
      updatedBy: { id: superId.toString(), username: 'super_admin', displayName: '超级管理员' },
    });
    expect(getBody.updatedAt).toBe(FIXED_INITIAL_UPDATED_AT.toISOString());
  });

  it('切换存储模式不修改已有文件/上传会话/分片的 storage_type，也不影响进行中的 OSS 会话', async () => {
    const seeded = await seedBusinessRows(prisma, superId, 'super_admin');
    ossFake.seedMultipartUpload({
      objectKey: SEED_OSS_OBJECT_KEY,
      uploadId: SEED_OSS_UPLOAD_ID,
      contentType: 'application/pdf',
    });
    const snapshotBefore = await snapshotBusinessTables(prisma);
    const multipartBefore = ossFake.getMultipartUploads();

    const toOss = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });
    expect(toOss.status).toBe(200);
    expect((toOss.body as StorageSettingsBody).mode).toBe('OSS');
    expect(await snapshotBusinessTables(prisma)).toEqual(snapshotBefore);
    expect(ossFake.getMultipartUploads()).toEqual(multipartBefore);
    for (const call of ossFake.calls) {
      expect(call.objectKey?.startsWith(`dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/`)).toBe(true);
      expect(call.objectKey).not.toBe(SEED_OSS_OBJECT_KEY);
    }

    ossFake.resetCalls();
    const toLocal = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'LOCAL' });
    expect(toLocal.status).toBe(200);
    expect((toLocal.body as StorageSettingsBody).mode).toBe('LOCAL');
    expect(stsFake.calls).toHaveLength(1);
    expect(ossFake.calls).toHaveLength(0);
    expect(await snapshotBusinessTables(prisma)).toEqual(snapshotBefore);
    expect(ossFake.getMultipartUploads()).toEqual(multipartBefore);

    const [localFile, ossFile] = await Promise.all([
      prisma.file.findUniqueOrThrow({ where: { id: seeded.localFileId } }),
      prisma.file.findUniqueOrThrow({ where: { id: seeded.ossFileId } }),
    ]);
    expect(localFile.storageType).toBe('LOCAL');
    expect(ossFile.storageType).toBe('OSS');
    const [localSession, ossSession] = await Promise.all([
      prisma.uploadSession.findUniqueOrThrow({ where: { id: seeded.localSessionId } }),
      prisma.uploadSession.findUniqueOrThrow({ where: { id: seeded.ossSessionId } }),
    ]);
    expect(localSession.storageType).toBe('LOCAL');
    expect(ossSession).toMatchObject({
      storageType: 'OSS',
      status: 'ACTIVE',
      ossUploadId: SEED_OSS_UPLOAD_ID,
      ossObjectKey: SEED_OSS_OBJECT_KEY,
      ossBucket: BUCKET,
    });
  });

  it('重启新应用实例后模式保持，且实例间立即读取最新模式', async () => {
    const putRes = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });
    expect(putRes.status).toBe(200);

    const restarted = await createApp({ ossFake, stsFake });
    try {
      const restartedServer = restarted.getHttpServer();
      const getRes = await request(restartedServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      expect(getRes.status).toBe(200);
      expect(getRes.body).toEqual(putRes.body);
      expect(await restarted.get(SystemSettingsService).getStorageMode()).toBe('OSS');

      // 在重启后的实例切回 LOCAL，原实例立即可见
      const localRes = await request(restartedServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'LOCAL' });
      expect(localRes.status).toBe(200);
      expect((localRes.body as StorageSettingsBody).mode).toBe('LOCAL');
      expect(await validApp.get(SystemSettingsService).getStorageMode()).toBe('LOCAL');
      const mainGet = await request(validServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      expect((mainGet.body as StorageSettingsBody).mode).toBe('LOCAL');
    } finally {
      await restarted.close();
    }
  });

  it('最后更新人被删除后 GET 仍返回模式与更新时间，updatedBy 为 null', async () => {
    const putRes = await request(validServer)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'OSS' });
    expect(putRes.status).toBe(200);
    const putBody = putRes.body as StorageSettingsBody;

    await createTestUser(prisma, {
      username: 'super_admin_c',
      password: 'SuperPassC1',
      role: UserRole.SUPER_ADMIN,
      displayName: '第三位超管',
    });
    const superCCookie = await loginTestUser(validApp, 'super_admin_c', 'SuperPassC1');
    await prisma.user.delete({ where: { id: superId } });

    const getRes = await request(validServer)
      .get('/api/settings/storage')
      .set('Cookie', superCCookie);
    expect(getRes.status).toBe(200);
    const getBody = getRes.body as StorageSettingsBody;
    expect(getBody).toMatchObject({ mode: 'OSS', ready: true, updatedBy: null });
    expect(getBody.updatedAt).toBe(putBody.updatedAt);
  });

  describe('OSS 配置缺失或格式非法', () => {
    it('配置缺失时 GET 仍返回 LOCAL 就绪与缺失变量名；PUT OSS 失败 503 且不创建设置记录', async () => {
      const getRes = await request(missingConfigServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      expect(getRes.status).toBe(200);
      expect(getRes.headers['cache-control']).toBe('no-store');
      expect(getRes.body).toEqual({
        mode: 'LOCAL',
        ready: true,
        oss: {
          complete: false,
          valid: true,
          missingVariables: [...OSS_REQUIRED_VARIABLES],
          issues: [],
          snapshot: EXPECTED_MISSING_SNAPSHOT,
        },
        updatedBy: null,
        updatedAt: null,
      });

      const putRes = await request(missingConfigServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'OSS' });
      expect(putRes.status).toBe(503);
      expect(putRes.headers['cache-control']).toBe('no-store');
      expect(putRes.body).toMatchObject({
        code: 'STORAGE_NOT_CONFIGURED',
        details: { missingVariables: [...OSS_REQUIRED_VARIABLES], issues: [] },
      });
      expect((putRes.body as ApiErrorBody).message).toContain('OSS 存储配置不完整或无效');
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls).toHaveLength(0);
      expect(await getSettingRow(prisma)).toBeNull();

      // 配置缺失时 LOCAL 仍可保存（管理员始终可回退）
      const localRes = await request(missingConfigServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'LOCAL' });
      expect(localRes.status).toBe(200);
      expect(localRes.body).toMatchObject({
        mode: 'LOCAL',
        ready: true,
        oss: {
          complete: false,
          valid: true,
          missingVariables: [...OSS_REQUIRED_VARIABLES],
          issues: [],
          snapshot: EXPECTED_MISSING_SNAPSHOT,
        },
        updatedBy: { id: superId.toString(), username: 'super_admin', displayName: '超级管理员' },
      });
      expect(await getSettingRow(prisma)).toMatchObject({
        value: 'LOCAL',
        updatedBy: superId,
      });
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls).toHaveLength(0);
    });

    it('配置缺失且原设置为 LOCAL 时 PUT OSS 失败不改写原设置', async () => {
      await seedModeSetting(prisma, 'LOCAL', superId, FIXED_INITIAL_UPDATED_AT);
      const rowBefore = await getSettingRow(prisma);

      const putRes = await request(missingConfigServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'OSS' });
      expect(putRes.status).toBe(503);
      expect((putRes.body as ApiErrorBody).code).toBe('STORAGE_NOT_CONFIGURED');
      expect(await getSettingRow(prisma)).toEqual(rowBefore);

      const getRes = await request(missingConfigServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      const getBody = getRes.body as StorageSettingsBody;
      expect(getBody).toMatchObject({
        mode: 'LOCAL',
        ready: true,
        updatedBy: { id: superId.toString(), username: 'super_admin', displayName: '超级管理员' },
      });
      expect(getBody.updatedAt).toBe(FIXED_INITIAL_UPDATED_AT.toISOString());
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls).toHaveLength(0);
    });

    it('配置缺失但当前模式为 OSS 时 GET 显示未就绪，PUT LOCAL 始终成功并回退', async () => {
      await seedModeSetting(prisma, 'OSS', superId, FIXED_INITIAL_UPDATED_AT);

      const getRes = await request(missingConfigServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      expect(getRes.status).toBe(200);
      const getBody = getRes.body as StorageSettingsBody;
      expect(getBody).toMatchObject({
        mode: 'OSS',
        ready: false,
        oss: {
          complete: false,
          valid: true,
          missingVariables: [...OSS_REQUIRED_VARIABLES],
          issues: [],
          snapshot: EXPECTED_MISSING_SNAPSHOT,
        },
        updatedBy: { id: superId.toString(), username: 'super_admin', displayName: '超级管理员' },
      });
      expect(getBody.updatedAt).toBe(FIXED_INITIAL_UPDATED_AT.toISOString());

      const before = Date.now();
      const localRes = await request(missingConfigServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'LOCAL' });
      expect(localRes.status).toBe(200);
      expect(localRes.headers['cache-control']).toBe('no-store');
      expect(localRes.body).toMatchObject({
        mode: 'LOCAL',
        ready: true,
        oss: { complete: false, valid: true, missingVariables: [...OSS_REQUIRED_VARIABLES] },
        updatedBy: { id: superId.toString(), username: 'super_admin', displayName: '超级管理员' },
      });
      const updatedAtMs = Date.parse((localRes.body as StorageSettingsBody).updatedAt as string);
      expect(updatedAtMs).toBeGreaterThanOrEqual(before);
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls).toHaveLength(0);
      expect(await getSettingRow(prisma)).toMatchObject({
        value: 'LOCAL',
        updatedBy: superId,
      });
    });

    it('配置格式非法时仅返回变量名与规则，不泄露配置值；PUT OSS 失败 503 且不改写原设置', async () => {
      const getRes = await request(invalidConfigServer)
        .get('/api/settings/storage')
        .set('Cookie', superCookie);
      expect(getRes.status).toBe(200);
      expect(getRes.body).toMatchObject({
        mode: 'LOCAL',
        ready: true,
        oss: {
          complete: false,
          valid: false,
          missingVariables: [],
          snapshot: EXPECTED_INVALID_SNAPSHOT,
        },
        updatedBy: null,
        updatedAt: null,
      });
      const getBody = getRes.body as StorageSettingsBody;
      const issues = getBody.oss.issues;
      expect(issues.map((issue) => issue.variable)).toEqual([
        'OSS_REGION',
        'OSS_BUCKET',
        'OSS_ENDPOINT',
        'OSS_CUSTOM_DOMAIN',
        'OSS_ROLE_ARN',
        'OSS_INTERNAL_ENDPOINT',
        'OSS_UPLOAD_PREFIX',
        'OSS_STS_DURATION_SECONDS',
        'OSS_SIGNED_URL_TTL_SECONDS',
      ]);
      for (const issue of issues) {
        expect(issue.rule.length).toBeGreaterThan(0);
      }
      assertNoInvalidConfigValues(getBody);
      assertNoSensitiveLeak(getBody);

      await seedModeSetting(prisma, 'LOCAL', superId, FIXED_INITIAL_UPDATED_AT);
      const rowBefore = await getSettingRow(prisma);
      const putRes = await request(invalidConfigServer)
        .put('/api/settings/storage')
        .set('Cookie', superCookie)
        .send({ mode: 'OSS' });

      expect(putRes.status).toBe(503);
      expect(putRes.headers['cache-control']).toBe('no-store');
      expect(putRes.body).toMatchObject({
        code: 'STORAGE_NOT_CONFIGURED',
        details: { missingVariables: [] },
      });
      const putBody = putRes.body as ApiErrorBody;
      expect(putBody.message).toContain('OSS 存储配置不完整或无效');
      const putIssues = (putBody.details as { issues: Array<{ variable: string }> }).issues;
      expect(Array.isArray(putIssues)).toBe(true);
      expect(putIssues.map((issue) => issue.variable)).toEqual(
        issues.map((issue) => issue.variable),
      );
      assertNoInvalidConfigValues(putRes.body);
      assertNoSensitiveLeak(putRes.body);
      assertNoSensitiveLeak(capturedLogsText());
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls).toHaveLength(0);
      expect(await getSettingRow(prisma)).toEqual(rowBefore);
    });
  });
});
