import { inspect } from 'node:util';
import { UserRole } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import {
  STORAGE_CONNECTION_TEST_CONTENT_TYPE,
  STORAGE_CONNECTION_TEST_KEY_SEGMENT,
  STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS,
  STORAGE_CONNECTION_TEST_SUCCESS_MESSAGE,
} from './storage-connection-test.service';

const BUCKET = 'arkiv-test-bucket';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tTestPermanentAccessKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'test-permanent-access-key-secret-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.testTemporaryAccessKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'test-temporary-access-key-secret-marker';
const TEMP_SECURITY_TOKEN = 'test-temporary-security-token-marker';
const SIGNED_URL_SECRET = 'signed-url-signature-secret-marker';
const SEED_SESSION_ID = '11111111-2222-4333-8444-555555555555';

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

function assertNoSensitiveLeak(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of SENSITIVE_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

interface ErrorResponseBody {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

async function seedBusinessRows(
  prisma: PrismaService,
  uploaderId: bigint,
  uploaderUsername: string,
): Promise<void> {
  await prisma.file.create({
    data: {
      originalName: 'existing-local.pdf',
      storageType: 'LOCAL',
      storageKey: 'files/existing-local-key',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 128n,
      fingerprint: 'd'.repeat(64),
      fileHash: 'e'.repeat(64),
      uploaderId,
      uploaderUsername,
    },
  });
  await prisma.uploadSession.create({
    data: {
      id: SEED_SESSION_ID,
      userId: uploaderId,
      fingerprint: 'f'.repeat(64),
      originalName: 'existing-oss.pdf',
      totalSize: 128n,
      chunkSize: 5 * 1024 * 1024,
      totalChunks: 1,
      fileHash: 'a'.repeat(64),
      storageType: 'OSS',
      ossUploadId: 'seed-oss-upload-id',
      ossObjectKey: 'dev/files/seed/session/object.pdf',
      ossBucket: BUCKET,
      fileCrc64: '123456789',
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  await prisma.uploadChunk.create({
    data: {
      sessionId: SEED_SESSION_ID,
      chunkIndex: 0,
      chunkSize: 128,
      checksum: 'b'.repeat(32),
      etag: 'seed-etag',
      storageKey: 'chunks/seed/0',
    },
  });
}

async function snapshotBusinessTables(prisma: PrismaService): Promise<unknown> {
  return {
    files: await prisma.file.findMany({ orderBy: { id: 'asc' } }),
    uploadSessions: await prisma.uploadSession.findMany({ orderBy: { id: 'asc' } }),
    uploadChunks: await prisma.uploadChunk.findMany({ orderBy: { id: 'asc' } }),
    systemSettings: await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } }),
  };
}

describe('POST /api/settings/storage/test（测试 OSS 连接接口）', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let superCookie: string;
  let subCookie: string;
  let logSpies: jest.SpyInstance[];
  let businessSnapshot: unknown;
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

    const { AppModule } = await import('../app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OSS_CLIENT)
      .useValue(ossFake)
      .overrideProvider(STS_CLIENT)
      .useValue(stsFake)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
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

    const superAdmin = await createTestUser(prisma, {
      username: 'super_admin',
      password: 'SuperPass1',
      role: UserRole.SUPER_ADMIN,
    });
    await createTestUser(prisma, {
      username: 'sub_admin',
      password: 'SubPass1',
      role: UserRole.SUB_ADMIN,
    });
    await seedBusinessRows(prisma, superAdmin.id, superAdmin.username);
    businessSnapshot = await snapshotBusinessTables(prisma);

    superCookie = await loginTestUser(app, 'super_admin', 'SuperPass1');
    subCookie = await loginTestUser(app, 'sub_admin', 'SubPass1');

    logSpies = [
      jest.spyOn(PinoLogger.prototype, 'trace').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined),
      jest.spyOn(PinoLogger.prototype, 'fatal').mockImplementation(() => undefined),
    ];
  });

  afterEach(async () => {
    try {
      // 任何测试路径（成功/失败/越权）都不得新增或修改 files / upload_sessions / upload_chunks / system_settings
      expect(await snapshotBusinessTables(prisma)).toEqual(businessSnapshot);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('未登录返回 401、子管理员返回 403，且不触发 STS/OSS 调用', async () => {
    const anonymous = await request(server).post('/api/settings/storage/test');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });
    assertNoSensitiveLeak(anonymous.body);

    const forbidden = await request(server)
      .post('/api/settings/storage/test')
      .set('Cookie', subCookie);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({ code: 'FORBIDDEN', message: '没有权限执行此操作' });
    assertNoSensitiveLeak(forbidden.body);

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expect(ossFake.getMultipartUploads()).toEqual([]);
    assertNoSensitiveLeak(capturedLogsText());
  });

  it('成功路径：短有效期 STS + 前缀下探针写入/读取/删除，最终无残留且响应与日志脱敏', async () => {
    const res = await request(server).post('/api/settings/storage/test').set('Cookie', superCookie);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      success: true,
      message: STORAGE_CONNECTION_TEST_SUCCESS_MESSAGE,
    });
    assertNoSensitiveLeak(res.body);
    const logs = capturedLogsText();
    expect(logs).toContain('testConnection');
    assertNoSensitiveLeak(logs);

    // STS 使用短有效期并限定到探针对象、仅 PutObject
    expect(stsFake.calls).toHaveLength(1);
    const stsCall = stsFake.calls[0];
    if (!stsCall) throw new Error('缺少 STS 调用记录');
    expect(stsCall.roleArn).toBe(ROLE_ARN);
    expect(stsCall.durationSeconds).toBe(STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS);
    expect(STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS).toBe(900);
    expect(stsCall.input.durationSeconds).toBe(900);
    expect(stsCall.input.roleSessionName).toMatch(/^arkiv-storage-test-[0-9a-f-]{36}$/);
    expect(stsCall.input.roleSessionName.length).toBeLessThanOrEqual(64);

    // 探针按 put -> get -> delete 顺序执行，对象键位于配置前缀的隔离目录中
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const [putCall, getCall, deleteCall] = ossFake.calls;
    if (!putCall || !getCall || !deleteCall) throw new Error('缺少 OSS 探针调用记录');
    const probeKey = putCall.objectKey ?? '';
    expect(probeKey.startsWith(`dev/${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/`)).toBe(true);
    expect(probeKey).not.toContain('/files/');
    expect(probeKey.endsWith('/')).toBe(false);
    expect(getCall.objectKey).toBe(probeKey);
    expect(deleteCall.objectKey).toBe(probeKey);

    const putInput = putCall.input as {
      objectKey: string;
      body: Buffer;
      contentType: string;
    };
    expect(Buffer.isBuffer(putInput.body)).toBe(true);
    expect(putInput.body.length).toBeGreaterThan(0);
    expect(putInput.body.length).toBeLessThanOrEqual(128);
    expect(putInput.contentType).toBe(STORAGE_CONNECTION_TEST_CONTENT_TYPE);

    // 最终无残留对象，也未创建任何分片上传任务
    expect(ossFake.hasObject(probeKey)).toBe(false);
    expect(ossFake.getStoredObjectContent(probeKey)).toBeUndefined();
    expect(ossFake.getMultipartUploads()).toEqual([]);

    // Session Policy 精确匹配探针对象键，Action 仅 oss:PutObject
    const policy = JSON.parse(stsCall.policy) as {
      Statement?: Array<{ Effect?: string; Action?: string[]; Resource?: string[] }>;
    };
    expect(policy.Statement).toHaveLength(1);
    expect(policy.Statement?.[0]).toEqual({
      Effect: 'Allow',
      Action: ['oss:PutObject'],
      Resource: [`acs:oss:*:*:${BUCKET}/${probeKey}`],
    });
    expect(stsCall.policy).not.toContain('acs:oss:*:*:*');
    expect(stsCall.policy).not.toContain(`${BUCKET}/*`);
  });

  it('写入探针失败返回明确错误码/RequestId，仍尝试清理且不泄露敏感信息', async () => {
    ossFake.failNext('putObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'probe-put-req-001',
      message:
        `AccessDenied: AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
        `SecurityToken=${TEMP_SECURITY_TOKEN} ` +
        `url=https://oss.iwujiang.cc/dev/object?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
        `&Signature=${SIGNED_URL_SECRET}`,
    });

    const res = await request(server).post('/api/settings/storage/test').set('Cookie', superCookie);

    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as ErrorResponseBody;
    expect(body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: {
        step: 'write',
        ossCode: 'AccessDenied',
        requestId: 'probe-put-req-001',
      },
    });
    expect(body.message).toContain('写入 OSS 探针对象失败');
    expect(body.message).toContain('AccessDenied');
    expect(body.message).toContain('probe-put-req-001');
    assertNoSensitiveLeak(body);
    assertNoSensitiveLeak(capturedLogsText());

    // 写入失败后仍在 finally 中尝试删除探针
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['putObject', 'deleteObject']);
    expect(ossFake.calls[0]?.objectKey).toBe(ossFake.calls[1]?.objectKey);
    const probeKey = ossFake.calls[0]?.objectKey ?? '';
    expect(ossFake.hasObject(probeKey)).toBe(false);
  });

  it('读取探针失败返回明确错误并清理已写入的探针对象，无残留', async () => {
    ossFake.failNext('getObject', {
      code: 'InternalError',
      status: 500,
      requestId: 'probe-read-req-001',
      message:
        `InternalError: read failed SecurityToken=${TEMP_SECURITY_TOKEN} ` +
        `url=https://oss.iwujiang.cc/dev/object?Signature=${SIGNED_URL_SECRET}`,
    });

    const res = await request(server).post('/api/settings/storage/test').set('Cookie', superCookie);

    expect(res.status).toBe(502);
    const body = res.body as ErrorResponseBody;
    expect(body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: {
        step: 'read',
        ossCode: 'InternalError',
        requestId: 'probe-read-req-001',
      },
    });
    expect(body.message).toContain('读取 OSS 探针对象失败');
    expect(body.message).toContain('InternalError');
    expect(body.message).toContain('probe-read-req-001');
    assertNoSensitiveLeak(body);
    assertNoSensitiveLeak(capturedLogsText());

    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const probeKey = ossFake.calls[0]?.objectKey ?? '';
    expect(probeKey.length).toBeGreaterThan(0);
    expect(ossFake.hasObject(probeKey)).toBe(false);
  });

  it('删除探针失败返回明确错误，响应与日志脱敏且错误信息指向清理步骤', async () => {
    ossFake.failNext('deleteObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'probe-delete-req-001',
      message:
        `AccessDenied: delete denied SecurityToken=${TEMP_SECURITY_TOKEN} ` +
        `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:${SIGNED_URL_SECRET}`,
    });

    const res = await request(server).post('/api/settings/storage/test').set('Cookie', superCookie);

    expect(res.status).toBe(502);
    const body = res.body as ErrorResponseBody;
    expect(body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: {
        step: 'delete',
        ossCode: 'AccessDenied',
        requestId: 'probe-delete-req-001',
      },
    });
    expect(body.message).toContain('删除 OSS 探针对象失败');
    expect(body.message).toContain('AccessDenied');
    expect(body.message).toContain('probe-delete-req-001');
    assertNoSensitiveLeak(body);
    assertNoSensitiveLeak(capturedLogsText());

    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'putObject',
      'getObject',
      'deleteObject',
    ]);
    const probeKey = ossFake.calls[0]?.objectKey ?? '';
    expect(probeKey.length).toBeGreaterThan(0);
    // 模拟删除失败时探针无法被删除，确认接口返回明确错误而非静默成功
    expect(ossFake.hasObject(probeKey)).toBe(true);
  });

  it('STS AssumeRole 失败返回脱敏 OSS_STS_FAILED，不执行任何 OSS 探针操作', async () => {
    stsFake.failNext(
      Object.assign(
        new Error(
          `AccessDenied: AssumeRole denied Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:${SIGNED_URL_SECRET} ` +
            `SecurityToken=${TEMP_SECURITY_TOKEN} url=https://oss.iwujiang.cc/x?Signature=${SIGNED_URL_SECRET}`,
        ),
        { code: 'AccessDenied', requestId: 'sts-req-001', status: 403 },
      ),
    );

    const res = await request(server).post('/api/settings/storage/test').set('Cookie', superCookie);

    expect(res.status).toBe(502);
    const body = res.body as ErrorResponseBody;
    expect(body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: {
        ossCode: 'AccessDenied',
        requestId: 'sts-req-001',
      },
    });
    expect(body.message).toContain('获取 OSS 临时凭证失败');
    assertNoSensitiveLeak(body);
    assertNoSensitiveLeak(capturedLogsText());

    expect(stsFake.calls).toHaveLength(1);
    expect(ossFake.calls).toHaveLength(0);
  });
});
