import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { storageNotConfigured } from '../common/errors/storage-errors';
import { StartupCheckService } from '../common/startup/startup-check.service';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import {
  calculateTotalChunks,
  getExpectedChunkSize,
  mimeTypeForExtension,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakePartSeed } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { CleanupService } from '../tasks/cleanup.service';
import { STALE_MERGING_RECOVERY_BATCH_LIMIT, UploadsService } from './uploads.service';

const BUCKET = 'arkiv-merging-recovery-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tMergingRecoveryPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'merging-recovery-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.mergingRecoveryTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'merging-recovery-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'merging-recovery-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.merging-recovery.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const CRC64_HIGH = '18446744073709551614';
const CRC64_OTHER = '18446744073709551615';
const STALE_MS = 31 * MINUTE_MS;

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

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

interface SeededSession {
  sessionId: string;
  userId: bigint;
  storageType: 'LOCAL' | 'OSS';
  status: SessionStatus;
  fileName: string;
  objectKey: string | null;
  uploadId: string | null;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileCrc64: string | null;
  fileHash: string;
  fingerprint: string;
  updatedAt: Date;
}

interface SeedSessionOptions {
  storageType?: 'LOCAL' | 'OSS';
  status?: SessionStatus;
  fileName?: string;
  totalSize?: number;
  chunkSize?: number;
  fileCrc64?: string;
  objectKey?: string | null;
  uploadId?: string | null;
  updatedAt?: Date;
  completedFileId?: bigint | null;
  chunkCount?: number;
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

async function createRecoveryApp(
  options: {
    ossFake: OssFakeClient;
    stsFake: StsFakeClient;
    appConfig: AppConfigService;
  },
  mode: 'init' | 'listen' = 'init',
): Promise<NestExpressApplication> {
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
  if (mode === 'listen') {
    await app.listen(0, '127.0.0.1');
  } else {
    await app.init();
  }
  return app;
}

describe('卡住 MERGING OSS 会话恢复（TODO 4.7）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let appConfig: AppConfigService;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let uploadsService: UploadsService;
  let cleanupService: CleanupService;
  let startupCheckService: StartupCheckService;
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
    appConfig = createAppConfig();
    app = await createRecoveryApp({ ossFake, stsFake, appConfig });
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
    uploadsService = app.get(UploadsService);
    cleanupService = app.get(CleanupService);
    startupCheckService = app.get(StartupCheckService);
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await uploadsService.waitForStaleMergingRecoveryIdle();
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
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function createUser(username: string): Promise<bigint> {
    const user = await prisma.user.create({
      data: { username, passwordHash: 'hash', role: 'SUB_ADMIN' },
      select: { id: true },
    });
    return user.id;
  }

  async function setupAuthUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function makeObjectKey(sessionId: string, fileName = '恢复测试.pdf'): string {
    const extension = fileName.toLowerCase().endsWith('.pdf') ? 'pdf' : 'txt';
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}.${extension}`;
  }

  async function seedSession(
    userId: bigint,
    options: SeedSessionOptions = {},
  ): Promise<SeededSession> {
    const storageType = options.storageType ?? 'OSS';
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '恢复测试.pdf';
    const totalSize = options.totalSize ?? 10;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const fileHash = sha256(`file:${sessionId}`);
    const fingerprint = sha256(`fingerprint:${sessionId}`);
    const objectKey =
      storageType === 'OSS'
        ? options.objectKey === undefined
          ? makeObjectKey(sessionId, fileName)
          : options.objectKey
        : null;
    const uploadId =
      storageType === 'OSS'
        ? options.uploadId === undefined
          ? totalChunks > 0
            ? `recovery-upload-${randomUUID()}`
            : null
          : options.uploadId
        : null;
    const fileCrc64 =
      storageType === 'OSS' ? (options.fileCrc64 ?? (totalSize === 0 ? '0' : CRC64_HIGH)) : null;
    const updatedAt = options.updatedAt ?? new Date(Date.now() - STALE_MS);
    const resolvedStatus = options.status ?? 'MERGING';
    const chunkCount =
      options.chunkCount ??
      (resolvedStatus === 'MERGING' && storageType === 'OSS' ? totalChunks : 0);

    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint,
        originalName: fileName,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash,
        storageType,
        fileCrc64,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: storageType === 'OSS' ? BUCKET : null,
        status: resolvedStatus,
        expiresAt: new Date(Date.now() + HOUR_MS),
        completedFileId: options.completedFileId ?? null,
      },
    });
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${updatedAt} WHERE id = ${sessionId}`;
    for (let index = 0; index < chunkCount; index += 1) {
      const size = getExpectedChunkSize(index, totalChunks, totalSize, chunkSize);
      const checksum = md5(`chunk:${sessionId}:${index}`);
      await prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex: index,
          chunkSize: size,
          checksum,
          etag: storageType === 'OSS' ? checksum : null,
          storageKey:
            storageType === 'OSS'
              ? `oss-parts/${sessionId}/${index}`
              : `chunks/${sessionId}/${index}.part`,
        },
      });
    }
    return {
      sessionId,
      userId,
      storageType,
      status: resolvedStatus,
      fileName,
      objectKey,
      uploadId,
      totalSize,
      chunkSize,
      totalChunks,
      fileCrc64,
      fileHash,
      fingerprint,
      updatedAt,
    };
  }

  function buildParts(session: SeededSession): {
    parts: OssFakePartSeed[];
    content: Buffer;
  } {
    const parts: OssFakePartSeed[] = [];
    const contents: Buffer[] = [];
    for (let index = 0; index < session.totalChunks; index += 1) {
      const size = getExpectedChunkSize(
        index,
        session.totalChunks,
        session.totalSize,
        session.chunkSize,
      );
      const content = Buffer.alloc(size, 0x61 + index);
      const normalized = md5(content);
      contents.push(content);
      parts.push({
        partNumber: index + 1,
        etag: `"${normalized.toUpperCase()}"`,
        size,
        content,
      });
    }
    return { parts, content: Buffer.concat(contents) };
  }

  function seedObjectForSession(
    session: SeededSession,
    overrides: {
      content?: Buffer;
      contentLength?: number;
      contentType?: string;
      hashCrc64Ecma?: string;
    } = {},
  ): Buffer {
    if (!session.objectKey) {
      throw new Error('seedObjectForSession 仅适用于 OSS 会话');
    }
    const { content } = buildParts(session);
    const actualContent = overrides.content ?? content;
    ossFake.seedObject({
      objectKey: session.objectKey,
      content: actualContent,
      ...(overrides.contentLength !== undefined ? { contentLength: overrides.contentLength } : {}),
      contentType:
        overrides.contentType ?? mimeTypeForExtension(session.fileName.split('.').pop() ?? ''),
      hashCrc64Ecma:
        overrides.hashCrc64Ecma ?? (session.fileCrc64 === null ? undefined : session.fileCrc64),
    });
    return actualContent;
  }

  function seedMultipartForSession(session: SeededSession): Buffer {
    if (!session.objectKey || !session.uploadId) {
      throw new Error('seedMultipartForSession 仅适用于带 uploadId 的 OSS 会话');
    }
    const { parts, content } = buildParts(session);
    ossFake.seedMultipartUpload({
      objectKey: session.objectKey,
      uploadId: session.uploadId,
      contentType: mimeTypeForExtension(session.fileName.split('.').pop() ?? ''),
      parts,
      hashCrc64Ecma: session.fileCrc64 ?? CRC64_HIGH,
    });
    return content;
  }

  async function seedActiveCompleteSession(
    userId: bigint,
    options: { fileName?: string; totalSize?: number; chunkSize?: number } = {},
  ): Promise<SeededSession> {
    const session = await seedSession(userId, {
      status: 'ACTIVE',
      fileName: options.fileName ?? '并发完成.pdf',
      totalSize: options.totalSize ?? 10,
      chunkSize: options.chunkSize ?? 4,
      updatedAt: new Date(),
      chunkCount: 0,
    });
    // 按 complete 对账要求写入与 OSS ListParts 匹配的分片记录。
    const { parts } = buildParts(session);
    for (const part of parts) {
      const normalized = String(part.etag).replace(/^"|"$/g, '').toLowerCase();
      await prisma.uploadChunk.create({
        data: {
          sessionId: session.sessionId,
          chunkIndex: part.partNumber - 1,
          chunkSize: part.size,
          checksum: normalized,
          etag: normalized,
          storageKey: `oss-parts/${session.sessionId}/${part.partNumber - 1}`,
        },
      });
    }
    ossFake.seedMultipartUpload({
      objectKey: session.objectKey as string,
      uploadId: session.uploadId as string,
      contentType: 'application/pdf',
      parts,
      hashCrc64Ecma: session.fileCrc64 ?? CRC64_HIGH,
    });
    return session;
  }

  function ossOperations(): string[] {
    return ossFake.calls.map((call) => call.operation);
  }

  function completeCalls() {
    return ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload');
  }

  function headCalls() {
    return ossFake.calls.filter((call) => call.operation === 'headObject');
  }

  function listPartsCalls() {
    return ossFake.calls.filter((call) => call.operation === 'listParts');
  }

  function abortCalls() {
    return ossFake.calls.filter((call) => call.operation === 'abortMultipartUpload');
  }

  function deleteCalls() {
    return ossFake.calls.filter((call) => call.operation === 'deleteObject');
  }

  function putCalls() {
    return ossFake.calls.filter((call) => call.operation === 'putObject');
  }

  async function getSessionRow(sessionId: string) {
    return prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
  }

  async function getChunkCount(sessionId: string): Promise<number> {
    return prisma.uploadChunk.count({ where: { sessionId } });
  }

  function allLogCalls(): unknown[][] {
    return [debugSpy, infoSpy, warnSpy, errorSpy].flatMap((spy) => spy.mock.calls as unknown[][]);
  }

  function logFieldsList(): Array<Record<string, unknown>> {
    return allLogCalls()
      .map((call) => call[0])
      .filter(
        (value): value is Record<string, unknown> =>
          typeof value === 'object' && value !== null && !Array.isArray(value),
      );
  }

  function serializedLogs(): string {
    return allLogCalls()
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

  async function waitFor(
    predicate: () => boolean | Promise<boolean>,
    message: string,
    timeoutMs = 5000,
  ): Promise<void> {
    const startedAt = Date.now();
    for (;;) {
      if (await predicate()) {
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        throw new Error(`等待超时：${message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  async function waitForPromise<T>(
    promise: Promise<T>,
    message: string,
    timeoutMs = 3000,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`等待超时：${message}`)), timeoutMs);
          timer.unref();
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async function makeSessionStale(sessionId: string): Promise<void> {
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${new Date(
      Date.now() - STALE_MS - 60_000,
    )} WHERE id = ${sessionId}`;
  }

  function createHeadGate(): {
    gate: Promise<void>;
    release: () => void;
    started: Promise<void>;
    signalStarted: () => void;
    isReleased: () => boolean;
  } {
    let releaseHead!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseHead = resolve;
    });
    let signalHeadStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalHeadStarted = resolve;
    });
    let released = false;
    return {
      gate,
      release: () => {
        released = true;
        releaseHead();
      },
      started,
      signalStarted: signalHeadStarted,
      isReleased: () => released,
    };
  }

  it('分支1：对象存在且大小/CRC64 正确、无文件记录时复用 4.5/4.6 落库，不重复合并且重复恢复幂等', async () => {
    const userId = await createUser('recover_branch1_ok');
    const session = await seedSession(userId, {
      fileName: '恢复报告.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);

    const files = await prisma.file.findMany();
    expect(files).toHaveLength(1);
    const file = files[0];
    expect(file).toMatchObject({
      originalName: '恢复报告.pdf',
      storageType: 'OSS',
      storageKey: session.objectKey,
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      uploaderId: userId,
      uploaderUsername: 'recover_branch1_ok',
      fingerprint: session.fingerprint,
      fileHash: session.fileHash,
    });
    expect(file.size).toBe(BigInt(10));
    expect(row.completedFileId).toBe(file.id);

    // 仅 HeadObject 确认对象；绝不重复 ListParts/CompleteMultipartUpload/PutObject/DeleteObject。
    expect(ossOperations()).toEqual(['headObject']);
    expect(completeCalls()).toHaveLength(0);
    expect(listPartsCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);

    const recoveryLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'completed_existing_object',
    );
    expect(recoveryLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'completed_existing_object',
    });

    // 重复恢复：会话已 COMPLETED 不再命中陈旧查询，不调用 OSS、不产生重复文件。
    const callsAfterFirst = ossFake.calls.length;
    const again = await uploadsService.recoverStaleMergingSessions();
    expect(again).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).completedFileId).toBe(file.id);
  });

  it('分支1（0 字节）：对象存在时直接校验落库且不重复 PutObject；同名自动重命名', async () => {
    const userId = await createUser('recover_zero_byte');
    await prisma.file.create({
      data: {
        originalName: '空文件(1).pdf',
        storageType: 'LOCAL',
        storageKey: `local-existing-${randomUUID()}`,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: BigInt(1),
        fingerprint: sha256('existing-fp'),
        fileHash: sha256('existing-hash'),
        uploaderId: userId,
        uploaderUsername: 'recover_zero_byte',
      },
    });
    // 先占用「空文件.pdf」，验证恢复落库沿用同名重命名规则得到 空文件(2).pdf。
    await prisma.file.create({
      data: {
        originalName: '空文件.pdf',
        storageType: 'LOCAL',
        storageKey: `local-existing-${randomUUID()}`,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: BigInt(1),
        fingerprint: sha256('existing-fp-2'),
        fileHash: sha256('existing-hash-2'),
        uploaderId: userId,
        uploaderUsername: 'recover_zero_byte',
      },
    });
    const session = await seedSession(userId, {
      fileName: '空文件.pdf',
      totalSize: 0,
      chunkSize: 4,
      uploadId: null,
      fileCrc64: '0',
      chunkCount: 0,
    });
    ossFake.seedObject({
      objectKey: session.objectKey as string,
      content: Buffer.alloc(0),
      contentType: 'application/pdf',
      hashCrc64Ecma: '0',
    });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    expect(ossOperations()).toEqual(['headObject']);
    expect(putCalls()).toHaveLength(0);
    expect(completeCalls()).toHaveLength(0);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    const created = await prisma.file.findUniqueOrThrow({
      where: { id: row.completedFileId as bigint },
    });
    expect(created).toMatchObject({
      originalName: '空文件(2).pdf',
      storageType: 'OSS',
      storageKey: session.objectKey,
      size: BigInt(0),
      mimeType: 'application/pdf',
      category: 'PDF',
      uploaderId: userId,
      uploaderUsername: 'recover_zero_byte',
    });
  });

  it('分支1：落库持续失败时保留 MERGING 与对象且不删除对象，后续重试成功且不重复合并；日志脱敏', async () => {
    const userId = await createUser('recover_persist_retry');
    const session = await seedSession(userId, { fileName: '落库重试.pdf' });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const sensitiveError =
      `database failure AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      `SecurityToken=${TEMP_SECURITY_TOKEN} Signature=recoverySignatureLeak ` +
      'Authorization: OSS authorization-leak-marker';
    const txSpy = jest
      .spyOn(prisma, '$transaction')
      .mockRejectedValueOnce(new Error(sensitiveError));

    let first;
    try {
      first = await uploadsService.recoverStaleMergingSessions();
    } finally {
      txSpy.mockRestore();
    }
    expect(first).toBe(0);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    // 可重试的落库失败不删除对象（避免无限删除），也不调用 Complete/Put。
    expect(deleteCalls()).toHaveLength(0);
    expect(completeCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);
    expect(ossOperations()).toEqual(['headObject']);

    const keptLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'kept_merging' &&
        fields.sessionId === session.sessionId,
    );
    expect(keptLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'kept_merging',
      outcome: 'failure',
    });
    expect(typeof keptLog?.durationMs).toBe('number');
    expect(typeof keptLog?.err).toBe('string');
    const logs = serializedLogs();
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
      'recoverySignatureLeak',
      'authorization-leak-marker',
    ]) {
      expect(logs).not.toContain(marker);
    }

    // 失败后按当前时间退避：立即重试不会高频重复请求 OSS。
    const callsAfterFailure = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfterFailure);

    // 超过陈旧窗口后重试：同一对象键直接落库，不重复合并、不产生重复文件。
    await makeSessionStale(session.sessionId);
    const second = await uploadsService.recoverStaleMergingSessions();
    expect(second).toBe(1);
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(2);
    expect(completeCalls()).toHaveLength(0);
    expect(listPartsCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(await prisma.file.count()).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
  });

  it('分支1：对象存在但大小不匹配且无文件记录时安全收敛：不写文件、只删精确对象、标记 FAILED、不误删其他对象', async () => {
    const userId = await createUser('recover_size_mismatch');
    const session = await seedSession(userId, {
      fileName: '大小异常.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    // 对象大小 5 与 totalSize 10 不一致；同时预置其他对象验证不误删。
    ossFake.seedObject({
      objectKey: session.objectKey as string,
      content: Buffer.from('short'),
      contentType: 'application/pdf',
      hashCrc64Ecma: CRC64_HIGH,
    });
    const otherKey = `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`;
    ossFake.seedObject({ objectKey: otherKey, content: Buffer.from('other-object') });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    expect(await prisma.file.count()).toBe(0);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('FAILED');
    expect(row.completedFileId).toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    expect(ossFake.hasObject(otherKey)).toBe(true);
    expect(ossOperations()).toEqual(['headObject', 'deleteObject']);
    expect(deleteCalls()[0]?.objectKey).toBe(session.objectKey);
    expect(completeCalls()).toHaveLength(0);

    expect(
      logFieldsList().some(
        (fields) =>
          fields.operation === 'recoverStaleOssMerging' &&
          fields.sessionId === session.sessionId &&
          fields.result === 'failed',
      ),
    ).toBe(true);

    const callsAfter = ossFake.calls.length;
    const again = await uploadsService.recoverStaleMergingSessions();
    expect(again).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfter);
  });

  it('分支1：对象大小正确但 CRC64 不一致时按 4.5 拒绝：不写文件、清理对象、标记 FAILED', async () => {
    const userId = await createUser('recover_crc_mismatch');
    const session = await seedSession(userId, {
      fileName: 'CRC异常.pdf',
      totalSize: 10,
      chunkSize: 4,
      fileCrc64: CRC64_HIGH,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session, { hashCrc64Ecma: CRC64_OTHER });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    expect(await prisma.file.count()).toBe(0);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('FAILED');
    expect(row.completedFileId).toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    expect(ossOperations()).toEqual(['headObject', 'deleteObject']);
    expect(completeCalls()).toHaveLength(0);
  });

  it('分支2：对象存在且已有对应文件记录时补全会话 COMPLETED/completedFileId，不删除对象、幂等', async () => {
    const userId = await createUser('recover_existing_file');
    const session = await seedSession(userId, {
      fileName: '已有记录.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    const file = await prisma.file.create({
      data: {
        originalName: '已有记录.pdf',
        storageType: 'OSS',
        storageKey: session.objectKey as string,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: BigInt(10),
        fingerprint: session.fingerprint,
        fileHash: session.fileHash,
        uploaderId: userId,
        uploaderUsername: 'recover_existing_file',
      },
    });
    seedObjectForSession(session);

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).toBe(file.id);
    expect(await prisma.file.count()).toBe(1);
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    expect(ossOperations()).toEqual(['headObject']);
    expect(deleteCalls()).toHaveLength(0);
    expect(completeCalls()).toHaveLength(0);

    const log = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'completed_existing_file',
    );
    expect(log).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'completed_existing_file',
      fileId: file.id.toString(),
    });

    const callsAfter = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfter);
    expect((await getSessionRow(session.sessionId)).completedFileId).toBe(file.id);
  });

  it('分支2：completedFileId 已指向文件记录时补全 COMPLETED 并保留既有文件记录', async () => {
    const userId = await createUser('recover_completed_file_id');
    const file = await prisma.file.create({
      data: {
        originalName: '已完成记录.pdf',
        storageType: 'OSS',
        storageKey: `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: BigInt(10),
        fingerprint: sha256('completed-file-fp'),
        fileHash: sha256('completed-file-hash'),
        uploaderId: userId,
        uploaderUsername: 'recover_completed_file_id',
      },
    });
    const session = await seedSession(userId, {
      fileName: '已完成记录.pdf',
      totalSize: 10,
      chunkSize: 4,
      completedFileId: file.id,
    });
    seedObjectForSession(session);

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).toBe(file.id);
    expect(await prisma.file.count()).toBe(1);
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    expect(ossOperations()).toEqual(['headObject']);
    expect(deleteCalls()).toHaveLength(0);
    expect(completeCalls()).toHaveLength(0);
  });

  it('分支3：对象不存在且 uploadId 仍有效时回退 ACTIVE 保留分片与上传信息；清理任务可触发且幂等', async () => {
    const userId = await createUser('recover_upload_valid');
    const session = await seedSession(userId, {
      fileName: '可续传.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);

    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({ recoveredMerging: 1, failedSteps: 0 });

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('ACTIVE');
    expect(row.completedFileId).toBeNull();
    expect(row.ossUploadId).toBe(session.uploadId);
    expect(row.ossObjectKey).toBe(session.objectKey);
    expect(await getChunkCount(session.sessionId)).toBe(3);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    expect(headCalls()).toHaveLength(1);
    expect(listPartsCalls()).toHaveLength(1);
    expect(listPartsCalls()[0]).toMatchObject({
      objectKey: session.objectKey,
      uploadId: session.uploadId,
    });
    expect(completeCalls()).toHaveLength(0);
    expect(abortCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);

    const log = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' && fields.result === 'reverted_active',
    );
    expect(log).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'reverted_active',
      reason: 'upload_id_valid',
    });

    // 重复清理：已回退 ACTIVE 不再是 MERGING，不再调用恢复所需的 Head/ListParts。
    const headBefore = headCalls().length;
    const listBefore = listPartsCalls().length;
    const secondStats = await cleanupService.runCleanup('manual');
    expect(secondStats).not.toBeNull();
    expect(secondStats!.recoveredMerging).toBe(0);
    expect(headCalls().length).toBe(headBefore);
    expect(listPartsCalls().length).toBe(listBefore);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
  });

  it('分支3（0 字节）：对象缺失且无 uploadId 时回退 ACTIVE，允许重新 PutObject 完成', async () => {
    const userId = await createUser('recover_zero_missing');
    const session = await seedSession(userId, {
      fileName: '空文件重试.pdf',
      totalSize: 0,
      chunkSize: 4,
      uploadId: null,
      fileCrc64: '0',
      chunkCount: 0,
    });
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('ACTIVE');
    expect(row.ossUploadId).toBeNull();
    expect(row.ossObjectKey).toBe(session.objectKey);
    expect(ossOperations()).toEqual(['headObject']);
    expect(listPartsCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);
    expect(completeCalls()).toHaveLength(0);
  });

  it('分支4：对象不存在且 uploadId 无效（NoSuchUpload）标记 EXPIRED、清理分片、尽力 Abort 并清空信息；幂等', async () => {
    const userId = await createUser('recover_upload_invalid');
    const session = await seedSession(userId, {
      fileName: '上传失效.pdf',
      totalSize: 10,
      chunkSize: 4,
      uploadId: `expired-upload-${randomUUID()}`,
    });
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('EXPIRED');
    expect(row.completedFileId).toBeNull();
    expect(row.ossUploadId).toBeNull();
    expect(row.ossObjectKey).toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(false);
    expect(ossOperations()).toEqual(['headObject', 'listParts', 'abortMultipartUpload']);
    expect(abortCalls()[0]).toMatchObject({
      objectKey: session.objectKey,
      uploadId: session.uploadId,
    });
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);

    const log = logFieldsList().find(
      (fields) => fields.operation === 'recoverStaleOssMerging' && fields.result === 'expired',
    );
    expect(log).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'expired',
      reason: 'no_such_upload',
      abort: 'success',
    });

    const callsAfter = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfter);
    expect((await getSessionRow(session.sessionId)).status).toBe('EXPIRED');
  });

  it('分支4：Abort 失败时标记 EXPIRED 并保留 uploadId/对象键供清理重试；后续清理成功并清空', async () => {
    const userId = await createUser('recover_abort_retry');
    const session = await seedSession(userId, {
      fileName: 'Abort重试.pdf',
      totalSize: 10,
      chunkSize: 4,
      uploadId: `expired-upload-${randomUUID()}`,
    });
    const sensitiveMessage =
      `abort network error AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} Signature=abortSignatureLeak`;
    ossFake.failNext('abortMultipartUpload', {
      kind: 'network',
      code: 'ECONNRESET',
      message: sensitiveMessage,
      requestId: 'recover-abort-network-1',
      retryable: true,
    });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const failedAbortRow = await getSessionRow(session.sessionId);
    expect(failedAbortRow.status).toBe('EXPIRED');
    expect(failedAbortRow.ossUploadId).toBe(session.uploadId);
    expect(failedAbortRow.ossObjectKey).toBe(session.objectKey);
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(abortCalls()).toHaveLength(1);

    const abortFailureLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'abort_failed' &&
        fields.sessionId === session.sessionId,
    );
    expect(abortFailureLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'abort_failed',
      status: 'EXPIRED',
      ossCode: 'ECONNRESET',
      retryable: true,
    });
    expect(serializedLogs()).not.toContain('abortSignatureLeak');

    // 下一次清理任务（cleanupOssUploadSessions）重试已结束 OSS 会话的 Abort 并清空字段。
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    expect(stats).toMatchObject({ abortedOssSessions: 1, failedSteps: 0 });
    const clearedRow = await getSessionRow(session.sessionId);
    expect(clearedRow).toMatchObject({
      status: 'EXPIRED',
      ossUploadId: null,
      ossObjectKey: null,
    });
  });

  it('分支4：非 0 字节会话缺少 uploadId 时标记 FAILED 并清理分片记录', async () => {
    const userId = await createUser('recover_missing_upload_id');
    const session = await seedSession(userId, {
      fileName: '缺少上传任务.pdf',
      totalSize: 10,
      chunkSize: 4,
      uploadId: null,
    });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('FAILED');
    expect(row.completedFileId).toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossOperations()).toEqual(['headObject']);
    expect(abortCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('仅处理超过 MERGE_STALE_MINUTES 的 OSS MERGING：未超时、非 MERGING 与本地会话不被 OSS 恢复误处理', async () => {
    const userId = await createUser('recover_scope');
    const freshOssMerging = await seedSession(userId, {
      fileName: '未超时.pdf',
      status: 'MERGING',
      updatedAt: new Date(),
    });
    const staleOssActive = await seedSession(userId, {
      fileName: '过期但ACTIVE.pdf',
      status: 'ACTIVE',
      updatedAt: new Date(Date.now() - STALE_MS),
    });
    const staleLocal = await seedSession(userId, {
      storageType: 'LOCAL',
      fileName: '本地合并中.bin',
      status: 'MERGING',
      updatedAt: new Date(Date.now() - STALE_MS),
      totalSize: 8,
      chunkSize: 4,
    });
    await storage.writeTempMerge(staleLocal.sessionId, Readable.from([Buffer.from('temp')]));

    const recovered = await uploadsService.recoverStaleMergingSessions();
    // 仅本地 stale MERGING 走既有回退逻辑；OSS 未超时/非 MERGING 不处理。
    expect(recovered).toBe(1);
    expect((await getSessionRow(freshOssMerging.sessionId)).status).toBe('MERGING');
    expect((await getSessionRow(staleOssActive.sessionId)).status).toBe('ACTIVE');
    expect((await getSessionRow(staleLocal.sessionId)).status).toBe('ACTIVE');
    expect(ossFake.calls).toHaveLength(0);
  });

  it('单次恢复按批量上限处理：LOCAL 与 OSS 各自最多 50 个，超出部分留待下次恢复', async () => {
    const userId = await createUser('recover_batch_limit');
    const total = STALE_MERGING_RECOVERY_BATCH_LIMIT + 1;
    const base = Date.now() - STALE_MS;
    for (let index = 0; index < total; index += 1) {
      await seedSession(userId, {
        storageType: 'LOCAL',
        fileName: `本地批量恢复-${index}.bin`,
        status: 'MERGING',
        totalSize: 0,
        chunkSize: 4,
        updatedAt: new Date(base - index * 1000),
      });
      await seedSession(userId, {
        storageType: 'OSS',
        fileName: `OSS批量恢复-${index}.pdf`,
        status: 'MERGING',
        totalSize: 0,
        chunkSize: 4,
        fileCrc64: '0',
        objectKey: null,
        uploadId: null,
        chunkCount: 0,
        updatedAt: new Date(base - index * 1000),
      });
    }

    const first = await uploadsService.recoverStaleMergingSessions();
    expect(first).toBe(STALE_MERGING_RECOVERY_BATCH_LIMIT * 2);
    expect(ossFake.calls).toHaveLength(0);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'LOCAL', status: 'ACTIVE' },
      }),
    ).toBe(STALE_MERGING_RECOVERY_BATCH_LIMIT);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'LOCAL', status: 'MERGING' },
      }),
    ).toBe(1);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'OSS', status: 'FAILED' },
      }),
    ).toBe(STALE_MERGING_RECOVERY_BATCH_LIMIT);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'OSS', status: 'MERGING' },
      }),
    ).toBe(1);

    const second = await uploadsService.recoverStaleMergingSessions();
    expect(second).toBe(2);
    expect(await prisma.uploadSession.count({ where: { status: 'MERGING' } })).toBe(0);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'LOCAL', status: 'ACTIVE' },
      }),
    ).toBe(total);
    expect(
      await prisma.uploadSession.count({
        where: { storageType: 'OSS', status: 'FAILED' },
      }),
    ).toBe(total);
    expect(ossFake.calls).toHaveLength(0);
  });

  it('前 50 个持续失败会话不饿死后续成功会话，失败会话经陈旧窗口后才重试', async () => {
    const userId = await createUser('recover_no_starvation');
    const base = Date.now() - STALE_MS - 60_000;
    const totalFailures = STALE_MERGING_RECOVERY_BATCH_LIMIT;
    const failingSessions: SeededSession[] = [];
    for (let index = 0; index < totalFailures; index += 1) {
      const session = await seedSession(userId, {
        fileName: `持续失败-${index}.pdf`,
        updatedAt: new Date(base - (totalFailures - index) * 1000),
      });
      failingSessions.push(session);
    }
    // 成功会话较新（陈旧查询排在前 50 个失败会话之后）。
    const successSession = await seedSession(userId, {
      fileName: '后续成功.pdf',
      updatedAt: new Date(base + 10_000),
    });
    seedObjectForSession(successSession);

    const queueHeadFailures = (): void => {
      for (const session of failingSessions) {
        ossFake.failNext('headObject', {
          objectKey: session.objectKey as string,
          kind: 'timeout',
          message: '模拟恢复 HeadObject 超时',
          retryable: true,
        });
      }
    };

    queueHeadFailures();
    const first = await uploadsService.recoverStaleMergingSessions();
    expect(first).toBe(0);
    expect(headCalls()).toHaveLength(totalFailures);
    expect((await getSessionRow(successSession.sessionId)).status).toBe('MERGING');
    const freshCutoffMs = Date.now() - STALE_MS;
    expect((await getSessionRow(failingSessions[0].sessionId)).updatedAt.getTime()).toBeGreaterThan(
      freshCutoffMs,
    );
    expect(
      (await getSessionRow(failingSessions[totalFailures - 1].sessionId)).updatedAt.getTime(),
    ).toBeGreaterThan(freshCutoffMs);

    // 立即再次恢复：失败会话已退避不再占用前 50 名额，后续成功会话被处理。
    const second = await uploadsService.recoverStaleMergingSessions();
    expect(second).toBe(1);
    expect(headCalls()).toHaveLength(totalFailures + 1);
    expect((await getSessionRow(successSession.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    const headAttempts = new Map<string, number>();
    for (const call of headCalls()) {
      const key = call.objectKey ?? '';
      headAttempts.set(key, (headAttempts.get(key) ?? 0) + 1);
    }
    for (const session of failingSessions) {
      expect(headAttempts.get(session.objectKey as string)).toBe(1);
    }

    // 模拟陈旧窗口过去后，失败会话才再次重试（不无限高频重试）。
    for (const session of failingSessions) {
      await makeSessionStale(session.sessionId);
    }
    queueHeadFailures();
    const third = await uploadsService.recoverStaleMergingSessions();
    expect(third).toBe(0);
    expect(headCalls()).toHaveLength(totalFailures * 2 + 1);
    const retriedAttempts = new Map<string, number>();
    for (const call of headCalls()) {
      const key = call.objectKey ?? '';
      retriedAttempts.set(key, (retriedAttempts.get(key) ?? 0) + 1);
    }
    for (const session of failingSessions) {
      expect(retriedAttempts.get(session.objectKey as string)).toBe(2);
    }
    expect((await getSessionRow(successSession.sessionId)).status).toBe('COMPLETED');
  });

  it('HeadObject 失败等可重试异常保留 MERGING 并记录脱敏日志，后续恢复可成功', async () => {
    const userId = await createUser('recover_head_fail');
    const session = await seedSession(userId, {
      fileName: '头部失败.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const sensitiveMessage =
      `RequestTimeout AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} Signature=headerSignatureLeak ` +
      'x-oss-security-token=headerTokenLeak';
    ossFake.failNext('headObject', {
      kind: 'timeout',
      message: sensitiveMessage,
      requestId: 'recover-head-timeout-1',
      retryable: true,
    });

    const first = await uploadsService.recoverStaleMergingSessions();
    expect(first).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
    expect(await prisma.file.count()).toBe(0);
    expect(ossFake.hasObject(session.objectKey as string)).toBe(true);
    expect(deleteCalls()).toHaveLength(0);

    const log = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'kept_merging' &&
        fields.sessionId === session.sessionId,
    );
    expect(log).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      result: 'kept_merging',
      reason: 'head_failed',
      outcome: 'failure',
    });
    const logs = serializedLogs();
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      'headerSignatureLeak',
      'headerTokenLeak',
    ]) {
      expect(logs).not.toContain(marker);
    }

    // 失败后进入退避，立即重试不重复请求 OSS；超过陈旧窗口后同一对象键直接落库。
    const callsAfterFailure = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfterFailure);
    await makeSessionStale(session.sessionId);

    const second = await uploadsService.recoverStaleMergingSessions();
    expect(second).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
    expect(await prisma.file.count()).toBe(1);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('ListParts 瞬时失败保留 MERGING 且不误判 uploadId 无效，后续重试回退 ACTIVE', async () => {
    const userId = await createUser('recover_list_parts_fail');
    const session = await seedSession(userId, {
      fileName: '核对失败.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    ossFake.failNext('listParts', {
      kind: 'network',
      code: 'ECONNRESET',
      message: `network error AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} Signature=listPartsSignatureLeak`,
      requestId: 'recover-list-parts-network-1',
      retryable: true,
    });

    const first = await uploadsService.recoverStaleMergingSessions();
    expect(first).toBe(0);
    const rowAfterFailure = await getSessionRow(session.sessionId);
    expect(rowAfterFailure.status).toBe('MERGING');
    expect(rowAfterFailure.ossUploadId).toBe(session.uploadId);
    expect(rowAfterFailure.ossObjectKey).toBe(session.objectKey);
    expect(await getChunkCount(session.sessionId)).toBe(3);
    expect(abortCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(serializedLogs()).not.toContain('listPartsSignatureLeak');
    const failureLog = logFieldsList().find(
      (fields) =>
        fields.operation === 'recoverStaleOssMerging' &&
        fields.result === 'kept_merging' &&
        fields.sessionId === session.sessionId,
    );
    expect(failureLog).toMatchObject({
      result: 'kept_merging',
      reason: 'list_parts_failed',
      ossCode: 'ECONNRESET',
    });

    // 失败后进入退避，立即重试不重复请求 OSS；超过陈旧窗口后重试回退 ACTIVE。
    const callsAfterFailure = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfterFailure);
    await makeSessionStale(session.sessionId);

    const second = await uploadsService.recoverStaleMergingSessions();
    expect(second).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe('ACTIVE');
    expect(await getChunkCount(session.sessionId)).toBe(3);
  });

  it('OSS 配置未就绪时安全跳过整批恢复：不抛出、保留 MERGING 且不触碰多个会话', async () => {
    const userId = await createUser('recover_not_configured');
    const firstSession = await seedSession(userId, { fileName: '配置未就绪一.pdf' });
    const secondSession = await seedSession(userId, { fileName: '配置未就绪二.pdf' });
    const headSpy = jest.spyOn(ossFake, 'headObject').mockRejectedValueOnce(storageNotConfigured());

    let recovered = -1;
    let headCallCount = 0;
    try {
      recovered = await uploadsService.recoverStaleMergingSessions();
      headCallCount = headSpy.mock.calls.length;
    } finally {
      headSpy.mockRestore();
    }
    expect(recovered).toBe(0);
    expect(headCallCount).toBe(1);
    expect((await getSessionRow(firstSession.sessionId)).status).toBe('MERGING');
    expect((await getSessionRow(secondSession.sessionId)).status).toBe('MERGING');
    expect(
      logFieldsList().some(
        (fields) =>
          fields.operation === 'recoverStaleOssMerging' &&
          fields.result === 'storage_not_configured' &&
          fields.outcome === 'skipped',
      ),
    ).toBe(true);
  });

  it('并发触发恢复仅处理一次：不重复写库或生成重复文件', async () => {
    const userId = await createUser('recover_concurrent_trigger');
    const session = await seedSession(userId, {
      fileName: '并发恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const [first, second] = await Promise.all([
      uploadsService.recoverStaleMergingSessions(),
      uploadsService.recoverStaleMergingSessions(),
    ]);
    expect(first + second).toBe(1);
    expect(await prisma.file.count()).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe('COMPLETED');
    expect(row.completedFileId).not.toBeNull();
    expect(await getChunkCount(session.sessionId)).toBe(0);
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(1);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('启动自检与启动钩子均可后台触发 OSS 恢复且不阻塞启动', async () => {
    const userId = await createUser('recover_startup');
    // 1) 启动自检（StartupCheckService.assertReady）立即返回，后台恢复对象已存在会话 -> 直接落库。
    const assertReadySession = await seedSession(userId, {
      fileName: '启动自检恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(assertReadySession);
    seedObjectForSession(assertReadySession);

    const readyStartedAt = Date.now();
    await expect(startupCheckService.assertReady()).resolves.toBeUndefined();
    expect(Date.now() - readyStartedAt).toBeLessThan(1000);
    await waitFor(
      async () => (await getSessionRow(assertReadySession.sessionId)).status === 'COMPLETED',
      '等待启动自检后台恢复完成',
    );
    expect(await prisma.file.count()).toBe(1);
    expect(completeCalls()).toHaveLength(0);

    // 2) 应用启动钩子（onApplicationBootstrap）立即返回，后台恢复对象缺失且 uploadId 有效 -> ACTIVE。
    const bootstrapSession = await seedSession(userId, {
      fileName: '启动钩子恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(bootstrapSession);
    const bootStartedAt = Date.now();
    const secondApp = await createRecoveryApp({ ossFake, stsFake, appConfig });
    expect(Date.now() - bootStartedAt).toBeLessThan(1500);
    const secondUploads = secondApp.get(UploadsService);
    try {
      await waitFor(
        async () => (await getSessionRow(bootstrapSession.sessionId)).status === 'ACTIVE',
        '等待启动钩子后台恢复完成',
      );
      const row = await prisma.uploadSession.findUniqueOrThrow({
        where: { id: bootstrapSession.sessionId },
      });
      expect(row.status).toBe('ACTIVE');
      expect(row.ossUploadId).toBe(bootstrapSession.uploadId);
      expect(row.ossObjectKey).toBe(bootstrapSession.objectKey);
    } finally {
      await secondUploads.waitForStaleMergingRecoveryIdle();
      await secondApp.close();
    }
  });

  it('启动自检触发恢复遇到挂起 OSS 时不阻塞登录与文件列表，后台完成后收敛', async () => {
    const { userId, cookie } = await setupAuthUser('recover_slow_startup');
    const session = await seedSession(userId, {
      fileName: '启动慢恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const originalHead = ossFake.headObject.bind(ossFake);
    const headGate = createHeadGate();
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      headGate.signalStarted();
      await headGate.gate;
      return originalHead(input);
    });
    const recoverSpy = jest.spyOn(uploadsService, 'recoverStaleMergingSessions');

    try {
      const readyStartedAt = Date.now();
      await expect(startupCheckService.assertReady()).resolves.toBeUndefined();
      expect(Date.now() - readyStartedAt).toBeLessThan(1000);
      // 重复启动自检触发去重：后台恢复任务仍在执行时不重复启动第二次扫描。
      await expect(startupCheckService.assertReady()).resolves.toBeUndefined();
      await waitForPromise(headGate.started, '等待后台恢复发起 HeadObject');
      expect(headGate.isReleased()).toBe(false);
      expect(recoverSpy).toHaveBeenCalledTimes(1);

      const startedAt = Date.now();
      const [loginRes, listRes] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/auth/login')
          .send({ username: 'recover_slow_startup', password: 'TestPass1' }),
        request(app.getHttpServer()).get('/api/files').set('Cookie', cookie),
      ]);
      const elapsedMs = Date.now() - startedAt;
      // 慢 OSS HeadObject 仍被挂起；登录与文件列表已独立完成，未被阻塞。
      expect(headGate.isReleased()).toBe(false);
      expect(loginRes.status).toBe(200);
      expect(listRes.status).toBe(200);
      expect(elapsedMs).toBeLessThan(1000);

      headGate.release();
      await uploadsService.waitForStaleMergingRecoveryIdle();
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(await prisma.file.count()).toBe(1);
      expect(completeCalls()).toHaveLength(0);
      expect(deleteCalls()).toHaveLength(0);
    } finally {
      headGate.release();
      await uploadsService.waitForStaleMergingRecoveryIdle();
      headSpy.mockRestore();
      recoverSpy.mockRestore();
    }
  });

  it('后台启动恢复异常完整捕获并记录脱敏日志，会话保留待后续重试', async () => {
    const { userId } = await setupAuthUser('recover_bg_error');
    const session = await seedSession(userId, {
      fileName: '后台异常.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    const sensitiveError =
      `database failure AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} ` +
      'Signature=backgroundRecoverySignatureLeak';
    const findSpy = jest
      .spyOn(prisma.uploadSession, 'findMany')
      .mockRejectedValueOnce(new Error(sensitiveError));
    try {
      await expect(startupCheckService.assertReady()).resolves.toBeUndefined();
      await uploadsService.waitForStaleMergingRecoveryIdle();
    } finally {
      findSpy.mockRestore();
    }

    const failureLog = logFieldsList().find(
      (fields) => fields.operation === 'recoverStaleMerging' && fields.outcome === 'failure',
    );
    expect(failureLog).toMatchObject({
      operation: 'recoverStaleMerging',
      source: 'startup_check',
      outcome: 'failure',
    });
    expect(typeof failureLog?.err).toBe('string');
    expect(serializedLogs()).not.toContain('backgroundRecoverySignatureLeak');
    expect(serializedLogs()).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
  });

  it('应用启动监听遇到挂起 OSS 时不阻塞监听、登录与文件列表', async () => {
    const { userId, cookie } = await setupAuthUser('recover_slow_bootstrap');
    const session = await seedSession(userId, {
      fileName: '监听慢恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const originalHead = ossFake.headObject.bind(ossFake);
    const headGate = createHeadGate();
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      headGate.signalStarted();
      await headGate.gate;
      return originalHead(input);
    });

    let secondApp: NestExpressApplication | undefined;
    try {
      const listenStartedAt = Date.now();
      secondApp = await createRecoveryApp({ ossFake, stsFake, appConfig }, 'listen');
      expect(Date.now() - listenStartedAt).toBeLessThan(1500);
      await waitForPromise(headGate.started, '等待启动钩子后台恢复发起 HeadObject');
      expect(headGate.isReleased()).toBe(false);

      const startedAt = Date.now();
      const [loginRes, listRes] = await Promise.all([
        request(secondApp.getHttpServer())
          .post('/api/auth/login')
          .send({ username: 'recover_slow_bootstrap', password: 'TestPass1' }),
        request(secondApp.getHttpServer()).get('/api/files').set('Cookie', cookie),
      ]);
      const elapsedMs = Date.now() - startedAt;
      expect(headGate.isReleased()).toBe(false);
      expect(loginRes.status).toBe(200);
      expect(listRes.status).toBe(200);
      expect(elapsedMs).toBeLessThan(1000);

      headGate.release();
      await secondApp.get(UploadsService).waitForStaleMergingRecoveryIdle();
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(await prisma.file.count()).toBe(1);
      expect(completeCalls()).toHaveLength(0);
      expect(deleteCalls()).toHaveLength(0);
    } finally {
      headGate.release();
      if (secondApp) {
        await secondApp.get(UploadsService).waitForStaleMergingRecoveryIdle();
        await secondApp.close();
      }
      headSpy.mockRestore();
    }
  });

  it('后台启动恢复与清理恢复互斥：清理等待后台恢复结束且不重复调用 OSS', async () => {
    const { userId } = await setupAuthUser('recover_cleanup_mutex');
    const session = await seedSession(userId, {
      fileName: '清理互斥恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const originalHead = ossFake.headObject.bind(ossFake);
    const headGate = createHeadGate();
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      headGate.signalStarted();
      await headGate.gate;
      return originalHead(input);
    });

    try {
      await startupCheckService.assertReady();
      await waitForPromise(headGate.started, '等待后台恢复发起 HeadObject');

      let cleanupSettled = false;
      const cleanupPromise = cleanupService.runCleanup('manual').then((stats) => {
        cleanupSettled = true;
        return stats;
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(cleanupSettled).toBe(false);
      expect(headSpy.mock.calls).toHaveLength(1);

      headGate.release();
      const stats = await cleanupPromise;
      await uploadsService.waitForStaleMergingRecoveryIdle();
      expect(stats).not.toBeNull();
      expect(stats!.failedSteps).toBe(0);
      expect(stats!.recoveredMerging).toBe(0);
      expect((await getSessionRow(session.sessionId)).status).toBe('COMPLETED');
      expect(headSpy.mock.calls).toHaveLength(1);
      expect(headCalls()).toHaveLength(1);
    } finally {
      headGate.release();
      await uploadsService.waitForStaleMergingRecoveryIdle();
      headSpy.mockRestore();
    }
  });

  it('与正常 complete 并发：进行中的合并不被恢复抢占，完成后仅一个文件', async () => {
    const { userId, cookie } = await setupAuthUser('recover_active_complete');
    const session = await seedActiveCompleteSession(userId, {
      fileName: '并发完成.pdf',
      totalSize: 10,
      chunkSize: 4,
    });

    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    let releaseComplete!: () => void;
    const completeGate = new Promise<void>((resolve) => {
      releaseComplete = resolve;
    });
    let signalCompleteStarted!: () => void;
    const completeStarted = new Promise<void>((resolve) => {
      signalCompleteStarted = resolve;
    });
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        signalCompleteStarted();
        await completeGate;
        return originalComplete(input);
      });

    try {
      const pending = request(app.getHttpServer())
        .post(`/api/uploads/${session.sessionId}/complete`)
        .set('Cookie', cookie)
        .then((res) => res);
      await completeStarted;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      // 模拟合并已超过陈旧阈值，但本进程 activeMerges 仍在处理中。
      await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${new Date(
        Date.now() - STALE_MS,
      )} WHERE id = ${session.sessionId}`;
      const headBefore = headCalls().length;
      const listBefore = listPartsCalls().length;
      const recovered = await uploadsService.recoverStaleMergingSessions();
      expect(recovered).toBe(0);
      expect(headCalls().length).toBe(headBefore);
      expect(listPartsCalls().length).toBe(listBefore);
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');

      releaseComplete();
      const res = await pending;
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        originalName: '并发完成.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'recover_active_complete',
      });
      expect(completeCalls()).toHaveLength(1);
      expect(deleteCalls()).toHaveLength(0);
      expect(await prisma.file.count()).toBe(1);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedFileId).not.toBeNull();
      expect(await getChunkCount(session.sessionId)).toBe(0);
    } finally {
      releaseComplete();
      completeSpy.mockRestore();
    }
  });

  it('与正常 complete 并发：恢复认领期间 complete 返回 409，恢复完成后重试幂等返回同一文件', async () => {
    const { userId, cookie } = await setupAuthUser('recover_vs_complete');
    const session = await seedSession(userId, {
      fileName: '恢复并发完成.pdf',
      totalSize: 10,
      chunkSize: 4,
    });
    seedMultipartForSession(session);
    seedObjectForSession(session);

    const originalHead = ossFake.headObject.bind(ossFake);
    let releaseHead!: () => void;
    const headGate = new Promise<void>((resolve) => {
      releaseHead = resolve;
    });
    let signalHeadStarted!: () => void;
    const headStarted = new Promise<void>((resolve) => {
      signalHeadStarted = resolve;
    });
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      signalHeadStarted();
      await headGate;
      return originalHead(input);
    });

    try {
      const recoveryPromise = uploadsService.recoverStaleMergingSessions();
      await headStarted;
      const duringRecovery = await request(app.getHttpServer())
        .post(`/api/uploads/${session.sessionId}/complete`)
        .set('Cookie', cookie);
      expect(duringRecovery.status).toBe(409);
      expect(duringRecovery.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

      releaseHead();
      expect(await recoveryPromise).toBe(1);
      expect(completeCalls()).toHaveLength(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedFileId).not.toBeNull();
      expect(await prisma.file.count()).toBe(1);
      const fileId = row.completedFileId as bigint;
      const callsAfterRecovery = ossFake.calls.length;

      const retry = await request(app.getHttpServer())
        .post(`/api/uploads/${session.sessionId}/complete`)
        .set('Cookie', cookie);
      expect(retry.status).toBe(200);
      expect(retry.body).toMatchObject({
        id: fileId.toString(),
        originalName: '恢复并发完成.pdf',
        size: 10,
        storageType: 'OSS',
      });
      expect(ossFake.calls.length).toBe(callsAfterRecovery);
      expect(completeCalls()).toHaveLength(0);
      expect(await prisma.file.count()).toBe(1);
    } finally {
      releaseHead();
      headSpy.mockRestore();
    }
  });
});
