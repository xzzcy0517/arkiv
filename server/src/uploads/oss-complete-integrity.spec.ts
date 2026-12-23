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
import { calculateTotalChunks, getExpectedChunkSize } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT, type OssUploadPart } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakeFailure } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

const BUCKET = 'arkiv-complete-integrity-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCompleteIntegrityPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'complete-integrity-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.completeIntegrityTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'complete-integrity-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'complete-integrity-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.complete-integrity.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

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
  details?: {
    reason?: string;
    storageType?: string;
    retryable?: boolean;
    ossCode?: string;
    requestId?: string;
    missingChunks?: number[];
    unexpectedPartNumbers?: number[];
    [key: string]: unknown;
  };
}

interface SeededOssSession {
  sessionId: string;
  userId: bigint;
  objectKey: string;
  uploadId: string | null;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
}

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

describe('POST /api/uploads/:sessionId/complete OSS 合并前分片完整性核对', () => {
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
        hashCrc64Ecma: content.length === 0 ? '0' : '123456789',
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

  afterEach(() => {
    // 对账/完成/0 字节全流程不调用 GetObject、不使用浏览器 STS 凭证，所有日志保持脱敏。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function makeObjectKey(sessionId: string): string {
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.pdf`;
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
      uploadId?: string | null;
      objectKey?: string;
    } = {},
  ): Promise<SeededOssSession> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '完整性核对.pdf';
    const totalSize = options.totalSize ?? 8;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey =
      options.objectKey === undefined ? makeObjectKey(sessionId) : options.objectKey;
    const uploadId =
      options.uploadId === undefined
        ? totalChunks > 0
          ? `integrity-upload-${randomUUID()}`
          : null
        : options.uploadId;
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`fingerprint:${sessionId}`),
        originalName: fileName,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`file:${sessionId}`),
        storageType: 'OSS',
        fileCrc64: '123456789',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: uploadId && objectKey ? BUCKET : null,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, userId, objectKey, uploadId, totalSize, chunkSize, totalChunks };
  }

  async function seedChunkRecord(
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

  function expectedSize(session: SeededOssSession, chunkIndex: number): number {
    return getExpectedChunkSize(
      chunkIndex,
      session.totalChunks,
      session.totalSize,
      session.chunkSize,
    );
  }

  function buildValidPart(
    session: SeededOssSession,
    chunkIndex: number,
    options: { size?: number; etag?: string; etagSeed?: string } = {},
  ): OssUploadPart {
    return {
      partNumber: chunkIndex + 1,
      size: options.size ?? expectedSize(session, chunkIndex),
      etag:
        options.etag ??
        `"${md5(options.etagSeed ?? `integrity-part-${session.sessionId}-${chunkIndex}`)}"`,
    };
  }

  async function seedCompleteSession(
    userId: bigint,
    options: { totalSize?: number; chunkSize?: number; fileName?: string } = {},
  ): Promise<{ session: SeededOssSession; parts: OssUploadPart[] }> {
    const session = await seedOssSession(userId, options);
    const parts: OssUploadPart[] = [];
    for (let chunkIndex = 0; chunkIndex < session.totalChunks; chunkIndex += 1) {
      const part = buildValidPart(session, chunkIndex);
      const etag = part.etag.replace(/^"|"$/g, '').toLowerCase();
      parts.push(part);
      await seedChunkRecord(session.sessionId, chunkIndex, {
        chunkSize: part.size,
        checksum: etag,
        etag,
      });
    }
    ossFake.seedMultipartUpload({
      objectKey: session.objectKey,
      uploadId: session.uploadId as string,
      contentType: 'application/pdf',
      parts,
      hashCrc64Ecma: '123456789',
    });
    return { session, parts };
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  function reportPartRequest(
    cookie: string,
    sessionId: string,
    index: number,
    body: { size: number; checksum: string; etag: string },
  ) {
    return request(app.getHttpServer())
      .put(`/api/uploads/${sessionId}/parts/${index}`)
      .set('Cookie', cookie)
      .send(body);
  }

  function ossOperations(): string[] {
    return ossFake.calls.map((call) => call.operation);
  }

  function expectNoCompleteCall(): void {
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(0);
  }

  function expectNoInternalLeak(body: unknown, session: SeededOssSession): void {
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(session.objectKey);
    if (session.uploadId) {
      expect(serialized).not.toContain(session.uploadId);
    }
    expect(serialized).not.toContain(BUCKET);
  }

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

  async function getSessionRow(sessionId: string) {
    return prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
  }

  async function getChunkIndexes(sessionId: string): Promise<number[]> {
    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    return rows.map((row) => row.chunkIndex);
  }

  it('完整多分片（含末片余数）核对通过后执行 Complete、最终校验并落库，重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('integrity_ok');
    // 10 字节 / 4 字节分片 => 3 片（4,4,2），覆盖末片预期大小校验。
    const { session, parts: listedParts } = await seedCompleteSession(userId, {
      totalSize: 10,
      chunkSize: 4,
    });
    // 归一化：DB 中大小写/引号不同的记录经对账规范化后仍应视为一致。
    const chunkOne = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
    });
    await prisma.uploadChunk.update({
      where: { id: chunkOne.id },
      data: {
        checksum: chunkOne.checksum.toUpperCase(),
        etag: `"${chunkOne.checksum.toUpperCase()}"`,
      },
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: '完整性核对.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 10,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'integrity_ok',
    });
    expectNoInternalLeak(body, session);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(row.ossObjectKey).toBe(session.objectKey);
    const files = await prisma.file.findMany();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      storageType: 'OSS',
      storageKey: session.objectKey,
      mimeType: 'application/pdf',
      size: BigInt(10),
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    const listCall = ossFake.calls[0];
    expect(listCall).toMatchObject({
      operation: 'listParts',
      objectKey: session.objectKey,
      uploadId: session.uploadId,
    });
    const completeCall = ossFake.calls[1];
    expect(completeCall).toMatchObject({
      operation: 'completeMultipartUpload',
      objectKey: session.objectKey,
      uploadId: session.uploadId,
    });
    expect(
      (completeCall.input as { parts: Array<{ partNumber: number; etag: string }> }).parts,
    ).toEqual(listedParts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })));
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(stsFake.calls).toHaveLength(0);

    // 重复 complete 幂等返回同一文件，不再访问 OSS 或重复合并。
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect((retry.body as { id: string }).id).toBe((body as { id: string }).id);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);

    const logs = serializedLogs();
    expect(logs).toContain('OSS 合并前分片完整性核对通过');
    expect(logs).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(logs).not.toContain(TEMP_ACCESS_KEY_SECRET);
  });

  it('缺片返回 409 UPLOAD_INCOMPLETE + missingChunks（0 起始），补齐并重新上报后可再次核对', async () => {
    const { userId, cookie } = await setupUser('integrity_missing');
    const session = await seedOssSession(userId, { totalSize: 10, chunkSize: 4 });
    // 缺 index 1：OSS 仅存在 part 1（4 字节）与 part 3（2 字节）；DB 仍有旧记录。
    const partOne = buildValidPart(session, 0);
    const partThree = buildValidPart(session, 2);
    ossFake.seedMultipartUpload({
      objectKey: session.objectKey,
      uploadId: session.uploadId as string,
      contentType: 'application/pdf',
      parts: [partOne, partThree],
      hashCrc64Ecma: '123456789',
    });
    const etagOf = (part: OssUploadPart): string => part.etag.replace(/^"|"$/g, '').toLowerCase();
    await seedChunkRecord(session.sessionId, 0, {
      chunkSize: expectedSize(session, 0),
      checksum: etagOf(partOne),
    });
    await seedChunkRecord(session.sessionId, 1, {
      chunkSize: expectedSize(session, 1),
      checksum: md5('stale-missing-part-1'),
    });
    await seedChunkRecord(session.sessionId, 2, {
      chunkSize: expectedSize(session, 2),
      checksum: etagOf(partThree),
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(409);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    expect(body.details?.missingChunks).toEqual([1]);
    expectNoInternalLeak(body, session);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    // 缺失分片的失效 DB 记录被清理，其余分片记录保留，供 3.9 补传后重新上报。
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 2]);
    expect(ossOperations()).toEqual(['listParts']);
    expectNoCompleteCall();

    // 模拟浏览器补传 part 2 并调用 3.9 上报：旧记录已清除，不应发生冲突。
    const repairedEtag = md5('reuploaded-part-1');
    ossFake.addUploadPart(session.uploadId as string, {
      partNumber: 2,
      size: expectedSize(session, 1),
      etag: `"${repairedEtag.toUpperCase()}"`,
    });
    const report = await reportPartRequest(cookie, session.sessionId, 1, {
      size: expectedSize(session, 1),
      checksum: repairedEtag,
      etag: `"${repairedEtag.toUpperCase()}"`,
    });
    expect(report.status).toBe(200);

    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '完整性核对.pdf',
      size: 10,
      storageType: 'OSS',
    });
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossOperations()).toEqual([
      'listParts',
      'listParts',
      'completeMultipartUpload',
      'headObject',
    ]);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
  });

  it('坏片（size / ETag / checksum 不一致）返回 422 CHUNK_CORRUPTED 与索引，清除失效记录后可补传上报', async () => {
    const { userId, cookie } = await setupUser('integrity_corrupted');
    const scenarios: Array<{
      name: string;
      corrupt: (session: SeededOssSession) => Promise<void> | void;
    }> = [
      {
        name: 'OSS 分片大小不符',
        corrupt: (session) => {
          const expected = expectedSize(session, 1);
          ossFake.addUploadPart(session.uploadId as string, {
            partNumber: 2,
            size: expected - 1,
            etag: buildValidPart(session, 1).etag,
          });
        },
      },
      {
        name: 'OSS 分片 ETag 非法',
        corrupt: (session) => {
          ossFake.addUploadPart(session.uploadId as string, {
            partNumber: 2,
            size: expectedSize(session, 1),
            etag: '"not-a-valid-md5-etag"',
          });
        },
      },
      {
        name: 'DB ETag 与 OSS 不一致',
        corrupt: async (session) => {
          const record = await prisma.uploadChunk.findUniqueOrThrow({
            where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
          });
          await prisma.uploadChunk.update({
            where: { id: record.id },
            data: { etag: md5('wrong-etag') },
          });
        },
      },
      {
        name: 'DB checksum 与 OSS ETag 不一致',
        corrupt: async (session) => {
          const record = await prisma.uploadChunk.findUniqueOrThrow({
            where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
          });
          await prisma.uploadChunk.update({
            where: { id: record.id },
            data: { checksum: md5('wrong-checksum') },
          });
        },
      },
    ];

    let lastSession: SeededOssSession | undefined;
    for (const scenario of scenarios) {
      ossFake.reset();
      const { session } = await seedCompleteSession(userId, {
        totalSize: 10,
        chunkSize: 4,
        fileName: `坏片-${scenario.name}.pdf`,
      });
      lastSession = session;
      await scenario.corrupt(session);

      const res = await completeRequest(cookie, session.sessionId);
      expect({ scenario: scenario.name, status: res.status }).toEqual({
        scenario: scenario.name,
        status: 422,
      });
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({ code: 'CHUNK_CORRUPTED' });
      expect(body.details).toEqual({ missingChunks: [1] });
      expectNoInternalLeak(body, session);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('ACTIVE');
      expect(row.completedFileId).toBeNull();
      expect(await prisma.file.count()).toBe(0);
      // 损坏分片的 DB 记录被清除，其他分片保留；3.9 重新上报不会因旧记录冲突。
      expect(await getChunkIndexes(session.sessionId)).toEqual([0, 2]);
      expect(ossOperations()).toEqual(['listParts']);
      expectNoCompleteCall();
    }

    // 选取最后一次会话（DB checksum 不一致）验证补传 + 上报后可再次通过核对。
    const repairedSession = lastSession as SeededOssSession;
    const repairedEtag = md5('repaired-corrupted-part');
    ossFake.addUploadPart(repairedSession.uploadId as string, {
      partNumber: 2,
      size: 4,
      etag: `"${repairedEtag}"`,
    });
    const report = await reportPartRequest(cookie, repairedSession.sessionId, 1, {
      size: 4,
      checksum: repairedEtag,
      etag: repairedEtag,
    });
    expect(report.status).toBe(200);
    const retried = await completeRequest(cookie, repairedSession.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '坏片-DB checksum 与 OSS ETag 不一致.pdf',
      size: 10,
      storageType: 'OSS',
    });
    expect((await getSessionRow(repairedSession.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: repairedSession.sessionId } }),
    ).toBe(0);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.hasObject(repairedSession.objectKey)).toBe(true);
  });

  it('编号异常（越界分片 / 重复分片编号）返回 409 UPLOAD_INCOMPLETE 且不调用 Complete', async () => {
    const { userId, cookie } = await setupUser('integrity_numbering');

    // 场景一：超出 1..totalChunks 的分片编号（part 3，而 totalChunks=2）。
    const extra = await seedCompleteSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      fileName: '越界编号.pdf',
    });
    ossFake.addUploadPart(extra.session.uploadId as string, {
      partNumber: 3,
      size: 4,
      etag: `"${md5('extra-part')}"`,
    });
    const extraRes = await completeRequest(cookie, extra.session.sessionId);
    expect(extraRes.status).toBe(409);
    const extraBody = extraRes.body as ErrorBody;
    expect(extraBody).toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    expect(extraBody.details?.missingChunks).toEqual([]);
    expect(extraBody.details?.unexpectedPartNumbers).toEqual([3]);
    expect((await getSessionRow(extra.session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    expectNoCompleteCall();

    // 场景二：ListParts 返回重复的 partNumber（part 1 重复）。
    ossFake.reset();
    const duplicated = await seedCompleteSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      fileName: '重复编号.pdf',
    });
    const originalListParts = ossFake.listParts.bind(ossFake);
    const listPartsSpy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
      const listed = await originalListParts(input);
      const firstPart = listed.parts[0];
      return {
        ...listed,
        parts: [...listed.parts, { ...firstPart }],
      };
    });
    try {
      const duplicatedRes = await completeRequest(cookie, duplicated.session.sessionId);
      expect(duplicatedRes.status).toBe(409);
      const duplicatedBody = duplicatedRes.body as ErrorBody;
      expect(duplicatedBody).toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
      expect(duplicatedBody.details?.missingChunks).toEqual([0]);
      expect(duplicatedBody.details?.unexpectedPartNumbers).toEqual([1]);
      expect((await getSessionRow(duplicated.session.sessionId)).status).toBe('ACTIVE');
      expect(await prisma.file.count()).toBe(0);
    } finally {
      listPartsSpy.mockRestore();
    }
    expectNoCompleteCall();
  });

  it('对账网络失败/超时/5xx：回退 ACTIVE、分片记录保持、返回可重试 OSS_UPLOAD_FAILED 且不误判缺失', async () => {
    const { userId, cookie } = await setupUser('integrity_network');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });
    const chunksBefore = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    const sessionBefore = await getSessionRow(session.sessionId);

    const scenarios: Array<{
      name: string;
      failure: OssFakeFailure;
      retryable: boolean;
      ossCode?: string;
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
        failure: { kind: 'oss-error', code: 'ServiceUnavailable' },
        retryable: true,
        ossCode: 'ServiceUnavailable',
      },
      {
        name: 'oss-403',
        failure: { kind: 'oss-error', code: 'AccessDenied', retryable: false },
        retryable: false,
        ossCode: 'AccessDenied',
      },
    ];

    for (const scenario of scenarios) {
      ossFake.failNext('listParts', scenario.failure);
      const res = await completeRequest(cookie, session.sessionId);
      expect({ scenario: scenario.name, status: res.status }).toEqual({
        scenario: scenario.name,
        status: 502,
      });
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({ code: 'OSS_UPLOAD_FAILED' });
      expect(body.details).toMatchObject({
        reason: 'oss_reconcile_failed',
        retryable: scenario.retryable,
      });
      expect(body.details?.missingChunks).toBeUndefined();
      if (scenario.ossCode) {
        expect(body.details?.ossCode).toBe(scenario.ossCode);
      }
      expectNoInternalLeak(body, session);

      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('ACTIVE');
      expect(row.completedFileId).toBeNull();
      expect(row.ossUploadId).toBe(sessionBefore.ossUploadId);
      expect(row.ossObjectKey).toBe(sessionBefore.ossObjectKey);
      expect(await prisma.file.count()).toBe(0);
      expect(
        await prisma.uploadChunk.findMany({
          where: { sessionId: session.sessionId },
          orderBy: { chunkIndex: 'asc' },
        }),
      ).toEqual(chunksBefore);
      expect(ossOperations().filter((op) => op === 'completeMultipartUpload')).toHaveLength(0);
    }

    // 网络恢复后重试可正常完成核对、合并、最终校验并落库。
    ossFake.clearFailures();
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '完整性核对.pdf',
      size: 10,
      storageType: 'OSS',
    });
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
  });

  it('ListParts 返回 NoSuchUpload：返回 410 SESSION_EXPIRED，回退 ACTIVE、保留分片记录且不调用 Complete', async () => {
    const { userId, cookie } = await setupUser('integrity_no_such_upload');
    const session = await seedOssSession(userId, {
      totalSize: 8,
      chunkSize: 4,
      uploadId: `expired-upload-${randomUUID()}`,
    });
    for (let chunkIndex = 0; chunkIndex < 2; chunkIndex += 1) {
      await seedChunkRecord(session.sessionId, chunkIndex, {
        chunkSize: 4,
        checksum: md5(`no-such-upload-${chunkIndex}`),
      });
    }

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(410);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(body.details).toMatchObject({ reason: 'no_such_upload' });
    expectNoInternalLeak(body, session);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);
    expect(ossOperations()).toEqual(['listParts', 'headObject']);
    expectNoCompleteCall();
  });

  it('0 字节 OSS 会话：不调用 ListParts/Complete，经 PutObject + HeadObject 校验后完成落库', async () => {
    const { userId, cookie } = await setupUser('integrity_zero_byte');
    const session = await seedOssSession(userId, {
      totalSize: 0,
      chunkSize: 4,
      uploadId: null,
      fileName: '空文件.pdf',
    });
    expect(session.totalChunks).toBe(0);
    // 空对象 CRC64 预期值与 OSS 返回一致（0 字节内容 CRC64-ECMA 为 0）。
    await prisma.uploadSession.update({
      where: { id: session.sessionId },
      data: { fileCrc64: '0' },
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: '空文件.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
      uploaderUsername: 'integrity_zero_byte',
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['putObject', 'headObject']);
    expectNoCompleteCall();
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey)?.length).toBe(0);
    expect(stsFake.calls).toHaveLength(0);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(row.ossUploadId).toBeNull();
    expect(row.ossObjectKey).toBe(session.objectKey);
    expect(await prisma.file.count()).toBe(1);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('并发 complete：仅一个进入 MERGING，其余 409 UPLOAD_IN_PROGRESS，完成后幂等返回同一文件', async () => {
    const { userId, cookie } = await setupUser('integrity_concurrent');
    const { session } = await seedCompleteSession(userId, { totalSize: 10, chunkSize: 4 });

    let releaseListParts!: () => void;
    const listPartsGate = new Promise<void>((resolve) => {
      releaseListParts = resolve;
    });
    let signalListPartsStarted!: () => void;
    const listPartsStarted = new Promise<void>((resolve) => {
      signalListPartsStarted = resolve;
    });
    const originalListParts = ossFake.listParts.bind(ossFake);
    const listPartsSpy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
      signalListPartsStarted();
      await listPartsGate;
      return originalListParts(input);
    });

    let firstBody: { id: string } | undefined;
    try {
      const firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await listPartsStarted;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect(listPartsSpy).toHaveBeenCalledTimes(1);
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      releaseListParts();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      firstBody = first.body as { id: string };
      expect(first.body).toMatchObject({
        originalName: '完整性核对.pdf',
        size: 10,
        storageType: 'OSS',
      });
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(await prisma.file.count()).toBe(1);
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
      expect(
        ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
      ).toHaveLength(1);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
    } finally {
      releaseListParts();
      listPartsSpy.mockRestore();
    }

    // 后续重试幂等返回同一文件，不再访问 OSS 或重复合并。
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect((retried.body as { id: string }).id).toBe(firstBody?.id);
    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(
      ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload'),
    ).toHaveLength(1);
  });

  it('对账期间会话状态变化（session_changed）：返回 409 CONFLICT，不写回分片、不调用 Complete', async () => {
    const { userId, cookie } = await setupUser('integrity_session_changed');
    const { session } = await seedCompleteSession(userId, { totalSize: 8, chunkSize: 4 });
    const chunksBefore = await prisma.uploadChunk.findMany({
      where: { sessionId: session.sessionId },
      orderBy: { chunkIndex: 'asc' },
    });

    let releaseListParts!: () => void;
    const listPartsGate = new Promise<void>((resolve) => {
      releaseListParts = resolve;
    });
    let signalListPartsStarted!: () => void;
    const listPartsStarted = new Promise<void>((resolve) => {
      signalListPartsStarted = resolve;
    });
    const originalListParts = ossFake.listParts.bind(ossFake);
    const listPartsSpy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
      signalListPartsStarted();
      await listPartsGate;
      return originalListParts(input);
    });

    try {
      const pending = completeRequest(cookie, session.sessionId).then((res) => res);
      await listPartsStarted;
      await prisma.uploadSession.update({
        where: { id: session.sessionId },
        data: { status: 'CANCELED' },
      });
      releaseListParts();
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'CONFLICT' });
      expect((await getSessionRow(session.sessionId)).status).toBe('CANCELED');
      expect(await prisma.file.count()).toBe(0);
      expect(
        await prisma.uploadChunk.findMany({
          where: { sessionId: session.sessionId },
          orderBy: { chunkIndex: 'asc' },
        }),
      ).toEqual(chunksBefore);
      expectNoCompleteCall();
    } finally {
      releaseListParts();
      listPartsSpy.mockRestore();
    }
  });
});
