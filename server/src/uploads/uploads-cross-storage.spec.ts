import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { calculateTotalChunks } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: 'LTAI5tCrossStorageTestKeyId',
  OSS_ACCESS_KEY_SECRET: 'cross-storage-test-secret-marker',
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};
const HOUR_MS = 60 * 60 * 1000;

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer): string {
  return createHash('md5').update(input).digest('hex');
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
    ...(options.withOss === false ? {} : OSS_ENV),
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

describe('上传会话续传匹配跨存储类型语义', () => {
  let readyApp: NestExpressApplication;
  let missingOssConfigApp: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let ossFake: OssFakeClient;

  beforeAll(async () => {
    ossFake = new OssFakeClient({ bucket: BUCKET });
    const stsFake = new StsFakeClient({ roleArn: ROLE_ARN });
    readyApp = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    missingOssConfigApp = await createApp({
      ossFake,
      stsFake,
      appConfig: createAppConfig({}, { withOss: false }),
    });
    prisma = readyApp.get(PrismaService);
    storage = readyApp.get(StorageService);
  });

  afterAll(async () => {
    await readyApp.close();
    await missingOssConfigApp.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    ossFake.reset();
  });

  async function setupUser(
    username: string,
    app: NestExpressApplication = readyApp,
  ): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function metadata(
    fileName: string,
    content: Buffer,
    options: { fileCrc64?: string; salt?: string; totalSize?: number } = {},
  ) {
    const totalSize = options.totalSize ?? content.length;
    const fileHash = sha256(content);
    const fingerprint = sha256(
      `${fileName}\n${totalSize}\n1700000000000\n${fileHash}${options.salt ?? ''}`,
    );
    return {
      fileName,
      totalSize,
      fingerprint,
      fileHash,
      ...(options.fileCrc64 !== undefined ? { fileCrc64: options.fileCrc64 } : {}),
    };
  }

  async function setStorageMode(mode: 'LOCAL' | 'OSS', userId?: bigint): Promise<void> {
    await prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: {
        key: STORAGE_MODE_SETTING_KEY,
        value: mode,
        ...(userId !== undefined ? { updatedBy: userId } : {}),
      },
      update: {
        value: mode,
        ...(userId !== undefined ? { updatedBy: userId } : {}),
      },
    });
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fingerprint: string;
      fileName: string;
      totalSize: number;
      chunkSize: number;
      fileHash: string;
      fileCrc64?: string;
      ossUploadId?: string;
      ossObjectKey?: string;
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
        fileCrc64: options.fileCrc64 ?? '123456789',
        ossUploadId: options.ossUploadId ?? null,
        ossObjectKey: options.ossObjectKey ?? null,
        ossBucket: options.ossUploadId ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, totalChunks };
  }

  function createObjectKey(sessionId = randomUUID()): string {
    return `dev/files/${sessionId}/${randomUUID()}.pdf`;
  }

  it('活跃本地会话在系统切到 OSS 后仍续传并返回 LOCAL', async () => {
    const { userId, cookie } = await setupUser('cross_local_resume');
    const content = Buffer.from('0123456789');
    const body = metadata('本地报告.pdf', content);
    const server = readyApp.getHttpServer();

    const created = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
    const sessionId = (created.body as { sessionId: string }).sessionId;

    const upload = await request(server)
      .put(`/api/uploads/${sessionId}/chunks/0`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(content))
      .send(content);
    expect(upload.status).toBe(200);

    await setStorageMode('OSS', userId);

    const resumed = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({
      sessionId,
      status: 'resumed',
      storageType: 'LOCAL',
      uploadedChunks: [0],
      missingChunks: [],
    });
    expect(ossFake.calls).toHaveLength(0);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe('LOCAL');
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('活跃 OSS 会话在系统切回 LOCAL 后仍续传并返回 OSS（mock OSS 对账）', async () => {
    const { userId, cookie } = await setupUser('cross_oss_resume');
    const content = Buffer.from('abcdefgh');
    const chunkSize = 4;
    const body = metadata('OSS 报告.pdf', content, { fileCrc64: '99' });
    const objectKey = createObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'cross-upload-id-1',
      parts: [
        {
          partNumber: 1,
          size: chunkSize,
          etag: `"${md5(content.subarray(0, chunkSize))}"`,
        },
      ],
    });
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await setStorageMode('LOCAL', userId);

    const res = await request(readyApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      sessionId,
      status: 'resumed',
      storageType: 'OSS',
      chunkSize,
      totalChunks: 2,
      uploadedChunks: [0],
      missingChunks: [1],
    });
    expect(Object.keys(res.body as Record<string, unknown>).sort()).toEqual([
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

    const listPartsCall = ossFake.calls.find((call) => call.operation === 'listParts');
    expect(listPartsCall).toMatchObject({ objectKey, uploadId });
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe('OSS');
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * HOUR_MS);
  });

  it('续传未过期 OSS 会话但 OSS 配置不可用时明确报 STORAGE_NOT_CONFIGURED，不降级本地', async () => {
    const { userId, cookie } = await setupUser('cross_oss_missing_config', missingOssConfigApp);
    const content = Buffer.from('abcdefgh');
    const body = metadata('OSS 不可用.pdf', content, { fileCrc64: '99' });
    const objectKey = createObjectKey();
    const uploadId = ossFake.seedMultipartUpload({
      objectKey,
      uploadId: 'cross-upload-missing-config',
    });
    const expiresAt = new Date(Date.now() + HOUR_MS);
    const { sessionId } = await seedOssSession(userId, {
      fingerprint: body.fingerprint,
      fileName: body.fileName,
      totalSize: body.totalSize,
      chunkSize: 4,
      fileHash: body.fileHash,
      fileCrc64: body.fileCrc64,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
      expiresAt,
    });
    await setStorageMode('LOCAL', userId);

    const res = await request(missingOssConfigApp.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      code: 'STORAGE_NOT_CONFIGURED',
      message: expect.stringContaining('OSS') as string,
    });
    expect(ossFake.calls).toHaveLength(0);

    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe('OSS');
    expect(session.status).toBe('ACTIVE');
    expect(session.expiresAt.getTime()).toBe(expiresAt.getTime());
    expect(await prisma.uploadSession.count()).toBe(1);
  });

  it('当前模式为 OSS 且配置不可用时：新建会话返回 STORAGE_NOT_CONFIGURED 不落库；已有本地会话仍续传 LOCAL', async () => {
    const { userId, cookie } = await setupUser('cross_oss_new_missing_config', missingOssConfigApp);
    const server = missingOssConfigApp.getHttpServer();
    const content = Buffer.from('0123456789');
    const body = metadata('本地可续传.pdf', content);

    const localCreated = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(localCreated.status).toBe(200);
    expect(localCreated.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
    const localSessionId = (localCreated.body as { sessionId: string }).sessionId;

    await setStorageMode('OSS', userId);

    const resumedLocal = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumedLocal.status).toBe(200);
    expect(resumedLocal.body).toMatchObject({
      sessionId: localSessionId,
      status: 'resumed',
      storageType: 'LOCAL',
    });

    const ossBody = metadata('新 OSS.pdf', content, { fileCrc64: '123' });
    const failed = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(ossBody);
    expect(failed.status).toBe(503);
    expect(failed.body).toMatchObject({ code: 'STORAGE_NOT_CONFIGURED' });
    expect(await prisma.uploadSession.count({ where: { fingerprint: ossBody.fingerprint } })).toBe(
      0,
    );
  });

  it('新建会话按当前系统模式固化 storageType；OSS 会话必填并保存 fileCrc64', async () => {
    const { userId, cookie } = await setupUser('cross_new_mode');
    const server = readyApp.getHttpServer();
    const content = Buffer.from('0123456789');

    const localBody = metadata('本地新建.pdf', content);
    const localRes = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(localBody);
    expect(localRes.status).toBe(200);
    expect(localRes.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
    const localSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: (localRes.body as { sessionId: string }).sessionId },
    });
    expect(localSession.storageType).toBe('LOCAL');

    await setStorageMode('OSS', userId);

    const missingCrc = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(metadata('OSS 缺 CRC.pdf', content));
    expect(missingCrc.status).toBe(400);
    expect(missingCrc.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(
      (missingCrc.body as { details: Array<{ field: string; message: string }> }).details.find(
        (item) => item.field === 'fileCrc64',
      )?.message,
    ).toContain('OSS');

    const ossBody = metadata('OSS 新建.pdf', content, { fileCrc64: '987654321' });
    const ossRes = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(ossBody);
    expect(ossRes.status).toBe(200);
    expect(ossRes.body).toMatchObject({
      status: 'created',
      storageType: 'OSS',
      uploadedChunks: [],
      missingChunks: [0],
    });
    const ossSession = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: (ossRes.body as { sessionId: string }).sessionId },
    });
    expect(ossSession.storageType).toBe('OSS');
    expect(ossSession.fileCrc64).toBe('987654321');
    expect(ossSession.status).toBe('ACTIVE');
    expect(ossFake.calls).toHaveLength(1);
    const initiateCall = ossFake.calls[0];
    expect(initiateCall.operation).toBe('initiateMultipartUpload');
    expect(initiateCall.input).toEqual({
      objectKey: expect.stringMatching(
        new RegExp(`^dev/files/${ossSession.id}/[0-9a-f-]{36}\\.pdf$`),
      ) as string,
      contentType: 'application/pdf',
    });
    expect(ossSession.ossObjectKey).toBe((initiateCall.input as { objectKey: string }).objectKey);
    expect(ossSession.ossBucket).toBe(BUCKET);
    expect(ossSession.ossUploadId).toMatch(/^fake-upload-/);
    expect(ossFake.getMultipartUploads()).toEqual([
      expect.objectContaining({
        key: ossSession.ossObjectKey,
        uploadId: ossSession.ossUploadId,
      }),
    ]);
  });

  it('指纹/大小/文件名变化不复用：参数不一致 409，指纹变化按当前模式新建', async () => {
    const { userId, cookie } = await setupUser('cross_param_change');
    const server = readyApp.getHttpServer();
    const content = Buffer.from('abcdefgh');
    const body = metadata('原始 OSS.pdf', content, { fileCrc64: '99' });
    const objectKey = createObjectKey();
    const uploadId = ossFake.seedMultipartUpload({ objectKey, uploadId: 'cross-upload-params' });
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
    await setStorageMode('LOCAL', userId);

    const differentName = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, fileName: '改名 OSS.pdf' });
    expect(differentName.status).toBe(409);
    expect(differentName.body).toMatchObject({ code: 'CONFLICT' });

    const differentSize = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, totalSize: body.totalSize + 1 });
    expect(differentSize.status).toBe(409);
    expect(differentSize.body).toMatchObject({ code: 'CONFLICT' });

    const unchanged = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(unchanged.status).toBe('ACTIVE');
    expect(unchanged.storageType).toBe('OSS');

    const newFingerprintBody = metadata('新指纹.pdf', content, { fileCrc64: '100', salt: 'v2' });
    const created = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(newFingerprintBody);
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      status: 'created',
      storageType: 'LOCAL',
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect((created.body as { sessionId: string }).sessionId).not.toBe(sessionId);
  });

  it('并发 init（OSS 模式）只保留一个有效会话，其余续传同一会话', async () => {
    const { userId, cookie } = await setupUser('cross_concurrent_oss');
    const content = Buffer.from('0123456789');
    const body = metadata('并发 OSS.pdf', content, { fileCrc64: '123' });
    await setStorageMode('OSS', userId);

    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(readyApp.getHttpServer())
          .post('/api/uploads/init')
          .set('Cookie', cookie)
          .send(body),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ storageType: 'OSS' });
    }
    const sessionIds = new Set(
      responses.map((res) => (res.body as { sessionId: string }).sessionId),
    );
    expect(sessionIds.size).toBe(1);
    const statuses = responses.map((res) => (res.body as { status: string }).status);
    expect(statuses.filter((status) => status === 'created')).toHaveLength(1);
    expect(statuses.filter((status) => status === 'resumed')).toHaveLength(3);
    expect(await prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('已完成/已取消/已失败/已过期 OSS 会话不复用，按当前模式新建', async () => {
    const { userId, cookie } = await setupUser('cross_ended_oss');
    const server = readyApp.getHttpServer();
    const content = Buffer.from('abcdefgh');
    await setStorageMode('LOCAL', userId);

    for (const status of ['COMPLETED', 'CANCELED', 'FAILED', 'EXPIRED'] as const) {
      const body = metadata(`已结束-${status}.pdf`, content, { fileCrc64: '99', salt: status });
      const { sessionId: oldId } = await seedOssSession(userId, {
        fingerprint: body.fingerprint,
        fileName: body.fileName,
        totalSize: body.totalSize,
        chunkSize: 4,
        fileHash: body.fileHash,
        fileCrc64: body.fileCrc64,
        status,
      });

      const created = await request(server)
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(created.status).toBe(200);
      expect(created.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
      expect((created.body as { sessionId: string }).sessionId).not.toBe(oldId);
      const old = await prisma.uploadSession.findUniqueOrThrow({ where: { id: oldId } });
      expect(old.status).toBe(status);
    }

    const expiredBody = metadata('过期活跃 OSS.pdf', content, { fileCrc64: '99', salt: 'expired' });
    const { sessionId: oldActiveId } = await seedOssSession(userId, {
      fingerprint: expiredBody.fingerprint,
      fileName: expiredBody.fileName,
      totalSize: expiredBody.totalSize,
      chunkSize: 4,
      fileHash: expiredBody.fileHash,
      fileCrc64: expiredBody.fileCrc64,
      expiresAt: new Date(Date.now() - 1000),
    });
    const fresh = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(expiredBody);
    expect(fresh.status).toBe(200);
    expect(fresh.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
    expect((fresh.body as { sessionId: string }).sessionId).not.toBe(oldActiveId);
    const expired = await prisma.uploadSession.findUniqueOrThrow({ where: { id: oldActiveId } });
    expect(expired.status).toBe('EXPIRED');
  });
});
