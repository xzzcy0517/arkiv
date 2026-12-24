import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { calculateTotalChunks } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import { OSS_CLIENT, type OssListPartsResult } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakeFailure } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { findLogFields } from '../test-utils/logs';
import { UploadInitResult } from './uploads.service';

const BUCKET = 'arkiv-resume-reconcile-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tResumeReconcilePermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'resume-reconcile-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.resumeReconcileTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'resume-reconcile-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'resume-reconcile-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.resume-reconcile.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const EXPECTED_EXPIRATION = new Date(
  FIXED_NOW.getTime() + STS_DURATION_SECONDS * 1000,
).toISOString();
const HOUR_MS = 60 * 60 * 1000;
const CHUNK_SIZE = 5 * 1024 * 1024;
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: UPLOAD_PREFIX,
  OSS_STS_DURATION_SECONDS: String(STS_DURATION_SECONDS),
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
}

function createAppConfig(): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...OSS_ENV,
  };
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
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

interface ParsedPolicy {
  Version?: unknown;
  Statement?: Array<{
    Effect?: unknown;
    Action?: unknown;
    Resource?: unknown;
  }>;
}

function expectSinglePutObjectPolicy(policy: string, objectKey: string): void {
  const parsed = JSON.parse(policy) as ParsedPolicy;
  expect(parsed).toEqual({
    Version: '1',
    Statement: [
      {
        Effect: 'Allow',
        Action: ['oss:PutObject'],
        Resource: [`acs:oss:*:*:${BUCKET}/${objectKey}`],
      },
    ],
  });
  expect(policy).not.toContain(BUCKET + '/*');
}

function expectTempCredentials(credentials: unknown): void {
  expect(credentials).toEqual({
    accessKeyId: TEMP_ACCESS_KEY_ID,
    accessKeySecret: TEMP_ACCESS_KEY_SECRET,
    securityToken: TEMP_SECURITY_TOKEN,
    expiration: EXPECTED_EXPIRATION,
  });
  expect(Object.keys(credentials as Record<string, unknown>).sort()).toEqual([
    'accessKeyId',
    'accessKeySecret',
    'expiration',
    'securityToken',
  ]);
  expect((credentials as { accessKeyId: string }).accessKeyId.startsWith('STS.')).toBe(true);
  expect((credentials as { accessKeyId: string }).accessKeyId).not.toBe(PERMANENT_ACCESS_KEY_ID);
  expect((credentials as { accessKeySecret: string }).accessKeySecret).not.toBe(
    PERMANENT_ACCESS_KEY_SECRET,
  );
}

function expectErrorWithoutChunkState(body: unknown): void {
  const record = body as Record<string, unknown>;
  expect(record).not.toHaveProperty('uploadedChunks');
  expect(record).not.toHaveProperty('missingChunks');
  expect(record).not.toHaveProperty('sessionId');
  expect(record).not.toHaveProperty('oss');
}

