import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { ErrorCode } from '../common/errors/error-codes';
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
import {
  computeStorageDeletionNextRetryAt,
  STORAGE_DELETION_RETRY_BASE_DELAY_MS,
  STORAGE_DELETION_RETRY_MAX_DELAY_MS,
  StorageDeletionTasksService,
} from './storage-deletion-tasks.service';

const BUCKET = 'arkiv-oss-delete-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tOssDeletePermanentKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'oss-delete-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.ossDeleteTempAccessKeyId';
const TEMP_ACCESS_KEY_SECRET = 'oss-delete-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'oss-delete-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.delete-test.example.com';
const UPLOAD_PREFIX = 'dev/';
const SECRET_MARKERS = [
  'LTAI5tOssDeleteLeakKeyId123456',
  'oss-delete-leak-secret-value',
  'oss-delete-leak-signature-value',
  'oss-delete-leak-security-token',
];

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

function buildObjectKey(): string {
  return `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`;
}

describe('待删除任务退避策略', () => {
  it('首次失败延迟 1 分钟，随后指数退避并有上限', () => {
    const now = new Date('2026-12-24T00:00:00.000Z');
    expect(computeStorageDeletionNextRetryAt(1, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_BASE_DELAY_MS,
    );
    expect(computeStorageDeletionNextRetryAt(2, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_BASE_DELAY_MS * 2,
    );
    expect(computeStorageDeletionNextRetryAt(3, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_BASE_DELAY_MS * 4,
    );
    expect(computeStorageDeletionNextRetryAt(100, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_MAX_DELAY_MS,
    );
    // 非正数/非法次数按首次失败处理
    expect(computeStorageDeletionNextRetryAt(0, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_BASE_DELAY_MS,
    );
    expect(computeStorageDeletionNextRetryAt(Number.NaN, now).getTime() - now.getTime()).toBe(
      STORAGE_DELETION_RETRY_BASE_DELAY_MS,
    );
    expect(computeStorageDeletionNextRetryAt(1, now)).not.toBe(now);
  });
});

describe('DELETE /api/files/:id：OSS 文件删除与待删除任务', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let deletionTasks: StorageDeletionTasksService;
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

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    app = await createApp({ ossFake, stsFake, appConfig: createAppConfig() });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    deletionTasks = app.get(StorageDeletionTasksService);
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

  async function setupUser(
    username: string,
    role: 'SUB_ADMIN' | 'SUPER_ADMIN' = 'SUB_ADMIN',
  ): Promise<{ id: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username, role });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { id: user.id, cookie };
  }

  async function seedOssFile(options: {
    originalName: string;
    objectKey?: string;
    content?: Buffer;
    uploader?: { id: bigint | null; username: string };
  }): Promise<{
    file: { id: bigint; storageKey: string };
    objectKey: string;
    content: Buffer;
  }> {
    const objectKey = options.objectKey ?? buildObjectKey();
    const content = options.content ?? Buffer.from(`oss-content:${options.originalName}`);
    ossFake.seedObject({ objectKey, content, contentType: 'application/pdf' });
    const file = await prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType: StorageType.OSS,
        storageKey: objectKey,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: BigInt(content.length),
        uploaderId: options.uploader?.id ?? null,
        uploaderUsername: options.uploader?.username ?? 'sub_deleter',
      },
      select: { id: true, storageKey: true },
    });
    return { file, objectKey, content };
  }

  function deleteObjectCalls() {
    return ossFake.calls.filter((call) => call.operation === 'deleteObject');
  }

  function findLog(spy: jest.SpyInstance, message: string): Record<string, unknown> | undefined {
    const calls = spy.mock.calls as unknown as Array<[Record<string, unknown>, unknown]>;
    return calls.find(([, msg]) => msg === message)?.[0];
  }

  function allSerializedLogs(): string {
    return [debugSpy, infoSpy, warnSpy, errorSpy]
      .flatMap((spy) => spy.mock.calls as unknown[][])
      .map((call) => JSON.stringify(call))
      .join('\n');
  }

  async function waitFor(
    condition: () => boolean | Promise<boolean>,
    message = '等待后台 OSS 删除处理超时',
    timeoutMs = 5_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (await condition()) return;
      if (Date.now() >= deadline) {
        throw new Error(message);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  it('删除 OSS 文件成功：DB/待办/对象清理正确，列表搜索与详情/预览/下载立即失效', async () => {
    const { cookie } = await setupUser('oss_deleter');
    const { file, objectKey } = await seedOssFile({
      originalName: '待删除OSS.pdf',
      uploader: { id: null, username: 'oss_deleter' },
    });
    const id = file.id.toString();
    const server = app.getHttpServer();

    expect((await request(server).get(`/api/files/${id}`).set('Cookie', cookie)).status).toBe(200);

    const removed = await request(server).delete(`/api/files/${id}`).set('Cookie', cookie);
    expect(removed.status).toBe(204);
    expect(await prisma.file.count()).toBe(0);

    await waitFor(
      async () =>
        !ossFake.hasObject(objectKey) &&
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 1 &&
        findLog(infoSpy, '文件删除完成') !== undefined,
      '等待后台删除 OSS 对象并清理任务超时',
    );
    expect(ossFake.hasObject(objectKey)).toBe(false);
    const calls = deleteObjectCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ operation: 'deleteObject', objectKey });

    const successLog = findLog(infoSpy, '文件删除完成');
    expect(successLog).toMatchObject({
      fileId: id,
      storageType: StorageType.OSS,
      objectKey,
      outcome: 'success',
      operation: 'deleteOssObject',
      trigger: 'file_delete',
    });
    expect(typeof successLog?.durationMs).toBe('number');

    expect((await request(server).get(`/api/files/${id}`).set('Cookie', cookie)).status).toBe(404);
    expect(
      (await request(server).get(`/api/files/${id}/content`).set('Cookie', cookie)).status,
    ).toBe(404);
    expect(
      (await request(server).get(`/api/files/${id}/download`).set('Cookie', cookie)).status,
    ).toBe(404);
    expect(
      (
        await request(server)
          .get(`/api/files/${id}/signed-url?purpose=download`)
          .set('Cookie', cookie)
      ).status,
    ).toBe(404);

    const list = await request(server).get('/api/files').set('Cookie', cookie);
    expect(list.body).toEqual({ items: [], nextCursor: null, hasMore: false });
    const search = await request(server)
      .get('/api/files')
      .query({ keyword: '待删除OSS' })
      .set('Cookie', cookie);
    expect((search.body as { items: unknown[] }).items).toEqual([]);
    const filtered = await request(server)
      .get('/api/files')
      .query({ storageType: 'OSS' })
      .set('Cookie', cookie);
    expect((filtered.body as { items: unknown[] }).items).toEqual([]);

    const again = await request(server).delete(`/api/files/${id}`).set('Cookie', cookie);
    expect(again.status).toBe(404);
    expect(again.body).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (await request(server).delete('/api/files/not-a-number').set('Cookie', cookie)).status,
    ).toBe(404);
    expect((await request(server).delete('/api/files/999999').set('Cookie', cookie)).status).toBe(
      404,
    );
    expect((await request(server).delete(`/api/files/${id}`)).status).toBe(401);
  });

  it('其他管理员可删除非本人上传的 OSS 文件', async () => {
    const owner = await setupUser('oss_owner');
    const { cookie: otherCookie } = await setupUser('oss_other_admin');
    const { file, objectKey } = await seedOssFile({
      originalName: '他人上传OSS.pdf',
      uploader: { id: owner.id, username: 'oss_owner' },
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', otherCookie);
    expect(res.status).toBe(204);
    expect(await prisma.file.count()).toBe(0);
    await waitFor(
      async () =>
        !ossFake.hasObject(objectKey) &&
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 1,
      '等待后台删除他人 OSS 对象完成超时',
    );
    expect(ossFake.hasObject(objectKey)).toBe(false);
  });

  it('DeleteObject 失败：接口仍 204，待办保留并记录脱敏错误/次数/退避，后续重试成功', async () => {
    const { cookie } = await setupUser('oss_fail_deleter');
    const { file, objectKey } = await seedOssFile({
      originalName: '删除失败OSS.pdf',
      uploader: { id: null, username: 'oss_fail_deleter' },
    });
    const id = file.id.toString();
    const server = app.getHttpServer();
    const failureMessage = [
      'ServiceUnavailable delete failed',
      `AccessKeyId=${SECRET_MARKERS[0]}`,
      `AccessKeySecret=${SECRET_MARKERS[1]}`,
      `Signature=${SECRET_MARKERS[2]}`,
      `SecurityToken=${SECRET_MARKERS[3]}`,
    ].join(' ');
    ossFake.failNext('deleteObject', {
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'delete-fail-request-001',
      message: failureMessage,
    });

    const beforeDelete = Date.now();
    const res = await request(server).delete(`/api/files/${id}`).set('Cookie', cookie);
    const afterDelete = Date.now();
    expect(res.status).toBe(204);

    // 数据库立即删除且访问立即失效；等待后台失败记录完成后对象仍在 OSS 等待重试
    await waitFor(async () => {
      const task = await prisma.storageDeletionTask.findFirst();
      return (
        task?.attempts === 1 &&
        deleteObjectCalls().length === 1 &&
        findLog(warnSpy, '删除 OSS 文件对象失败，已删除数据库记录，待删除任务将按策略重试') !==
          undefined
      );
    }, '等待后台 OSS 删除失败记录超时');
    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.hasObject(objectKey)).toBe(true);
    expect(deleteObjectCalls()).toHaveLength(1);
    expect((await request(server).get(`/api/files/${id}`).set('Cookie', cookie)).status).toBe(404);
    expect(
      (await request(server).get(`/api/files/${id}/content`).set('Cookie', cookie)).status,
    ).toBe(404);
    expect(
      (await request(server).get(`/api/files/${id}/download`).set('Cookie', cookie)).status,
    ).toBe(404);
    const list = await request(server).get('/api/files').set('Cookie', cookie);
    expect(list.body).toEqual({ items: [], nextCursor: null, hasMore: false });

    const tasks = await prisma.storageDeletionTask.findMany();
    expect(tasks).toHaveLength(1);
    const [task] = tasks;
    expect(task).toBeDefined();
    if (!task) throw new Error('缺少待删除任务');
    expect(task.storageType).toBe(StorageType.OSS);
    expect(task.storageKey).toBe(objectKey);
    expect(task.attempts).toBe(1);
    expect(task.lastError).toBeTruthy();
    expect(task.lastError?.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
    expect(task.lastError).toContain('ossCode=ServiceUnavailable');
    expect(task.lastError).toContain('requestId=delete-fail-request-001');
    expect(task.lastError?.length).toBeLessThanOrEqual(512);
    for (const marker of SECRET_MARKERS) {
      expect(task.lastError).not.toContain(marker);
    }
    expect(task.nextRetryAt).toBeInstanceOf(Date);
    expect(task.nextRetryAt?.getTime()).toBeGreaterThanOrEqual(
      beforeDelete + STORAGE_DELETION_RETRY_BASE_DELAY_MS,
    );
    expect(task.nextRetryAt?.getTime()).toBeGreaterThan(afterDelete);
    expect(task.createdAt).toBeInstanceOf(Date);
    expect(task.updatedAt).toBeInstanceOf(Date);
    expect(task.updatedAt.getTime()).toBeGreaterThanOrEqual(task.createdAt.getTime());
    expect(task.nextRetryAt?.getTime()).toBeGreaterThan(task.updatedAt.getTime());

    const failureLog = findLog(
      warnSpy,
      '删除 OSS 文件对象失败，已删除数据库记录，待删除任务将按策略重试',
    );
    expect(failureLog).toMatchObject({
      fileId: id,
      storageType: StorageType.OSS,
      objectKey,
      taskId: task.id.toString(),
      outcome: 'failure',
      code: ErrorCode.OSS_DELETE_FAILED,
      attempts: 1,
      ossCode: 'ServiceUnavailable',
      requestId: 'delete-fail-request-001',
      retryable: true,
    });
    expect(typeof failureLog?.err).toBe('string');
    expect((failureLog?.err as string).startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
    expect(failureLog?.nextRetryAt).toBe(task.nextRetryAt?.toISOString());
    const serializedLogs = allSerializedLogs();
    for (const marker of SECRET_MARKERS) {
      expect(serializedLogs).not.toContain(marker);
    }
    expect(serializedLogs).not.toContain('LTAI');
    expect(serializedLogs).not.toContain('STS.');

    // 后续重试（供 8.2 清理任务复用）：成功删除对象并移除待办任务
    expect(await deletionTasks.retryDeletionTask(task.id)).toBe('deleted');
    expect(ossFake.hasObject(objectKey)).toBe(false);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(await deletionTasks.retryDeletionTask(task.id)).toBe('skipped');
    expect(deleteObjectCalls()).toHaveLength(2);
  });

  it('重试失败递增 attempts 并按指数退避更新 next_retry_at，成功后移除任务', async () => {
    const { cookie } = await setupUser('oss_retry_deleter');
    const { file, objectKey } = await seedOssFile({
      originalName: '重试失败OSS.pdf',
      uploader: { id: null, username: 'oss_retry_deleter' },
    });
    ossFake.setFailure('deleteObject', {
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'retry-fail-001',
      message: 'ServiceUnavailable retry failure',
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(204);
    await waitFor(
      async () => (await prisma.storageDeletionTask.findFirst())?.attempts === 1,
      '等待后台首次删除失败记录超时',
    );
    const firstTask = await prisma.storageDeletionTask.findFirst();
    expect(firstTask).not.toBeNull();
    if (!firstTask) throw new Error('缺少待删除任务');
    expect(firstTask.attempts).toBe(1);

    const fixedNow = new Date('2026-12-25T00:00:00.000Z');
    const retryResult = await deletionTasks.retryDeletionTask(firstTask.id, { now: fixedNow });
    expect(retryResult).toBe('failed');

    const retriedTask = await prisma.storageDeletionTask.findUnique({
      where: { id: firstTask.id },
    });
    expect(retriedTask).not.toBeNull();
    if (!retriedTask) throw new Error('重试后待删除任务丢失');
    expect(retriedTask.attempts).toBe(2);
    expect(retriedTask.lastError?.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
    expect(retriedTask.nextRetryAt?.getTime()).toBe(
      fixedNow.getTime() + STORAGE_DELETION_RETRY_BASE_DELAY_MS * 2,
    );
    expect(retriedTask.updatedAt.getTime()).toBeGreaterThanOrEqual(firstTask.updatedAt.getTime());
    expect(ossFake.hasObject(objectKey)).toBe(true);

    const retryWarnLog = findLog(warnSpy, '待删除 OSS 文件任务清理失败，将按退避策略重试');
    expect(retryWarnLog).toMatchObject({
      storageType: StorageType.OSS,
      objectKey,
      taskId: firstTask.id.toString(),
      attempts: 2,
      outcome: 'failure',
      code: ErrorCode.OSS_DELETE_FAILED,
      trigger: 'cleanup_retry',
    });
    expect(retryWarnLog?.nextRetryAt).toBe(retriedTask.nextRetryAt?.toISOString());

    ossFake.clearFailures();
    expect(await deletionTasks.retryDeletionTask(firstTask.id)).toBe('deleted');
    expect(ossFake.hasObject(objectKey)).toBe(false);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(findLog(infoSpy, '待删除 OSS 文件任务清理完成')).toMatchObject({
      storageType: StorageType.OSS,
      objectKey,
      taskId: firstTask.id.toString(),
      outcome: 'success',
      trigger: 'cleanup_retry',
    });
  });

  it('对象已不存在视为删除成功并清理待办任务（含 OSS 返回 NoSuchKey）', async () => {
    const { cookie } = await setupUser('oss_missing_deleter');
    const server = app.getHttpServer();

    // 对象本来就不存在于 OSS：DeleteObject 幂等成功
    const first = await prisma.file.create({
      data: {
        originalName: '对象缺失OSS.pdf',
        storageType: StorageType.OSS,
        storageKey: buildObjectKey(),
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: 0n,
        uploaderUsername: 'oss_missing_deleter',
      },
    });
    const firstRes = await request(server)
      .delete(`/api/files/${first.id.toString()}`)
      .set('Cookie', cookie);
    expect(firstRes.status).toBe(204);
    expect(await prisma.file.count()).toBe(0);
    await waitFor(
      async () =>
        (await prisma.storageDeletionTask.count()) === 0 && deleteObjectCalls().length === 1,
      '等待对象缺失场景后台清理待办超时',
    );
    expect(deleteObjectCalls()).toHaveLength(1);

    // 客户端抛出 NoSuchKey/OSS_OBJECT_NOT_FOUND 时同样按幂等成功处理并清理任务
    const { file: second, objectKey: secondKey } = await seedOssFile({
      originalName: 'NoSuchKeyOSS.pdf',
      uploader: { id: null, username: 'oss_missing_deleter' },
    });
    ossFake.failNext('deleteObject', {
      code: 'NoSuchKey',
      status: 404,
      requestId: 'no-such-key-001',
      message: 'NoSuchKey: The specified key does not exist.',
    });
    const secondRes = await request(server)
      .delete(`/api/files/${second.id.toString()}`)
      .set('Cookie', cookie);
    expect(secondRes.status).toBe(204);
    expect(await prisma.file.count()).toBe(0);
    await waitFor(
      async () =>
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 2 &&
        (infoSpy.mock.calls as unknown as Array<[Record<string, unknown>, unknown]>).some(
          ([fields, msg]) => msg === '文件删除完成' && fields.objectKey === secondKey,
        ),
      '等待 NoSuchKey 场景后台清理待办超时',
    );
    expect(ossFake.hasObject(secondKey)).toBe(true);
    const noSuchKeyLog = (
      infoSpy.mock.calls as unknown as Array<[Record<string, unknown>, unknown]>
    ).find(([fields, msg]) => msg === '文件删除完成' && fields.objectKey === secondKey)?.[0];
    expect(noSuchKeyLog?.ossCode).toBe('NoSuchKey');
  });

  it('仅删除数据库记录对应的精确对象键，不影响其他 OSS 会话/文件对象', async () => {
    const { cookie } = await setupUser('oss_isolate_deleter');
    const target = await seedOssFile({
      originalName: '目标OSS.pdf',
      uploader: { id: null, username: 'oss_isolate_deleter' },
    });
    const other = await seedOssFile({
      originalName: '其他OSS.pdf',
      uploader: { id: null, username: 'oss_isolate_deleter' },
    });
    const orphanObjectKey = buildObjectKey();
    ossFake.seedObject({ objectKey: orphanObjectKey, content: Buffer.from('orphan') });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${target.file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(await prisma.file.count()).toBe(1);

    await waitFor(
      async () =>
        !ossFake.hasObject(target.objectKey) &&
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 1,
      '等待后台精确删除目标对象超时',
    );
    expect(ossFake.hasObject(target.objectKey)).toBe(false);
    expect(ossFake.hasObject(other.objectKey)).toBe(true);
    expect(ossFake.hasObject(orphanObjectKey)).toBe(true);
    expect(deleteObjectCalls().map((call) => call.objectKey)).toEqual([target.objectKey]);
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.file.findUnique({ where: { id: other.file.id } })).not.toBeNull();
    expect(await prisma.storageDeletionTask.count()).toBe(0);
  });

  it('同对象键已有待办任务时通过唯一约束复用任务行（不报 500），失败后累计次数并更新新错误', async () => {
    const { cookie } = await setupUser('oss_duplicate_deleter');
    const { file, objectKey } = await seedOssFile({
      originalName: '重复入队OSS.pdf',
      uploader: { id: null, username: 'oss_duplicate_deleter' },
    });
    const oldTime = new Date('2026-01-01T00:00:00.000Z');
    const existing = await prisma.storageDeletionTask.create({
      data: {
        storageType: StorageType.OSS,
        storageKey: objectKey,
        attempts: 3,
        lastError: 'OLD_DELETE_FAILED',
        nextRetryAt: new Date('2026-01-02T00:00:00.000Z'),
        createdAt: oldTime,
        updatedAt: oldTime,
      },
    });
    ossFake.failNext('deleteObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'duplicate-access-denied',
      message: 'AccessDenied: denied',
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(204);
    await waitFor(
      async () => (await prisma.storageDeletionTask.findFirst())?.attempts === 4,
      '等待复用待办任务的后台失败记录超时',
    );

    const tasks = await prisma.storageDeletionTask.findMany();
    expect(tasks).toHaveLength(1);
    const [task] = tasks;
    expect(task).toBeDefined();
    if (!task) throw new Error('缺少待删除任务');
    expect(task.id).toBe(existing.id);
    expect(task.storageKey).toBe(objectKey);
    expect(task.attempts).toBe(4);
    expect(task.lastError?.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
    expect(task.lastError).not.toBe('OLD_DELETE_FAILED');
    expect(task.createdAt.getTime()).toBe(oldTime.getTime());
    expect(task.updatedAt.getTime()).toBeGreaterThan(oldTime.getTime());
    expect(task.nextRetryAt?.getTime()).toBeGreaterThan(oldTime.getTime());
    expect(ossFake.hasObject(objectKey)).toBe(true);
  });

  it('同对象键已有待办任务时删除成功会清理唯一任务行', async () => {
    const { cookie } = await setupUser('oss_duplicate_success');
    const { file, objectKey } = await seedOssFile({
      originalName: '重复入队成功OSS.pdf',
      uploader: { id: null, username: 'oss_duplicate_success' },
    });
    await prisma.storageDeletionTask.create({
      data: {
        storageType: StorageType.OSS,
        storageKey: objectKey,
        attempts: 2,
        lastError: 'OLD_DELETE_FAILED',
        nextRetryAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(204);
    await waitFor(
      async () =>
        !ossFake.hasObject(objectKey) &&
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 1,
      '等待复用待办任务的后台删除成功超时',
    );
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(ossFake.hasObject(objectKey)).toBe(false);
    expect(deleteObjectCalls().map((call) => call.objectKey)).toEqual([objectKey]);
  });

  it('并发删除同一 OSS 文件只有一个 204 其余 404，仅删除一次对象与任务', async () => {
    const { cookie } = await setupUser('oss_concurrent_deleter');
    const { file, objectKey } = await seedOssFile({
      originalName: '并发删除OSS.pdf',
      uploader: { id: null, username: 'oss_concurrent_deleter' },
    });
    const server = app.getHttpServer();
    const id = file.id.toString();

    const [first, second] = await Promise.all([
      request(server).delete(`/api/files/${id}`).set('Cookie', cookie),
      request(server).delete(`/api/files/${id}`).set('Cookie', cookie),
    ]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([204, 404]);
    expect(await prisma.file.count()).toBe(0);
    await waitFor(
      async () =>
        !ossFake.hasObject(objectKey) &&
        (await prisma.storageDeletionTask.count()) === 0 &&
        deleteObjectCalls().length === 1,
      '等待并发删除后台清理超时',
    );
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(ossFake.hasObject(objectKey)).toBe(false);
    expect(deleteObjectCalls()).toHaveLength(1);
  });

  it('并发删除且 DeleteObject 失败：仅一个 204 其余 404，只保留一条待办任务', async () => {
    const { cookie } = await setupUser('oss_concurrent_fail');
    const { file, objectKey } = await seedOssFile({
      originalName: '并发失败OSS.pdf',
      uploader: { id: null, username: 'oss_concurrent_fail' },
    });
    ossFake.failNext('deleteObject', {
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'concurrent-fail-001',
    });
    const server = app.getHttpServer();
    const id = file.id.toString();

    const [first, second] = await Promise.all([
      request(server).delete(`/api/files/${id}`).set('Cookie', cookie),
      request(server).delete(`/api/files/${id}`).set('Cookie', cookie),
    ]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([204, 404]);
    expect(await prisma.file.count()).toBe(0);
    await waitFor(
      async () =>
        (await prisma.storageDeletionTask.findFirst())?.attempts === 1 &&
        deleteObjectCalls().length === 1,
      '等待并发删除后台失败记录超时',
    );
    const tasks = await prisma.storageDeletionTask.findMany();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      storageType: StorageType.OSS,
      storageKey: objectKey,
      attempts: 1,
    });
    expect(ossFake.hasObject(objectKey)).toBe(true);
    expect(deleteObjectCalls()).toHaveLength(1);
  });

  it('DeleteObject 慢响应不阻塞删除接口：立即 204，后台完成后清理对象与待办', async () => {
    const { cookie } = await setupUser('oss_slow_success');
    const { file, objectKey } = await seedOssFile({
      originalName: '慢响应OSS.pdf',
      uploader: { id: null, username: 'oss_slow_success' },
    });
    const originalDeleteObject = ossFake.deleteObject.bind(ossFake);
    let releaseDelete!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const deleteSpy = jest.spyOn(ossFake, 'deleteObject').mockImplementation(async (input) => {
      await gate;
      return originalDeleteObject(input);
    });

    try {
      const startedAt = Date.now();
      const res = await request(app.getHttpServer())
        .delete(`/api/files/${file.id.toString()}`)
        .set('Cookie', cookie);
      const elapsed = Date.now() - startedAt;
      expect(res.status).toBe(204);
      expect(elapsed).toBeLessThan(1000);

      // 数据库记录立即删除；后台 DeleteObject 尚未完成时待办任务保留、对象仍在
      expect(await prisma.file.count()).toBe(0);
      const pendingTask = await prisma.storageDeletionTask.findFirst();
      expect(pendingTask).not.toBeNull();
      expect(pendingTask?.storageKey).toBe(objectKey);
      expect(pendingTask?.attempts).toBe(0);
      expect(ossFake.hasObject(objectKey)).toBe(true);
      expect(deleteObjectCalls()).toHaveLength(0);

      releaseDelete();
      await waitFor(
        async () =>
          !ossFake.hasObject(objectKey) &&
          (await prisma.storageDeletionTask.count()) === 0 &&
          deleteObjectCalls().length === 1 &&
          findLog(infoSpy, '文件删除完成') !== undefined,
        '等待慢响应后台删除完成超时',
      );
      expect(ossFake.hasObject(objectKey)).toBe(false);
      expect(await prisma.storageDeletionTask.count()).toBe(0);
      expect(findLog(infoSpy, '文件删除完成')).toMatchObject({
        fileId: file.id.toString(),
        storageType: StorageType.OSS,
        objectKey,
        outcome: 'success',
        trigger: 'file_delete',
      });
    } finally {
      releaseDelete();
      deleteSpy.mockRestore();
    }
  });

  it('DeleteObject 慢超时失败不阻塞删除接口：立即 204，后台失败保留待办并可重试', async () => {
    const { cookie } = await setupUser('oss_slow_timeout');
    const { file, objectKey } = await seedOssFile({
      originalName: '慢超时OSS.pdf',
      uploader: { id: null, username: 'oss_slow_timeout' },
    });
    const SLOW_DELETE_DELAY_MS = 1_100;
    ossFake.failNext('deleteObject', {
      kind: 'timeout',
      message: 'Request timed out after 30000ms',
    });
    const originalDeleteObject = ossFake.deleteObject.bind(ossFake);
    const deleteSpy = jest.spyOn(ossFake, 'deleteObject').mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_DELETE_DELAY_MS));
      return originalDeleteObject(input);
    });

    try {
      const startedAt = Date.now();
      const res = await request(app.getHttpServer())
        .delete(`/api/files/${file.id.toString()}`)
        .set('Cookie', cookie);
      const elapsed = Date.now() - startedAt;
      expect(res.status).toBe(204);
      expect(elapsed).toBeLessThan(1000);
      expect(await prisma.file.count()).toBe(0);
      expect(ossFake.hasObject(objectKey)).toBe(true);

      await waitFor(async () => {
        const task = await prisma.storageDeletionTask.findFirst();
        return (
          task?.attempts === 1 &&
          findLog(warnSpy, '删除 OSS 文件对象失败，已删除数据库记录，待删除任务将按策略重试') !==
            undefined
        );
      }, '等待慢超时后台失败记录超时');

      const task = await prisma.storageDeletionTask.findFirst();
      expect(task).not.toBeNull();
      if (!task) throw new Error('缺少待删除任务');
      expect(task.storageType).toBe(StorageType.OSS);
      expect(task.storageKey).toBe(objectKey);
      expect(task.attempts).toBe(1);
      expect(task.lastError?.startsWith(`${ErrorCode.OSS_DELETE_FAILED}: `)).toBe(true);
      expect(task.nextRetryAt).toBeInstanceOf(Date);
      expect(task.nextRetryAt?.getTime()).toBeGreaterThan(Date.now());
      expect(ossFake.hasObject(objectKey)).toBe(true);
      expect(deleteObjectCalls()).toHaveLength(1);
      expect(
        findLog(warnSpy, '删除 OSS 文件对象失败，已删除数据库记录，待删除任务将按策略重试'),
      ).toMatchObject({
        fileId: file.id.toString(),
        storageType: StorageType.OSS,
        objectKey,
        taskId: task.id.toString(),
        attempts: 1,
        retryable: true,
        outcome: 'failure',
        code: ErrorCode.OSS_DELETE_FAILED,
      });

      // 后续重试成功删除对象并清理待办任务
      expect(await deletionTasks.retryDeletionTask(task.id)).toBe('deleted');
      expect(ossFake.hasObject(objectKey)).toBe(false);
      expect(await prisma.storageDeletionTask.count()).toBe(0);
    } finally {
      deleteSpy.mockRestore();
    }
  });

  it('后台删除尝试异常仍返回 204、不产生未处理 rejection，脱敏日志并保留待办待清理', async () => {
    const { cookie } = await setupUser('oss_background_error');
    const { file, objectKey } = await seedOssFile({
      originalName: '后台异常OSS.pdf',
      uploader: { id: null, username: 'oss_background_error' },
    });
    const backgroundError = new Error(
      [
        'background cleanup failed',
        `AccessKeyId=${SECRET_MARKERS[0]}`,
        `AccessKeySecret=${SECRET_MARKERS[1]}`,
        `Signature=${SECRET_MARKERS[2]}`,
      ].join(' '),
    );
    const retrySpy = jest
      .spyOn(deletionTasks, 'retryDeletionTask')
      .mockRejectedValueOnce(backgroundError);
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      const res = await request(app.getHttpServer())
        .delete(`/api/files/${file.id.toString()}`)
        .set('Cookie', cookie);
      expect(res.status).toBe(204);
      expect(await prisma.file.count()).toBe(0);

      await waitFor(
        () =>
          findLog(warnSpy, 'OSS 文件删除后处理异常，待删除任务已持久化，将由清理任务重试') !==
          undefined,
        '等待后台异常日志超时',
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandledRejections).toEqual([]);

      const errorLog = findLog(
        warnSpy,
        'OSS 文件删除后处理异常，待删除任务已持久化，将由清理任务重试',
      );
      expect(errorLog).toMatchObject({
        fileId: file.id.toString(),
        storageType: StorageType.OSS,
        objectKey,
        outcome: 'failure',
      });
      expect(typeof errorLog?.err).toBe('string');
      for (const marker of SECRET_MARKERS) {
        expect(errorLog?.err).not.toContain(marker);
        expect(JSON.stringify(errorLog)).not.toContain(marker);
      }
      expect(JSON.stringify(errorLog)).not.toContain('LTAI');
      expect(JSON.stringify(errorLog)).not.toContain('STS.');

      const task = await prisma.storageDeletionTask.findFirst();
      expect(task).not.toBeNull();
      if (!task) throw new Error('缺少待删除任务');
      expect(task.storageType).toBe(StorageType.OSS);
      expect(task.storageKey).toBe(objectKey);
      expect(task.attempts).toBe(0);
      expect(task.nextRetryAt).toBeNull();
      expect(ossFake.hasObject(objectKey)).toBe(true);

      retrySpy.mockRestore();
      expect(await deletionTasks.retryDeletionTask(task.id)).toBe('deleted');
      expect(ossFake.hasObject(objectKey)).toBe(false);
      expect(await prisma.storageDeletionTask.count()).toBe(0);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      retrySpy.mockRestore();
    }
  });

  it('本地文件删除逻辑保持不变：不创建待办任务、不调用 OSS', async () => {
    const { cookie } = await setupUser('local_regression_deleter');
    const temp = await storage.writeTempMerge(
      randomUUID(),
      Readable.from([Buffer.from('local-delete-content')]),
    );
    const storageKey = await storage.commitTempToFinal(temp.storageKey, 'pdf');
    const file = await prisma.file.create({
      data: {
        originalName: '本地删除回归.pdf',
        storageType: StorageType.LOCAL,
        storageKey,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: BigInt('local-delete-content'.length),
        uploaderUsername: 'local_regression_deleter',
      },
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(await prisma.file.count()).toBe(0);
    expect(await prisma.storageDeletionTask.count()).toBe(0);
    expect(await storage.statFile(storageKey)).toBeNull();
    expect(deleteObjectCalls()).toHaveLength(0);
  });
});
