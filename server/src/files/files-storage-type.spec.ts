import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-file-item-storage-type-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tFileItemStorageTypeKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'file-item-storage-type-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.fileItemStorageTypeTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'file-item-storage-type-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'file-item-storage-type-temp-token-marker';
const CUSTOM_DOMAIN = 'https://oss.file-item-storage-type.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');
const OSS_UPLOAD_ID_MARKER = 'upload-id-internal-marker';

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
  OSS_STS_DURATION_SECONDS: '1800',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

const FILE_ITEM_KEYS = [
  'category',
  'createdAt',
  'extension',
  'id',
  'mimeType',
  'originalName',
  'size',
  'storageType',
  'uploadedAt',
  'uploaderId',
  'uploaderUsername',
];

const FORBIDDEN_KEYS = [
  'storageKey',
  'storage_key',
  'objectKey',
  'object_key',
  'ossObjectKey',
  'oss_object_key',
  'ossUploadId',
  'oss_upload_id',
  'ossBucket',
  'oss_bucket',
  'uploadId',
];

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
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

function collectForbiddenKeys(value: unknown, path: string, found: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectForbiddenKeys(item, `${path}[${index}]`, found));
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.includes(key)) {
      found.push(`${path}.${key}`);
    }
    collectForbiddenKeys(child, `${path}.${key}`, found);
  }
}

describe('FileItem.storageType 与文件接口兼容', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  jest.setTimeout(30_000);

  beforeAll(async () => {
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(() => undefined);
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(() => undefined);

    ossFake = new OssFakeClient({
      bucket: BUCKET,
      putObjectMetadata: (_input, content) => ({
        hashCrc64Ecma: content.length === 0 ? '0' : 'unexpected-non-empty-crc64',
      }),
    });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    ossFake.reset();
    stsFake.reset();
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function expectFileItemShape(item: Record<string, unknown>): void {
    expect(Object.keys(item).sort()).toEqual(FILE_ITEM_KEYS);
    const forbidden: string[] = [];
    collectForbiddenKeys(item, 'item', forbidden);
    expect(forbidden).toEqual([]);
  }

  function expectNoInternalLeak(body: unknown, sensitiveValues: string[]): void {
    const serialized = JSON.stringify(body);
    for (const sensitive of sensitiveValues) {
      expect(serialized).not.toContain(sensitive);
    }
    expect(serialized).not.toContain(BUCKET);
    expect(serialized).not.toContain('files/');
    const forbidden: string[] = [];
    collectForbiddenKeys(body, 'body', forbidden);
    expect(forbidden).toEqual([]);
  }

  it('已有本地文件（默认 LOCAL）在列表与详情中返回 storageType=LOCAL，字段与既有响应一致且不泄露内部路径', async () => {
    const { userId, cookie } = await setupUser('storage_type_local');
    const uploadedAt = new Date('2020-01-01T00:00:00.000Z');
    const storageKey = `files/ab/${randomUUID()}.pdf`;
    const file = await prisma.file.create({
      data: {
        originalName: '已有本地文件.pdf',
        storageKey,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: BigInt(12345),
        uploaderId: userId,
        uploaderUsername: 'storage_type_local',
        uploadedAt,
        createdAt: uploadedAt,
      },
    });

    const list = await request(app.getHttpServer()).get('/api/files').set('Cookie', cookie);
    expect(list.status).toBe(200);
    const listBody = list.body as {
      items: Array<Record<string, unknown>>;
      nextCursor: string | null;
      hasMore: boolean;
    };
    expect(listBody.hasMore).toBe(false);
    expect(listBody.nextCursor).toBeNull();
    expect(listBody.items).toHaveLength(1);
    const listItem = listBody.items[0];
    expectFileItemShape(listItem);
    expect(listItem).toEqual({
      id: file.id.toString(),
      originalName: '已有本地文件.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 12345,
      storageType: 'LOCAL',
      uploaderId: userId.toString(),
      uploaderUsername: 'storage_type_local',
      uploadedAt: uploadedAt.toISOString(),
      createdAt: uploadedAt.toISOString(),
    });
    expectNoInternalLeak(list.body, [storageKey]);

    const detail = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expectFileItemShape(detail.body as Record<string, unknown>);
    expect(detail.body).toEqual(listItem);
    expectNoInternalLeak(detail.body, [storageKey]);
  });

  it('新建 OSS 文件在 complete、列表与详情中返回 storageType=OSS 且结构一致，不泄露对象键/Bucket/uploadId', async () => {
    const { userId, cookie } = await setupUser('storage_type_oss');
    const sessionId = randomUUID();
    const objectKey = `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`;
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: '新建 OSS 文件.pdf',
        totalSize: BigInt(0),
        chunkSize: 4,
        totalChunks: 0,
        fileHash: EMPTY_SHA256,
        storageType: 'OSS',
        fileCrc64: '0',
        ossUploadId: OSS_UPLOAD_ID_MARKER,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    const localUploadedAt = new Date('2020-01-01T00:00:00.000Z');
    const localStorageKey = `files/cd/${randomUUID()}.txt`;
    const localFile = await prisma.file.create({
      data: {
        originalName: '混合列表本地文件.txt',
        storageKey: localStorageKey,
        extension: 'txt',
        category: FileCategory.OTHER,
        mimeType: 'text/plain',
        size: BigInt(5),
        uploaderId: userId,
        uploaderUsername: 'storage_type_oss',
        uploadedAt: localUploadedAt,
        createdAt: localUploadedAt,
      },
    });

    const complete = await request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
    expect(complete.status).toBe(200);
    const completeItem = complete.body as Record<string, unknown>;
    expectFileItemShape(completeItem);
    expect(completeItem).toMatchObject({
      originalName: '新建 OSS 文件.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'storage_type_oss',
    });
    expectNoInternalLeak(complete.body, [objectKey, OSS_UPLOAD_ID_MARKER]);

    const list = await request(app.getHttpServer()).get('/api/files').set('Cookie', cookie);
    expect(list.status).toBe(200);
    const listBody = list.body as {
      items: Array<Record<string, unknown>>;
      nextCursor: string | null;
      hasMore: boolean;
    };
    expect(listBody.items).toHaveLength(2);
    // 排序语义不变：uploaded_at DESC, id DESC；新建 OSS 文件在上，已有本地文件在下。
    expect(listBody.items.map((item) => item.id)).toEqual([
      completeItem.id,
      localFile.id.toString(),
    ]);
    expectFileItemShape(listBody.items[0]);
    expectFileItemShape(listBody.items[1]);
    expect(listBody.items[0]).toEqual(completeItem);
    expect(listBody.items[1]).toMatchObject({
      id: localFile.id.toString(),
      originalName: '混合列表本地文件.txt',
      storageType: 'LOCAL',
    });
    expectNoInternalLeak(list.body, [objectKey, OSS_UPLOAD_ID_MARKER, localStorageKey]);

    const detail = await request(app.getHttpServer())
      .get(`/api/files/${completeItem.id as string}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expectFileItemShape(detail.body as Record<string, unknown>);
    expect(detail.body).toEqual(completeItem);
    expectNoInternalLeak(detail.body, [objectKey, OSS_UPLOAD_ID_MARKER]);

    // 幂等 complete 返回同一 FileItem，storageType 保持一致
    const again = await request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
    expect(again.status).toBe(200);
    expectFileItemShape(again.body as Record<string, unknown>);
    expect(again.body).toEqual(completeItem);
    expectNoInternalLeak(again.body, [objectKey, OSS_UPLOAD_ID_MARKER]);
  });
});