describe('init OSS 续传对账与 NoSuchUpload 自动重建', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined);
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    ossFake.reset();
    stsFake.reset();
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  function serializedLogs(): string {
    return [debugSpy, infoSpy, warnSpy, errorSpy]
      .flatMap((spy) => spy.mock.calls as unknown[][])
      .map((call) => JSON.stringify(call))
      .join('\n');
  }

  function expectNoCredentialLeaks(text: string): void {
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_ID,
      TEMP_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
    ]) {
      expect(text).not.toContain(marker);
    }
    expect(text).not.toContain('LTAI');
    expect(text).not.toContain('STS.');
    expect(text).not.toContain('secret-marker');
  }

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  async function setStorageMode(mode: 'LOCAL' | 'OSS'): Promise<void> {
    await prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: { key: STORAGE_MODE_SETTING_KEY, value: mode },
      update: { value: mode },
    });
  }

  function metadata(
    fileName: string,
    totalSize: number,
    options: { fileCrc64?: string; fileHash?: string; salt?: string } = {},
  ) {
    const fileHash =
      options.fileHash ?? sha256(`${fileName}:${totalSize}:${options.salt ?? 'resume'}`);
    const fingerprint = sha256(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      fileCrc64: options.fileCrc64 ?? '123456789',
    };
  }

  function makeObjectKey(sessionId = randomUUID(), extension = '.pdf'): string {
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension}`;
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fingerprint: string;
      fileName: string;
      totalSize: number;
      chunkSize: number;
      fileHash: string;
      fileCrc64?: string | null;
      ossUploadId?: string | null;
      ossObjectKey?: string | null;
      status?: 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
      expiresAt?: Date;
    },
  ): Promise<{ sessionId: string; totalChunks: number }> {
    const sessionId = randomUUID();
    const totalChunks = calculateTotalChunks(options.totalSize, options.chunkSize);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: options.fingerprint,
        originalName: options.fileName,
        totalSize: BigInt(options.totalSize),
        chunkSize: options.chunkSize,
        totalChunks,
        fileHash: options.fileHash,
        storageType: 'OSS',
        fileCrc64: options.fileCrc64 === undefined ? '123456789' : options.fileCrc64,
        ossUploadId: options.ossUploadId ?? null,
        ossObjectKey: options.ossObjectKey ?? null,
        ossBucket: options.ossUploadId ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, totalChunks };
  }

  async function seedChunk(
    sessionId: string,
    chunkIndex: number,
    options: { chunkSize: number; checksum: string; etag?: string | null },
  ): Promise<void> {
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize: options.chunkSize,
        checksum: options.checksum,
        etag: options.etag === undefined ? options.checksum : options.etag,
        storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  function postInit(cookie: string, body: Record<string, unknown>) {
    return request(app.getHttpServer()).post('/api/uploads/init').set('Cookie', cookie).send(body);
  }

  it('续传 ACTIVE OSS 会话：返回真实已完成/缺失分片、补写 DB 缺失并签发新凭证（no-store/脱敏）', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_ok');
    const body = metadata('续传报告.pdf', 10, { fileCrc64: '123456789' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'resume-upload-ok-1',
      parts: [
        { partNumber: 1, size: 4, etag: `"${md5('part-0')}"` },
        { partNumber: 3, size: 2, etag: `"${md5('part-2')}"` },
      ],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedChunk(sessionId, 0, { chunkSize: 4, checksum: md5('part-0') });
    // DB 有但 OSS 缺失：应从缺失列表返回并清理失效记录。
    await seedChunk(sessionId, 1, { chunkSize: 4, checksum: md5('part-1') });
    // chunk 2 OSS 有但 DB 缺失：对账应补写。
    await setStorageMode('LOCAL');

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadInitResult;
    expect(Object.keys(response).sort()).toEqual([
      'chunkSize',
      'expiresAt',
      'missingChunks',
      'oss',
      'sessionId',
      'status',
      'storageType',
      'totalChunks',
      'uploadedChunks',
    ]);
    expect(response).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: 4,
      totalChunks: 3,
      uploadedChunks: [0, 2],
      missingChunks: [1],
    });
    const oss = response.oss;
    expect(oss).toBeDefined();
    expect(Object.keys(oss as unknown as Record<string, unknown>).sort()).toEqual([
      'bucket',
      'chunkSize',
      'credentials',
      'customDomain',
      'objectKey',
      'totalChunks',
      'uploadId',
    ]);
    expect(oss).toMatchObject({
      uploadId,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      chunkSize: 4,
      totalChunks: 3,
    });
    expectTempCredentials(oss?.credentials);

    const responseJson = JSON.stringify(res.body);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(responseJson).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(responseJson).not.toContain('accessKeySecret":"resume-reconcile-permanent');

    // 仅一次 ListParts 对账；未触发 Initiate/Abort，未新建会话。
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
    expect(ossFake.calls[0]?.input).toMatchObject({ objectKey, uploadId });
    expect(await prisma.uploadSession.count()).toBe(1);

    // 对账写回：chunk 1 失效记录被清除，chunk 2 按 OSS 事实补写并规范化为小写 MD5。
    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows.map((row) => row.chunkIndex)).toEqual([0, 2]);
    expect(rows[1]).toMatchObject({
      chunkIndex: 2,
      chunkSize: 2,
      checksum: md5('part-2'),
      etag: md5('part-2'),
      storageKey: `oss-parts/${sessionId}/2`,
    });

    // 会话续期并保持原 uploadId/对象键/存储类型；数据库不含凭证。
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(session.storageType).toBe('OSS');
    expect(session.ossUploadId).toBe(uploadId);
    expect(session.ossObjectKey).toBe(objectKey);
    expect(session.expiresAt.toISOString()).toBe(response.expiresAt);
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * HOUR_MS);
    const serializedSession = JSON.stringify(session, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expectNoCredentialLeaks(serializedSession);
    expect(serializedSession).not.toContain('credentials');

    expect(stsFake.calls).toHaveLength(1);
    expect(stsFake.calls[0]?.input.roleSessionName).toBe(`arkiv-${sessionId}`);
    expectSinglePutObjectPolicy(stsFake.calls[0]?.input.policy ?? '', objectKey);
    const logs = serializedLogs();
    expect(logs).toContain('上传会话初始化完成');
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('accessKeyId');
    const initLog = findLogFields(
      infoSpy,
      '上传会话初始化完成',
      (fields) => fields.sessionId === sessionId,
    );
    expect(initLog).toMatchObject({
      storageType: 'OSS',
      sessionId,
      objectKey,
      operation: 'initUpload',
      outcome: 'resumed',
    });
    expect(typeof initLog?.durationMs).toBe('number');
  });

  it('OSS 有/DB 缺失：续传补写规范化 size/checksum/etag 并返回全部已完成', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_fill_db');
    const body = metadata('补写记录.pdf', 12, { fileCrc64: '111' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'resume-upload-fill-1',
      parts: [
        { partNumber: 1, size: 4, etag: `"${md5('fill-0').toUpperCase()}"` },
        { partNumber: 2, size: 4, etag: md5('fill-1') },
        { partNumber: 3, size: 4, etag: `"${md5('fill-2')}"` },
      ],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: 4,
      totalChunks: 3,
      uploadedChunks: [0, 1, 2],
      missingChunks: [],
    });
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows).toHaveLength(3);
    for (const [index, row] of rows.entries()) {
      expect(row).toMatchObject({
        chunkIndex: index,
        chunkSize: 4,
        checksum: md5(`fill-${index}`),
        etag: md5(`fill-${index}`),
        storageKey: `oss-parts/${sessionId}/${index}`,
      });
    }
  });

  it('DB 有/OSS 缺失或损坏：返回缺失要求补传并清理失效 DB 记录，单次对账不重复写回', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_missing_corrupted');
    const body = metadata('缺失损坏.pdf', 12, { fileCrc64: '222' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'resume-upload-corrupt-1',
      parts: [
        // chunk 1（partNumber 2）大小不符（3 != 4）
        { partNumber: 2, size: 3, etag: `"${md5('part-1')}"` },
        // chunk 2（partNumber 3）OSS 分片合法，但 DB checksum 不一致
        { partNumber: 3, size: 4, etag: `"${md5('part-2')}"` },
      ],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedChunk(sessionId, 0, { chunkSize: 4, checksum: md5('part-0') });
    await seedChunk(sessionId, 1, { chunkSize: 4, checksum: md5('part-1') });
    await seedChunk(sessionId, 2, {
      chunkSize: 4,
      checksum: md5('wrong-checksum'),
      etag: md5('part-2'),
    });

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: 4,
      totalChunks: 3,
      uploadedChunks: [],
      missingChunks: [0, 1, 2],
    });
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);
    expect(ossFake.calls.some((call) => call.operation === 'initiateMultipartUpload')).toBe(false);

    // 三种情形均判定为缺失/损坏并清除 DB 旧记录，等待客户端补传后重新上报。
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(session.ossUploadId).toBe(uploadId);
    expect(session.ossObjectKey).toBe(objectKey);
  });

  it('NoSuchUpload：旧会话标记 EXPIRED 并清理分片，自动重建新对象键/新 uploadId 的 OSS 会话', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_rebuild');
    const body = metadata('重建 OSS.pdf', 8, { fileCrc64: '777' });
    const oldObjectKey = makeObjectKey();
    const oldUploadId = 'no-such-upload-id-1';
    const { sessionId: oldSessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: oldUploadId,
      ossObjectKey: oldObjectKey,
    });
    await seedChunk(oldSessionId, 0, { chunkSize: 4, checksum: md5('old-0') });
    await seedChunk(oldSessionId, 1, { chunkSize: 4, checksum: md5('old-1') });
    // 即使系统当前模式为 LOCAL，NoSuchUpload 重建仍保持 OSS 存储类型。
    await setStorageMode('LOCAL');

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const response = res.body as UploadInitResult;
    expect(Object.keys(response).sort()).toEqual([
      'chunkSize',
      'expiresAt',
      'missingChunks',
      'oss',
      'sessionId',
      'status',
      'storageType',
      'totalChunks',
      'uploadedChunks',
    ]);
    expect(response.sessionId).not.toBe(oldSessionId);
    expect(response).toMatchObject({
      storageType: 'OSS',
      status: 'created',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(response.oss?.uploadId).not.toBe(oldUploadId);
    expect(response.oss?.uploadId).toMatch(/^fake-upload-/);
    expect(response.oss?.objectKey).not.toBe(oldObjectKey);
    expect(response.oss?.objectKey).toMatch(
      new RegExp(`^${UPLOAD_PREFIX}files/${response.sessionId}/${UUID_PATTERN}\\.pdf$`),
    );
    expect(response.oss).toMatchObject({
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
    });
    expectTempCredentials(response.oss?.credentials);
    expect(JSON.stringify(res.body)).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(JSON.stringify(res.body)).not.toContain(PERMANENT_ACCESS_KEY_SECRET);

    // 旧会话：标记 EXPIRED、保留原 uploadId/对象键供清理兜底、分片记录清空。
    const oldSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldSession.status).toBe('EXPIRED');
    expect(oldSession.storageType).toBe('OSS');
    expect(oldSession.ossUploadId).toBe(oldUploadId);
    expect(oldSession.ossObjectKey).toBe(oldObjectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(0);

    // 新会话：同一文件指纹与元数据、新会话 ID/uploadId/对象键、ACTIVE。
    const newSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: response.sessionId },
    });
    expect(newSession).toMatchObject({
      userId,
      fingerprint: body.fingerprint,
      originalName: body.fileName,
      totalSize: BigInt(body.totalSize),
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      fileHash: body.fileHash,
      storageType: 'OSS',
      ossUploadId: response.oss?.uploadId,
      ossObjectKey: response.oss?.objectKey,
      ossBucket: BUCKET,
      fileCrc64: body.fileCrc64,
      status: 'ACTIVE',
    });
    expect(newSession.expiresAt.toISOString()).toBe(response.expiresAt);
    expect(await prisma.uploadSession.count()).toBe(2);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    expect(await prisma.uploadChunk.count()).toBe(0);

    // OSS 调用：对账旧任务 NoSuchUpload → Initiate 新会话 → 尽力 Abort 旧任务。
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'listParts',
      'initiateMultipartUpload',
      'abortMultipartUpload',
    ]);
    expect(ossFake.calls[0]).toMatchObject({ objectKey: oldObjectKey, uploadId: oldUploadId });
    expect(ossFake.calls[1]?.input).toEqual({
      objectKey: response.oss?.objectKey,
      contentType: 'application/pdf',
    });
    expect(ossFake.calls[2]).toMatchObject({ objectKey: oldObjectKey, uploadId: oldUploadId });
    expect(ossFake.getMultipartUploads()).toEqual([
      expect.objectContaining({
        key: response.oss?.objectKey,
        uploadId: response.oss?.uploadId,
      }),
    ]);

    expect(stsFake.calls).toHaveLength(1);
    expect(stsFake.calls[0]?.input.roleSessionName).toBe(`arkiv-${response.sessionId}`);
    expectSinglePutObjectPolicy(
      stsFake.calls[0]?.input.policy ?? '',
      response.oss?.objectKey ?? '',
    );
    const logs = serializedLogs();
    expect(logs).toContain('OSS 上传任务已失效，已自动重建上传会话');
    expectNoCredentialLeaks(logs);

    // 再次 init：续传新会话（新 uploadId/对象键），不重复重建、不复用旧会话。
    const retried = await postInit(cookie, body);
    expect(retried.status).toBe(200);
    expect(retried.headers['cache-control']).toBe('no-store');
    const retriedResponse = retried.body as UploadInitResult;
    expect(retriedResponse).toMatchObject({
      sessionId: response.sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: CHUNK_SIZE,
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(retriedResponse.oss).toMatchObject({
      uploadId: response.oss?.uploadId,
      objectKey: response.oss?.objectKey,
    });
    expectTempCredentials(retriedResponse.oss?.credentials);
    const listPartsCalls = ossFake.calls.filter((call) => call.operation === 'listParts');
    expect(listPartsCalls).toHaveLength(2);
    expect(listPartsCalls[1]).toMatchObject({
      objectKey: response.oss?.objectKey,
      uploadId: response.oss?.uploadId,
    });
    expect(
      ossFake.calls.filter((call) => call.operation === 'initiateMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload')).toHaveLength(
      1,
    );
    expect(stsFake.calls).toHaveLength(2);
    expect(stsFake.calls[1]?.input.roleSessionName).toBe(`arkiv-${response.sessionId}`);
    expectSinglePutObjectPolicy(
      stsFake.calls[1]?.input.policy ?? '',
      response.oss?.objectKey ?? '',
    );
    const oldAfterRetry = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldAfterRetry.status).toBe('EXPIRED');
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('NoSuchUpload 重建时旧任务 Abort 失败不阻塞返回，旧会话保留信息交由清理兜底', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_abort_fail');
    const body = metadata('重建 Abort 失败.pdf', 8, { fileCrc64: '778' });
    const oldObjectKey = makeObjectKey();
    const oldUploadId = 'no-such-upload-abort-fail';
    const { sessionId: oldSessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: oldUploadId,
      ossObjectKey: oldObjectKey,
    });
    await seedChunk(oldSessionId, 0, { chunkSize: 4, checksum: md5('old-abort-0') });
    ossFake.failNext('abortMultipartUpload', {
      code: 'InternalError',
      status: 500,
      requestId: 'abort-fail-1',
    });

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    const response = res.body as UploadInitResult;
    expect(response.status).toBe('created');
    expect(response.sessionId).not.toBe(oldSessionId);
    expect(response.uploadedChunks).toEqual([]);
    expect(response.missingChunks).toEqual([0]);

    const oldSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldSession.status).toBe('EXPIRED');
    expect(oldSession.ossUploadId).toBe(oldUploadId);
    expect(oldSession.ossObjectKey).toBe(oldObjectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(0);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    const logs = serializedLogs();
    expect(logs).toContain('清理已失效的 OSS 分片上传任务失败，将由清理任务兜底');
    expectNoCredentialLeaks(logs);
  });

  it('NoSuchUpload 重建时 Initiate 失败：旧会话与分片记录保持，返回脱敏可重试错误，重试可恢复', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_rebuild_init_fail');
    const body = metadata('重建 Initiate 失败.pdf', 8, { fileCrc64: '779' });
    const oldObjectKey = makeObjectKey();
    const oldUploadId = 'no-such-upload-rebuild-init-fail';
    const { sessionId: oldSessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: oldUploadId,
      ossObjectKey: oldObjectKey,
    });
    await seedChunk(oldSessionId, 0, { chunkSize: 4, checksum: md5('old-init-fail-0') });
    ossFake.failNext('initiateMultipartUpload', {
      code: 'InternalError',
      status: 503,
      requestId: 'rebuild-init-fail-1',
    });

    const res = await postInit(cookie, body);
    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: { ossCode: 'InternalError', requestId: 'rebuild-init-fail-1' },
    });
    expectErrorWithoutChunkState(res.body);
    expect(await prisma.uploadSession.count()).toBe(1);
    const oldSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldSession.status).toBe('ACTIVE');
    expect(oldSession.ossUploadId).toBe(oldUploadId);
    expect(oldSession.ossObjectKey).toBe(oldObjectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(1);
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls.map((call) => call.operation)).toEqual([
      'listParts',
      'initiateMultipartUpload',
    ]);
    expect(serializedLogs()).toContain('OSS 上传会话准备失败');

    // 故障恢复后重试 init 可自动完成重建。
    ossFake.clearFailures();
    const retried = await postInit(cookie, body);
    expect(retried.status).toBe(200);
    const response = retried.body as UploadInitResult;
    expect(response.status).toBe('created');
    expect(response.sessionId).not.toBe(oldSessionId);
    expect(response.uploadedChunks).toEqual([]);
    expect(response.missingChunks).toEqual([0]);
    expect(response.oss?.objectKey).not.toBe(oldObjectKey);
    expect(response.oss?.uploadId).not.toBe(oldUploadId);
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(0);
    const oldAfter = await prisma.uploadSession.findUniqueOrThrow({ where: { id: oldSessionId } });
    expect(oldAfter.status).toBe('EXPIRED');
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('0 字节 OSS 会话续传：不调用 ListParts、不重建，保持原会话与对象键', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_zero');
    const body = metadata('空文件 OSS.txt', 0, {
      fileCrc64: '0',
      fileHash: sha256(''),
    });
    const objectKey = makeObjectKey(undefined, '.txt');
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: 0,
      chunkSize: CHUNK_SIZE,
      fileHash: body.fileHash,
      fileCrc64: '0',
      ossUploadId: null,
      ossObjectKey: objectKey,
    });
    await setStorageMode('LOCAL');

    const res = await postInit(cookie, body);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
    });
    const response = res.body as UploadInitResult;
    expect(response.oss).toMatchObject({
      uploadId: null,
      objectKey,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      chunkSize: CHUNK_SIZE,
      totalChunks: 0,
    });
    expectTempCredentials(response.oss?.credentials);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(1);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBe(objectKey);
    expect(session.ossBucket).toBe(BUCKET);
    expect(session.expiresAt.toISOString()).toBe(response.expiresAt);
    expect(await prisma.uploadSession.count()).toBe(1);
  });

  it('ListParts 网络异常/超时：返回可重试 OSS_UPLOAD_FAILED，原会话（含 expiresAt）与分片记录保持不变', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_network');
    const body = metadata('网络异常.pdf', 8, { fileCrc64: '888' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'resume-upload-network-1',
      parts: [{ partNumber: 1, size: 4, etag: `"${md5('part-0')}"` }],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedChunk(sessionId, 0, { chunkSize: 4, checksum: md5('part-0') });
    await setStorageMode('LOCAL');

    const sessionBefore = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    const chunksBefore = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });

    const scenarios: Array<{
      name: string;
      failure: OssFakeFailure;
      retryable: boolean;
      expectedOssCode?: string;
    }> = [
      {
        name: 'timeout',
        failure: { kind: 'timeout', message: 'Request timed out' },
        retryable: true,
      },
      {
        name: 'network',
        failure: { kind: 'network', code: 'ECONNRESET' },
        retryable: true,
      },
      {
        name: 'oss-503',
        failure: { kind: 'oss-error', code: 'ServiceUnavailable', requestId: 'resume-net-503' },
        retryable: true,
        expectedOssCode: 'ServiceUnavailable',
      },
      {
        name: 'oss-403',
        failure: { kind: 'oss-error', code: 'AccessDenied', requestId: 'resume-net-403' },
        retryable: false,
        expectedOssCode: 'AccessDenied',
      },
    ];

    for (const scenario of scenarios) {
      ossFake.clearFailures();
      ossFake.failNext('listParts', scenario.failure);
      const res = await postInit(cookie, body);
      expect(res.status).toBe(502);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        code: 'OSS_UPLOAD_FAILED',
        details: {
          reason: 'oss_reconcile_failed',
          retryable: scenario.retryable,
          ...(scenario.expectedOssCode ? { ossCode: scenario.expectedOssCode } : {}),
        },
      });
      expectErrorWithoutChunkState(res.body);
      expectNoCredentialLeaks(JSON.stringify(res.body));

      // 对账失败不改会话（含 expiresAt）与任何分片记录，也不产生新会话/初始化/凭证。
      const sessionAfter = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: sessionId },
      });
      expect(sessionAfter).toEqual(sessionBefore);
      expect(
        await prisma.uploadChunk.findMany({
          where: { sessionId },
          orderBy: { chunkIndex: 'asc' },
        }),
      ).toEqual(chunksBefore);
      expect(await prisma.uploadSession.count()).toBe(1);
      expect(stsFake.calls).toHaveLength(0);
      expect(ossFake.calls.every((call) => call.operation === 'listParts')).toBe(true);
    }

    // 网络恢复后重试 init 成功，返回真实已完成/缺失分片。
    ossFake.clearFailures();
    ossFake.resetCalls();
    const retried = await postInit(cookie, body);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      sessionId,
      storageType: 'OSS',
      status: 'resumed',
      uploadedChunks: [0],
      missingChunks: [1],
    });
    expect(stsFake.calls).toHaveLength(1);
    const sessionAfterRetry = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionAfterRetry.status).toBe('ACTIVE');
    expect(sessionAfterRetry.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * HOUR_MS);
  });

  it('对账期间会话状态变化（session_changed）：返回 409 CONFLICT，不写回分片/不签发凭证', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_session_changed');
    const body = metadata('会话变化.pdf', 8, { fileCrc64: '999' });
    const objectKey = makeObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'resume-upload-changed-1',
      parts: [{ partNumber: 1, size: 4, etag: `"${md5('part-0')}"` }],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedChunk(sessionId, 0, { chunkSize: 4, checksum: md5('part-0') });
    // 缺少 chunk 1 的记录：若无 session_changed 保护，对账会补写但这里不应发生任何写回。

    const originalListParts = ossFake.listParts.bind(ossFake);
    const spy = jest
      .spyOn(ossFake, 'listParts')
      .mockImplementationOnce(async (input): Promise<OssListPartsResult> => {
        await prisma.uploadSession.update({
          where: { id: sessionId },
          data: { status: 'CANCELED' },
        });
        return originalListParts(input);
      });

    let res;
    try {
      res = await postInit(cookie, body);
    } finally {
      spy.mockRestore();
    }
    expect(res.status).toBe(409);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ code: 'CONFLICT' });
    expectErrorWithoutChunkState(res.body);
    expect(stsFake.calls).toHaveLength(0);
    expect(await prisma.uploadSession.count()).toBe(1);
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('CANCELED');
    expect(session.ossUploadId).toBe(uploadId);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
  });

  it('并发 init（NoSuchUpload）：只重建一次新会话，其余请求续传同一新会话', async () => {
    const { userId, cookie } = await setupUser('resume_reconcile_concurrent_rebuild');
    const body = metadata('并发重建.pdf', 8, { fileCrc64: '555' });
    const oldObjectKey = makeObjectKey();
    const oldUploadId = 'no-such-upload-concurrent-1';
    const { sessionId: oldSessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: oldUploadId,
      ossObjectKey: oldObjectKey,
    });
    await seedChunk(oldSessionId, 0, { chunkSize: 4, checksum: md5('old-concurrent-0') });
    await seedChunk(oldSessionId, 1, { chunkSize: 4, checksum: md5('old-concurrent-1') });
    await setStorageMode('LOCAL');

    const responses = await Promise.all(Array.from({ length: 4 }, () => postInit(cookie, body)));
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        storageType: 'OSS',
        chunkSize: CHUNK_SIZE,
        totalChunks: 1,
        uploadedChunks: [],
        missingChunks: [0],
      });
    }
    const sessionIds = new Set(responses.map((res) => (res.body as UploadInitResult).sessionId));
    expect(sessionIds.size).toBe(1);
    const [newSessionId] = [...sessionIds];
    expect(newSessionId).not.toBe(oldSessionId);
    const statuses = responses.map((res) => (res.body as UploadInitResult).status);
    expect(statuses.filter((status) => status === 'created')).toHaveLength(1);
    expect(statuses.filter((status) => status === 'resumed')).toHaveLength(3);
    const uploadIds = new Set(responses.map((res) => (res.body as UploadInitResult).oss?.uploadId));
    expect(uploadIds.size).toBe(1);
    const [newUploadId] = [...uploadIds];
    expect(newUploadId).not.toBe(oldUploadId);
    const objectKeys = new Set(
      responses.map((res) => (res.body as UploadInitResult).oss?.objectKey),
    );
    expect(objectKeys.size).toBe(1);
    const [newObjectKey] = [...objectKeys];
    expect(newObjectKey).not.toBe(oldObjectKey);

    expect(await prisma.uploadSession.count()).toBe(2);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    const oldSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: oldSessionId },
    });
    expect(oldSession.status).toBe('EXPIRED');
    expect(await prisma.uploadChunk.count({ where: { sessionId: oldSessionId } })).toBe(0);
    const newSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: newSessionId },
    });
    expect(newSession.status).toBe('ACTIVE');
    expect(newSession.ossUploadId).toBe(newUploadId);
    expect(newSession.ossObjectKey).toBe(newObjectKey);
    expect(
      ossFake.calls.filter((call) => call.operation === 'initiateMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload')).toHaveLength(
      1,
    );
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(4);
    expect(ossFake.getMultipartUploads()).toHaveLength(1);
    expect(stsFake.calls).toHaveLength(4);
  });
});
