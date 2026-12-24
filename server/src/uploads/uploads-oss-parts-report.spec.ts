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
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { findLogFields } from '../test-utils/logs';
import { resetTestStorage } from '../test-utils/storage';
import type { OssPartReportResult, UploadSessionQueryResult } from './uploads.service';

const BUCKET = 'arkiv-parts-report-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tPartsReportPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'parts-report-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.partsReportTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'parts-report-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'parts-report-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.parts-report.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_TTL_MS = 7 * DAY_MS;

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

interface ErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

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

describe('PUT /api/uploads/:sessionId/parts/:index OSS 分片上报接口', () => {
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

  function partBody(size: number, seed = `chunk-${size}`) {
    const digest = md5(seed);
    return { size, checksum: digest, etag: `"${digest}"` };
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      totalSize?: number;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
      ossUploadId?: string | null;
      ossObjectKey?: string | null;
      fileName?: string;
    } = {},
  ): Promise<{
    sessionId: string;
    totalSize: number;
    chunkSize: number;
    totalChunks: number;
    expiresAt: Date;
    uploadId: string | null;
    objectKey: string | null;
  }> {
    const sessionId = randomUUID();
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey =
      options.ossObjectKey === undefined
        ? `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`
        : options.ossObjectKey;
    const uploadId =
      options.ossUploadId === undefined
        ? totalChunks > 0
          ? `report-upload-${randomUUID()}`
          : null
        : options.ossUploadId;
    const expiresAt = options.expiresAt ?? new Date(Date.now() + HOUR_MS);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: options.fileName ?? `分片上报-${sessionId.slice(0, 8)}.pdf`,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType: 'OSS',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: uploadId ? BUCKET : null,
        fileCrc64: '123456789',
        status: options.status ?? 'ACTIVE',
        expiresAt,
      },
    });
    return { sessionId, totalSize, chunkSize, totalChunks, expiresAt, uploadId, objectKey };
  }

  async function seedOssChunk(
    sessionId: string,
    chunkIndex: number,
    options: {
      chunkSize: number;
      checksum: string;
      etag?: string | null;
      storageKey?: string;
    },
  ): Promise<void> {
    await prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex,
        chunkSize: options.chunkSize,
        checksum: options.checksum,
        etag: options.etag === undefined ? options.checksum : options.etag,
        storageKey: options.storageKey ?? `oss-parts/${sessionId}/${chunkIndex}`,
      },
    });
  }

  function reportPart(
    cookie: string | undefined,
    sessionId: string,
    index: string | number,
    body?: unknown,
  ) {
    const req = request(app.getHttpServer()).put(`/api/uploads/${sessionId}/parts/${index}`);
    if (cookie) {
      req.set('Cookie', cookie);
    }
    if (body === undefined) {
      return req;
    }
    return req.send(body as object);
  }

  async function setUpdatedAt(sessionId: string, updatedAt: Date): Promise<void> {
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${updatedAt} WHERE id = ${sessionId}`;
  }

  it('正常上报：规范化写入分片记录、滑动续期并更新 updated_at，不调用 OSS/STS', async () => {
    const { userId, cookie } = await setupUser('report_normal');
    const session = await seedOssSession(userId, { totalSize: 10, chunkSize: 4 });
    expect(session.totalChunks).toBe(3);
    const oldUpdatedAt = new Date(Date.now() - 60_000);
    await prisma.uploadSession.update({
      where: { id: session.sessionId },
      data: { expiresAt: new Date(Date.now() + 60_000) },
    });
    await setUpdatedAt(session.sessionId, oldUpdatedAt);
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    const firstDigest = md5('report-part-0');
    const first = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: firstDigest.toUpperCase(),
      etag: `"${firstDigest.toUpperCase()}"`,
    });
    expect(first.status).toBe(200);
    const firstBody = first.body as OssPartReportResult;
    expect(firstBody).toEqual({
      chunkIndex: 0,
      size: 4,
      checksum: firstDigest,
      etag: firstDigest,
    });
    expect(Object.keys(first.body as Record<string, unknown>).sort()).toEqual([
      'checksum',
      'chunkIndex',
      'etag',
      'size',
    ]);
    const serializedFirst = JSON.stringify(first.body);
    expect(serializedFirst).not.toContain(session.objectKey ?? '');
    expect(serializedFirst).not.toContain(session.uploadId ?? '');
    expectNoCredentialLeaks(serializedFirst);

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sessionId: session.sessionId,
      chunkIndex: 0,
      chunkSize: 4,
      checksum: firstDigest,
      etag: firstDigest,
      storageKey: `oss-parts/${session.sessionId}/0`,
    });

    const after = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(after.status).toBe('ACTIVE');
    expect(after.storageType).toBe('OSS');
    expect(after.ossUploadId).toBe(session.uploadId);
    expect(after.ossObjectKey).toBe(session.objectKey);
    expect(after.expiresAt.getTime()).toBeGreaterThan(Date.now() + DEFAULT_TTL_MS - 60_000);
    expect(after.expiresAt.getTime()).toBeGreaterThan(session.expiresAt.getTime());
    expect(after.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime());
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());

    // 末片按剩余字节计算预期大小（10 = 4 + 4 + 2）
    const lastDigest = md5('report-part-2');
    const last = await reportPart(cookie, session.sessionId, 2, {
      size: 2,
      checksum: lastDigest,
      etag: lastDigest,
    });
    expect(last.status).toBe(200);
    expect(last.body).toEqual({
      chunkIndex: 2,
      size: 2,
      checksum: lastDigest,
      etag: lastDigest,
    });
    const finalRows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(finalRows.map((row) => row.chunkIndex)).toEqual([0, 2]);
    expect(finalRows[1]).toMatchObject({
      chunkIndex: 2,
      chunkSize: 2,
      checksum: lastDigest,
      etag: lastDigest,
      storageKey: `oss-parts/${session.sessionId}/2`,
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 分片上报完成');
    expectNoCredentialLeaks(logs);
    expect(logs).not.toContain('accessKeyId');
    expect(logs).not.toContain('securityToken');
    const reportLog = findLogFields(
      debugSpy,
      'OSS 分片上报完成',
      (fields) => fields.sessionId === session.sessionId && fields.chunkIndex === 0,
    );
    expect(reportLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      chunkIndex: 0,
      size: 4,
      operation: 'reportOssPart',
      outcome: 'success',
    });
    expect(typeof reportLog?.durationMs).toBe('number');
  });

  it('重复上报幂等：归一化后相同值成功且不重复；可补齐空 etag 并规范化历史值', async () => {
    const { userId, cookie } = await setupUser('report_idempotent');
    const session = await seedOssSession(userId, { totalSize: 4, chunkSize: 4 });
    const digest = md5('idempotent-part');

    const first = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digest,
      etag: `"${digest}"`,
    });
    expect(first.status).toBe(200);

    await prisma.uploadSession.update({
      where: { id: session.sessionId },
      data: { expiresAt: new Date(Date.now() + 60_000) },
    });
    const oldUpdatedAt = new Date(Date.now() - 60_000);
    await setUpdatedAt(session.sessionId, oldUpdatedAt);

    // 归一化后相同的重复上报（etag 大写带引号、checksum 大写）仍成功并滑动续期
    const repeat = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digest.toUpperCase(),
      etag: `"${digest.toUpperCase()}"`,
    });
    expect(repeat.status).toBe(200);
    expect(repeat.body).toEqual({ chunkIndex: 0, size: 4, checksum: digest, etag: digest });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(1);
    const row = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 0 } },
    });
    expect(row).toMatchObject({
      chunkSize: 4,
      checksum: digest,
      etag: digest,
      storageKey: `oss-parts/${session.sessionId}/0`,
    });
    const sessionAfter = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(sessionAfter.expiresAt.getTime()).toBeGreaterThan(Date.now() + DEFAULT_TTL_MS - 60_000);
    expect(sessionAfter.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime());

    // 已有记录 etag 为空、checksum 大写：上报相同 checksum 时补齐/规范化 etag
    const legacySession = await seedOssSession(userId, { totalSize: 4, chunkSize: 4 });
    await seedOssChunk(legacySession.sessionId, 0, {
      chunkSize: 4,
      checksum: digest.toUpperCase(),
      etag: null,
    });
    const backfill = await reportPart(cookie, legacySession.sessionId, 0, {
      size: 4,
      checksum: digest,
      etag: `"${digest.toUpperCase()}"`,
    });
    expect(backfill.status).toBe(200);
    expect(await prisma.uploadChunk.count({ where: { sessionId: legacySession.sessionId } })).toBe(
      1,
    );
    const legacyRow = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: legacySession.sessionId, chunkIndex: 0 } },
    });
    expect(legacyRow).toMatchObject({
      chunkSize: 4,
      checksum: digest,
      etag: digest,
      storageKey: `oss-parts/${legacySession.sessionId}/0`,
    });

    // 已有记录带引号大写 etag / 大写 checksum：归一化后相同也幂等成功并回写规范值
    const quotedSession = await seedOssSession(userId, { totalSize: 4, chunkSize: 4 });
    await seedOssChunk(quotedSession.sessionId, 0, {
      chunkSize: 4,
      checksum: digest.toUpperCase(),
      etag: `"${digest.toUpperCase()}"`,
    });
    const quoted = await reportPart(cookie, quotedSession.sessionId, 0, {
      size: 4,
      checksum: digest,
      etag: digest,
    });
    expect(quoted.status).toBe(200);
    expect(await prisma.uploadChunk.count({ where: { sessionId: quotedSession.sessionId } })).toBe(
      1,
    );
    const quotedRow = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: quotedSession.sessionId, chunkIndex: 0 } },
    });
    expect(quotedRow).toMatchObject({
      chunkSize: 4,
      checksum: digest,
      etag: digest,
      storageKey: `oss-parts/${quotedSession.sessionId}/0`,
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('冲突拒绝：同序号已有记录的 size/checksum/etag 不一致时返回 409 OSS_PART_INVALID 且不覆盖', async () => {
    const { userId, cookie } = await setupUser('report_conflict');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });

    const digestA = md5('conflict-a');
    const digestB = md5('conflict-b');
    const digestC = md5('conflict-c');
    const initial = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digestA,
      etag: digestA,
    });
    expect(initial.status).toBe(200);
    const originalRow = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 0 } },
    });

    await prisma.uploadSession.update({
      where: { id: session.sessionId },
      data: { expiresAt: new Date(Date.now() + 60_000) },
    });
    await setUpdatedAt(session.sessionId, new Date(Date.now() - 60_000));
    const sessionBeforeConflict = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    const checksumConflict = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digestB,
      etag: digestB,
    });
    expect(checksumConflict.status).toBe(409);
    expect(checksumConflict.body).toMatchObject({
      code: 'OSS_PART_INVALID',
      message: expect.stringContaining('不一致') as string,
    });
    expect(checksumConflict.body).not.toHaveProperty('chunkIndex');

    const etagConflict = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digestA,
      etag: `"${digestC}"`,
    });
    expect(etagConflict.status).toBe(409);
    expect(etagConflict.body).toMatchObject({ code: 'OSS_PART_INVALID' });

    // 已有记录 chunkSize 与预期不一致（模拟损坏记录）：合法上报仍应判定冲突而非覆盖
    await seedOssChunk(session.sessionId, 1, {
      chunkSize: 3,
      checksum: md5('legacy-size'),
      etag: md5('legacy-size'),
    });
    const legacyBefore = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
    });
    const sizeConflict = await reportPart(cookie, session.sessionId, 1, {
      size: 4,
      checksum: md5('size-conflict'),
      etag: md5('size-conflict'),
    });
    expect(sizeConflict.status).toBe(409);
    expect(sizeConflict.body).toMatchObject({ code: 'OSS_PART_INVALID' });

    const rowAfter = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 0 } },
    });
    expect(rowAfter).toEqual(originalRow);
    const legacyAfter = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
    });
    expect(legacyAfter).toEqual(legacyBefore);
    const sessionAfterConflict = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(sessionAfterConflict).toEqual(sessionBeforeConflict);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    // 冲突后仍可用原值幂等重报成功
    const retry = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: digestA,
      etag: digestA,
    });
    expect(retry.status).toBe(200);
  });

  it('索引非法：非数字/负数/小数/越界/0 字节会话返回 400 OSS_PART_INVALID 且无副作用', async () => {
    const { userId, cookie } = await setupUser('report_bad_index');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    for (const rawIndex of [
      'abc',
      '-1',
      '+1',
      '0.5',
      '1e1',
      '2',
      '999',
      '9999999999999999',
      '%20',
    ]) {
      const res = await reportPart(cookie, session.sessionId, rawIndex, partBody(4, 'bad-index'));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'OSS_PART_INVALID' });
      expect(JSON.stringify(res.body)).not.toContain(session.objectKey ?? '');
      expect(JSON.stringify(res.body)).not.toContain(session.uploadId ?? '');
    }

    const zeroByte = await seedOssSession(userId, { totalSize: 0, chunkSize: 4 });
    const zeroRes = await reportPart(cookie, zeroByte.sessionId, 0, partBody(0, 'zero-byte'));
    expect(zeroRes.status).toBe(400);
    expect(zeroRes.body).toMatchObject({ code: 'OSS_PART_INVALID' });

    expect(await prisma.uploadChunk.count()).toBe(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(before);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('请求体非法：size/checksum/etag 格式错误、未知字段、非对象均返回 400 OSS_PART_INVALID', async () => {
    const { userId, cookie } = await setupUser('report_bad_body');
    const session = await seedOssSession(userId, { totalSize: 10, chunkSize: 4 });
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    const digest = md5('valid-body-seed');
    const valid = { size: 4, checksum: digest, etag: `"${digest}"` };

    const invalidBodies: Array<[string, unknown]> = [
      ['空对象', {}],
      ['数组', []],
      ['null', null],
      ['未知字段', { ...valid, extra: 1 }],
      ['size 缺失', { checksum: digest, etag: `"${digest}"` }],
      ['size 字符串', { size: '4', checksum: digest, etag: `"${digest}"` }],
      ['size 小数', { size: 4.5, checksum: digest, etag: `"${digest}"` }],
      ['size 负数', { size: -1, checksum: digest, etag: `"${digest}"` }],
      ['size 偏小', { size: 3, checksum: digest, etag: `"${digest}"` }],
      ['size 偏大', { size: 5, checksum: digest, etag: `"${digest}"` }],
      ['size 为 null', { size: null, checksum: digest, etag: `"${digest}"` }],
      ['checksum 缺失', { size: 4, etag: `"${digest}"` }],
      ['checksum 空', { size: 4, checksum: '', etag: `"${digest}"` }],
      ['checksum 31 位', { size: 4, checksum: digest.slice(0, 31), etag: `"${digest}"` }],
      ['checksum 33 位', { size: 4, checksum: `${digest}0`, etag: `"${digest}"` }],
      ['checksum 非 hex', { size: 4, checksum: 'g'.repeat(32), etag: `"${digest}"` }],
      ['checksum 带引号', { size: 4, checksum: `"${digest}"`, etag: `"${digest}"` }],
      ['checksum 非字符串', { size: 4, checksum: 123, etag: `"${digest}"` }],
      ['etag 缺失', { size: 4, checksum: digest }],
      ['etag 空', { size: 4, checksum: digest, etag: '' }],
      ['etag 空引号', { size: 4, checksum: digest, etag: '""' }],
      ['etag 仅引号', { size: 4, checksum: digest, etag: '"' }],
      ['etag 非 hex', { size: 4, checksum: digest, etag: `"${'z'.repeat(32)}"` }],
      ['etag 31 位', { size: 4, checksum: digest, etag: `"${digest.slice(0, 31)}"` }],
      ['etag 33 位', { size: 4, checksum: digest, etag: `"${digest}0"` }],
      ['etag 弱格式', { size: 4, checksum: digest, etag: `W/"${digest}"` }],
      ['etag 非字符串', { size: 4, checksum: digest, etag: 123 }],
    ];

    for (const [label, body] of invalidBodies) {
      const res = await reportPart(cookie, session.sessionId, 0, body);
      expect({ label, status: res.status }).toEqual({ label, status: 400 });
      expect(res.body).toMatchObject({ code: 'OSS_PART_INVALID' });
      expect((res.body as ErrorBody).message).toEqual(expect.any(String));
    }

    const noBody = await reportPart(cookie, session.sessionId, 0);
    expect(noBody.status).toBe(400);
    expect(noBody.body).toMatchObject({ code: 'OSS_PART_INVALID' });

    // 末片预期大小按剩余字节计算：index 2 必须为 2 字节
    const wrongLastSize = await reportPart(cookie, session.sessionId, 2, {
      size: 4,
      checksum: digest,
      etag: `"${digest}"`,
    });
    expect(wrongLastSize.status).toBe(400);
    expect(wrongLastSize.body).toMatchObject({ code: 'OSS_PART_INVALID' });

    expect(await prisma.uploadChunk.count()).toBe(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(before);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('本地会话调用 parts 接口返回 409 STORAGE_TYPE_MISMATCH 且无副作用（存储模式切换不影响判断）', async () => {
    const { cookie } = await setupUser('report_local_mismatch');
    const content = Buffer.from('local-data');
    const init = await request(app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({
        fileName: '本地会话.bin',
        totalSize: content.length,
        fingerprint: sha256('local-report-fp'),
        fileHash: sha256(content),
      });
    expect(init.status).toBe(200);
    expect(init.body).toMatchObject({ storageType: 'LOCAL', totalChunks: 1 });
    const sessionId = (init.body as { sessionId: string }).sessionId;
    const before = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });

    const res = await reportPart(cookie, sessionId, 0, {
      size: content.length,
      checksum: md5(content),
      etag: `"${md5(content)}"`,
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });

    // 存储类型检查早于索引与 body 校验
    const badRequest = await reportPart(cookie, sessionId, 'abc', {});
    expect(badRequest.status).toBe(409);
    expect(badRequest.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });

    await prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: { key: STORAGE_MODE_SETTING_KEY, value: 'OSS' },
      update: { value: 'OSS' },
    });
    const afterModeSwitch = await reportPart(cookie, sessionId, 0, {
      size: content.length,
      checksum: md5(content),
      etag: `"${md5(content)}"`,
    });
    expect(afterModeSwitch.status).toBe(409);
    expect(afterModeSwitch.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });

    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    expect(await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      before,
    );
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('归属与认证：非本人/不存在 404，匿名 401，均不产生副作用', async () => {
    const owner = await setupUser('report_owner');
    const other = await setupUser('report_other');
    const session = await seedOssSession(owner.userId, { totalSize: 4, chunkSize: 4 });
    const before = await prisma.uploadSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    const body = partBody(4, 'auth-seed');

    const cross = await reportPart(other.cookie, session.sessionId, 0, body);
    expect(cross.status).toBe(404);
    expect(cross.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const missing = await reportPart(owner.cookie, '00000000-0000-4000-8000-000000000000', 0, body);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const invalidId = await reportPart(owner.cookie, 'not-a-session-id', 0, body);
    expect(invalidId.status).toBe(404);

    const anonymous = await reportPart(undefined, session.sessionId, 0, body);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(await prisma.uploadChunk.count()).toBe(0);
    expect(
      await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
    ).toEqual(before);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    const owned = await reportPart(owner.cookie, session.sessionId, 0, body);
    expect(owned.status).toBe(200);
  });

  it('状态拒绝：过期/EXPIRED/MERGING/COMPLETED/CANCELED/FAILED 均拒绝且无副作用', async () => {
    const { userId, cookie } = await setupUser('report_states');
    const body = partBody(4, 'state-seed');

    const scenarios: Array<{
      name: string;
      seed: { status?: SessionStatus; expiresAt?: Date };
      expectedStatus: number;
      expectedCode: string;
    }> = [
      {
        name: 'ACTIVE 已过期',
        seed: { status: 'ACTIVE', expiresAt: new Date(Date.now() - 1000) },
        expectedStatus: 410,
        expectedCode: 'SESSION_EXPIRED',
      },
      {
        name: 'EXPIRED',
        seed: { status: 'EXPIRED' },
        expectedStatus: 410,
        expectedCode: 'SESSION_EXPIRED',
      },
      {
        name: 'MERGING',
        seed: { status: 'MERGING' },
        expectedStatus: 409,
        expectedCode: 'UPLOAD_IN_PROGRESS',
      },
      {
        name: 'COMPLETED',
        seed: { status: 'COMPLETED' },
        expectedStatus: 409,
        expectedCode: 'CONFLICT',
      },
      {
        name: 'CANCELED',
        seed: { status: 'CANCELED' },
        expectedStatus: 409,
        expectedCode: 'CONFLICT',
      },
      { name: 'FAILED', seed: { status: 'FAILED' }, expectedStatus: 409, expectedCode: 'CONFLICT' },
    ];

    let canceledSessionId: string | undefined;
    for (const scenario of scenarios) {
      const session = await seedOssSession(userId, {
        totalSize: 4,
        chunkSize: 4,
        ...scenario.seed,
      });
      const before = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: session.sessionId },
      });
      const res = await reportPart(cookie, session.sessionId, 0, body);
      expect({ name: scenario.name, status: res.status }).toEqual({
        name: scenario.name,
        status: scenario.expectedStatus,
      });
      expect(res.body).toMatchObject({ code: scenario.expectedCode });
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
      expect(
        await prisma.uploadSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
      ).toEqual(before);
      if (scenario.name === 'CANCELED') {
        canceledSessionId = session.sessionId;
      }
    }

    // 状态检查早于索引/请求体校验
    const stateFirst = await reportPart(cookie, canceledSessionId as string, 'invalid', {});
    expect(stateFirst.status).toBe(409);
    expect(stateFirst.body).toMatchObject({ code: 'CONFLICT' });

    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('并发上报：相同值全部成功且仅一条记录；冲突值仅一个成功，其余 409，无脏数据', async () => {
    const { userId, cookie } = await setupUser('report_concurrent');
    const session = await seedOssSession(userId, { totalSize: 8, chunkSize: 4 });
    const digest = md5('concurrent-same');
    const sameBody = { size: 4, checksum: digest, etag: `"${digest}"` };

    const sameResponses = await Promise.all(
      Array.from({ length: 6 }, () => reportPart(cookie, session.sessionId, 0, sameBody)),
    );
    for (const res of sameResponses) {
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ chunkIndex: 0, size: 4, checksum: digest, etag: digest });
    }
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(1);
    const sameRow = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 0 } },
    });
    expect(sameRow).toMatchObject({
      chunkSize: 4,
      checksum: digest,
      etag: digest,
      storageKey: `oss-parts/${session.sessionId}/0`,
    });

    const digestA = md5('concurrent-a');
    const digestB = md5('concurrent-b');
    const [resA, resB] = await Promise.all([
      reportPart(cookie, session.sessionId, 1, {
        size: 4,
        checksum: digestA,
        etag: digestA,
      }),
      reportPart(cookie, session.sessionId, 1, {
        size: 4,
        checksum: digestB,
        etag: digestB,
      }),
    ]);
    expect([resA.status, resB.status].sort((left, right) => left - right)).toEqual([200, 409]);
    const conflictRes = resA.status === 409 ? resA : resB;
    expect(conflictRes.body).toMatchObject({ code: 'OSS_PART_INVALID' });
    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows.map((row) => row.chunkIndex)).toEqual([0, 1]);
    expect([digestA, digestB]).toContain(rows[1].checksum);
    expect(rows[1].etag).toBe(rows[1].checksum);
    expect(rows[1].storageKey).toBe(`oss-parts/${session.sessionId}/1`);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('与 3.4 对账衔接：损坏 DB 记录被清除后重新上报成功插入占位 storage_key，再次对账稳定', async () => {
    const { userId, cookie } = await setupUser('report_reconcile');
    const objectKey = `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`;
    const uploadId = 'report-upload-reconcile-1';
    const partDigest = md5('reconcile-part-0');
    ossFake.seedMultipartUpload({
      objectKey,
      uploadId,
      parts: [{ partNumber: 1, size: 4, etag: `"${partDigest}"` }],
    });
    const session = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      ossUploadId: uploadId,
      ossObjectKey: objectKey,
    });
    await seedOssChunk(session.sessionId, 0, {
      chunkSize: 4,
      checksum: md5('stale-db-record'),
      etag: md5('stale-db-record'),
    });

    const reconcileRes = await request(app.getHttpServer())
      .get(`/api/uploads/${session.sessionId}`)
      .set('Cookie', cookie);
    expect(reconcileRes.status).toBe(200);
    const reconciled = reconcileRes.body as UploadSessionQueryResult;
    expect(reconciled).toMatchObject({
      uploadedChunks: [],
      missingChunks: [0, 1],
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);

    const report = await reportPart(cookie, session.sessionId, 0, {
      size: 4,
      checksum: partDigest,
      etag: `"${partDigest.toUpperCase()}"`,
    });
    expect(report.status).toBe(200);
    expect(report.body).toEqual({
      chunkIndex: 0,
      size: 4,
      checksum: partDigest,
      etag: partDigest,
    });
    // 上报本身不访问 OSS/STS
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts']);
    expect(stsFake.calls).toHaveLength(0);
    const rows = await prisma.uploadChunk.findMany({ where: { sessionId: session.sessionId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      chunkIndex: 0,
      chunkSize: 4,
      checksum: partDigest,
      etag: partDigest,
      storageKey: `oss-parts/${session.sessionId}/0`,
    });

    const recheckRes = await request(app.getHttpServer())
      .get(`/api/uploads/${session.sessionId}`)
      .set('Cookie', cookie);
    expect(recheckRes.status).toBe(200);
    expect(recheckRes.body).toMatchObject({
      uploadedChunks: [0],
      missingChunks: [1],
    });
    const rowsAfterRecheck = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
    });
    expect(rowsAfterRecheck).toEqual(rows);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['listParts', 'listParts']);
  });
});
