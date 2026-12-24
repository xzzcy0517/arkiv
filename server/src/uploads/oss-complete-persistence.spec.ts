import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { File, FileCategory, Prisma, UploadSessionStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import {
  calculateTotalChunks,
  categoryForExtension,
  extractExtension,
  getExpectedChunkSize,
  mimeTypeForExtension,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { MAX_MERGE_NAME_CONFLICTS } from './uploads-complete-persistence';

const BUCKET = 'arkiv-complete-persistence-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tPersistPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'persist-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.persistTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'persist-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'persist-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.persist.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CRC64_HIGH = '18446744073709551614';
const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');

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

const COMPLETE_RESULT_KEYS = [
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

interface ErrorBody {
  code: string;
  message: string;
  details?: {
    reason?: string;
    storageType?: string;
    retryable?: boolean;
    [key: string]: unknown;
  };
}

interface SeededOssSession {
  sessionId: string;
  userId: bigint;
  fileName: string;
  objectKey: string;
  uploadId: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  fingerprint: string;
}

interface SeededZeroSession {
  sessionId: string;
  userId: bigint;
  fileName: string;
  objectKey: string;
  fileHash: string;
  fingerprint: string;
}

interface SeededPart {
  partNumber: number;
  etag: string;
  size: number;
  content: Buffer;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer | string): string {
  return createHash('md5').update(input).digest('hex');
}

function uniqueConstraintError(target?: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields', {
    code: 'P2002',
    clientVersion: '6.19.3-test',
    ...(target ? { meta: { target } } : {}),
  });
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

interface TxOverrides {
  onFileCreate?: (
    args: { data: Record<string, unknown> },
    proceed: () => Promise<File>,
    attempt: number,
  ) => Promise<File>;
  onSessionCompletedUpdate?: (
    args: { where: Record<string, unknown>; data: Record<string, unknown> },
    proceed: () => Promise<unknown>,
    attempt: number,
  ) => Promise<unknown>;
}

interface TxSpyStats {
  transactionCalls: number;
  fileCreateCalls: number;
  sessionCompletedUpdateCalls: number;
}

/** 代理读取模型方法时保持 this 绑定，并把反射结果收窄为安全类型。 */
function forwardProperty(target: object, prop: PropertyKey, receiver: unknown): unknown {
  const value = Reflect.get(target, prop, receiver) as unknown;
  if (typeof value === 'function') {
    return value.bind(target) as unknown;
  }
  return value;
}

/**
 * 包装 prisma.$transaction，在不改变真实事务语义的前提下拦截落库事务内的
 * file.create / uploadSession.update（仅 COMPLETED 更新），用于注入 P2002、模拟事务内失败、
 * 暂停事务观察提交前可见性与控制并发时序。
 */
function spyPersistTransactions(prisma: PrismaService, overrides: TxOverrides = {}) {
  const originalTransaction = prisma.$transaction.bind(prisma) as unknown as (
    ...args: unknown[]
  ) => unknown;
  const stats: TxSpyStats = {
    transactionCalls: 0,
    fileCreateCalls: 0,
    sessionCompletedUpdateCalls: 0,
  };
  const spy = jest.spyOn(prisma, '$transaction').mockImplementation(((...args: unknown[]) => {
    const [callback, options] = args;
    if (typeof callback !== 'function') {
      return originalTransaction(...args);
    }
    stats.transactionCalls += 1;
    return originalTransaction(async (tx: Prisma.TransactionClient) => {
      const wrapped = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop === 'file') {
            return new Proxy(target.file, {
              get(fileTarget, fileProp, fileReceiver) {
                if (fileProp === 'create') {
                  return async (createArgs: { data: Record<string, unknown> }) => {
                    stats.fileCreateCalls += 1;
                    const attempt = stats.fileCreateCalls;
                    const proceed = () =>
                      (fileTarget.create as (input: unknown) => Promise<File>).call(
                        fileTarget,
                        createArgs,
                      );
                    return overrides.onFileCreate
                      ? overrides.onFileCreate(createArgs, proceed, attempt)
                      : proceed();
                  };
                }
                return forwardProperty(fileTarget, fileProp, fileReceiver);
              },
            });
          }
          if (prop === 'uploadSession') {
            return new Proxy(target.uploadSession, {
              get(sessionTarget, sessionProp, sessionReceiver) {
                if (sessionProp === 'update') {
                  return async (updateArgs: {
                    where: Record<string, unknown>;
                    data: Record<string, unknown>;
                  }) => {
                    const proceed = () =>
                      (sessionTarget.update as (input: unknown) => Promise<unknown>).call(
                        sessionTarget,
                        updateArgs,
                      );
                    if (updateArgs.data?.status === 'COMPLETED') {
                      stats.sessionCompletedUpdateCalls += 1;
                      if (overrides.onSessionCompletedUpdate) {
                        return overrides.onSessionCompletedUpdate(
                          updateArgs,
                          proceed,
                          stats.sessionCompletedUpdateCalls,
                        );
                      }
                    }
                    return proceed();
                  };
                }
                return forwardProperty(sessionTarget, sessionProp, sessionReceiver);
              },
            });
          }
          return forwardProperty(target, prop, receiver);
        },
      });
      return (callback as (tx: Prisma.TransactionClient) => Promise<unknown>)(wrapped);
    }, options);
  }) as never);

  return { restore: () => spy.mockRestore(), stats };
}

describe('OSS 完成落库事务与同名去重（TODO 4.6）', () => {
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
        hashCrc64Ecma: content.length === 0 ? '0' : CRC64_HIGH,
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
    // 落库流程不回读对象内容，也不使用浏览器 STS 凭证。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(prisma, { username });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  function makeObjectKey(sessionId: string, fileName: string): string {
    const extension = extractExtension(fileName);
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension ? `.${extension}` : ''}`;
  }

  async function seedCompleteSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
      fileCrc64?: string;
      hashCrc64Ecma?: string;
    } = {},
  ): Promise<{ session: SeededOssSession; parts: SeededPart[] }> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '落库测试.pdf';
    const totalSize = options.totalSize ?? 10;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const extension = extractExtension(fileName);
    const objectKey = makeObjectKey(sessionId, fileName);
    const uploadId = `persist-upload-${randomUUID()}`;
    const fileCrc64 = options.fileCrc64 ?? CRC64_HIGH;
    const fileHash = sha256(`client-only-file-hash:${sessionId}`);
    const fingerprint = sha256(`client-only-fingerprint:${sessionId}`);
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
        storageType: 'OSS',
        fileCrc64,
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });

    const parts: SeededPart[] = [];
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const partNumber = chunkIndex + 1;
      const size = getExpectedChunkSize(chunkIndex, totalChunks, totalSize, chunkSize);
      const content = Buffer.alloc(size, 0x61 + chunkIndex);
      const normalizedEtag = md5(content);
      const rawEtag = `"${normalizedEtag.toUpperCase()}"`;
      parts.push({ partNumber, etag: rawEtag, size, content });
      await prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex,
          chunkSize: size,
          checksum: normalizedEtag,
          etag: normalizedEtag,
          storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
        },
      });
    }
    ossFake.seedMultipartUpload({
      objectKey,
      uploadId,
      contentType: mimeTypeForExtension(extension),
      parts,
      hashCrc64Ecma: options.hashCrc64Ecma ?? fileCrc64,
    });

    return {
      session: {
        sessionId,
        userId,
        fileName,
        objectKey,
        uploadId,
        totalSize,
        chunkSize,
        totalChunks,
        fileHash,
        fingerprint,
      },
      parts,
    };
  }

  async function seedZeroByteSession(
    userId: bigint,
    fileName = '共享空文件.pdf',
  ): Promise<SeededZeroSession> {
    const sessionId = randomUUID();
    const objectKey = makeObjectKey(sessionId, fileName);
    const fingerprint = sha256(`client-only-fingerprint:${sessionId}`);
    await prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint,
        originalName: fileName,
        totalSize: BigInt(0),
        chunkSize: 4,
        totalChunks: 0,
        fileHash: EMPTY_SHA256,
        storageType: 'OSS',
        fileCrc64: '0',
        ossUploadId: null,
        ossObjectKey: objectKey,
        ossBucket: BUCKET,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    return {
      sessionId,
      userId,
      fileName,
      objectKey,
      fileHash: EMPTY_SHA256,
      fingerprint,
    };
  }

  async function seedExistingFile(
    userId: bigint,
    uploaderUsername: string,
    options: { originalName: string; storageType?: 'LOCAL' | 'OSS'; storageKey?: string },
  ): Promise<File> {
    const extension = extractExtension(options.originalName);
    return prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType: options.storageType ?? 'LOCAL',
        storageKey: options.storageKey ?? `local-existing-${randomUUID()}`,
        extension,
        category: categoryForExtension(extension),
        mimeType: mimeTypeForExtension(extension),
        size: BigInt(1),
        fingerprint: sha256(`existing-fingerprint:${options.originalName}`),
        fileHash: sha256(`existing-file:${options.originalName}`),
        uploaderId: userId,
        uploaderUsername,
      },
    });
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  function completeCalls() {
    return ossFake.calls.filter((call) => call.operation === 'completeMultipartUpload');
  }

  function deleteCalls() {
    return ossFake.calls.filter((call) => call.operation === 'deleteObject');
  }

  function ossOperations(): string[] {
    return ossFake.calls.map((call) => call.operation);
  }

  async function getSessionRow(sessionId: string) {
    return prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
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

  function expectNoInternalLeak(
    body: unknown,
    session: { objectKey: string; uploadId?: string },
  ): void {
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(session.objectKey);
    if (session.uploadId) {
      expect(serialized).not.toContain(session.uploadId);
    }
    expect(serialized).not.toContain(BUCKET);
    if (typeof body === 'object' && body !== null) {
      for (const forbidden of [
        'storageKey',
        'objectKey',
        'ossObjectKey',
        'ossUploadId',
        'ossBucket',
        'uploadId',
      ]) {
        expect(body).not.toHaveProperty(forbidden);
      }
    }
  }

  it('校验通过后同一事务落库：文件字段/上传人快照/会话 COMPLETED/分片清理正确，重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('persist_ok');
    const { session, parts } = await seedCompleteSession(userId, {
      fileName: '项目计划.docx',
      totalSize: 10,
      chunkSize: 4,
    });
    const expectedExtension = 'docx';
    const expectedMime = mimeTypeForExtension(expectedExtension);
    expect(expectedMime).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(COMPLETE_RESULT_KEYS);
    expect(body).toMatchObject({
      originalName: '项目计划.docx',
      extension: expectedExtension,
      category: FileCategory.WORD,
      mimeType: expectedMime,
      size: 10,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'persist_ok',
    });
    expect(typeof body.uploadedAt).toBe('string');
    expect(typeof body.createdAt).toBe('string');
    expect(new Date(String(body.uploadedAt)).toISOString()).toBe(body.uploadedAt);
    expect(new Date(String(body.createdAt)).toISOString()).toBe(body.createdAt);
    expectNoInternalLeak(body, session);

    expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);
    expect(completeCalls()).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey)).toEqual(
      Buffer.concat(parts.map((part) => part.content)),
    );

    const fileRow = await prisma.file.findUniqueOrThrow({
      where: { id: BigInt(String(body.id)) },
    });
    expect(fileRow).toMatchObject({
      originalName: '项目计划.docx',
      storageType: 'OSS',
      storageKey: session.objectKey,
      extension: expectedExtension,
      category: FileCategory.WORD,
      mimeType: expectedMime,
      uploaderId: userId,
      uploaderUsername: 'persist_ok',
      fingerprint: session.fingerprint,
      fileHash: session.fileHash,
    });
    expect(fileRow.size).toBe(BigInt(10));
    expect(fileRow.uploadedAt.toISOString()).toBe(body.uploadedAt);
    expect(fileRow.createdAt.toISOString()).toBe(body.createdAt);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(fileRow.id);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(await prisma.file.count()).toBe(1);

    const completedLog = logFieldsList().find(
      (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'completed',
    );
    expect(completedLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      fileId: fileRow.id.toString(),
      totalSize: 10,
      totalChunks: 3,
      contentType: expectedMime,
    });

    // 重复 complete：幂等返回同一文件，不访问 OSS、不产生重复记录、不改变会话时间线。
    const callsAfterFirst = ossFake.calls.length;
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(res.body);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(1);
    const rowAfterRetry = await getSessionRow(session.sessionId);
    expect(rowAfterRetry.status).toBe(UploadSessionStatus.COMPLETED);
    expect(rowAfterRetry.completedFileId).toBe(fileRow.id);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('同名文件已存在：自动重命名为 报告(1).pdf，跨存储类型原文件保持不变', async () => {
    const { userId, cookie } = await setupUser('persist_dedupe');
    const existing = await seedExistingFile(userId, 'persist_dedupe', {
      originalName: '报告.pdf',
    });
    const { session } = await seedCompleteSession(userId, { fileName: '报告.pdf' });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: '报告(1).pdf',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      size: 10,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'persist_dedupe',
    });
    expectNoInternalLeak(body, session);

    const files = await prisma.file.findMany({ orderBy: { id: 'asc' } });
    expect(files).toHaveLength(2);
    expect(files.map((file) => file.originalName).sort()).toEqual(['报告(1).pdf', '报告.pdf']);
    const created = files.find((file) => file.originalName === '报告(1).pdf');
    expect(created).toBeDefined();
    expect(created).toMatchObject({
      storageType: 'OSS',
      storageKey: session.objectKey,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      fingerprint: session.fingerprint,
      fileHash: session.fileHash,
      uploaderId: userId,
      uploaderUsername: 'persist_dedupe',
    });
    expect(created?.size).toBe(BigInt(10));
    // 既有文件记录不受新上传影响。
    const existingAfter = await prisma.file.findUniqueOrThrow({ where: { id: existing.id } });
    expect(existingAfter).toEqual(existing);

    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(created?.id ?? null);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('唯一约束 P2002 冲突：事务回滚后有限重试，自动改用 竞争报告(1).pdf', async () => {
    const { userId, cookie } = await setupUser('persist_p2002_retry');
    const { session } = await seedCompleteSession(userId, { fileName: '竞争报告.pdf' });

    let injectedConflict = false;
    const tx = spyPersistTransactions(prisma, {
      onFileCreate: async (args, proceed, attempt) => {
        if (attempt === 1) {
          // 模拟另一个并发完成请求抢先提交了同名文件：外部连接真实写入后本事务收到 P2002。
          const name = String(args.data.originalName);
          const extension = extractExtension(name);
          await prisma.file.create({
            data: {
              originalName: name,
              storageType: 'LOCAL',
              storageKey: `concurrent-winner-${randomUUID()}`,
              extension,
              category: categoryForExtension(extension),
              mimeType: mimeTypeForExtension(extension),
              size: BigInt(1),
              fingerprint: sha256('concurrent-winner-fingerprint'),
              fileHash: sha256('concurrent-winner-file'),
              uploaderId: userId,
              uploaderUsername: 'persist_p2002_retry',
            },
          });
          injectedConflict = true;
          throw uniqueConstraintError('files_original_name_key');
        }
        return proceed();
      },
    });

    let res;
    try {
      res = await completeRequest(cookie, session.sessionId);
    } finally {
      tx.restore();
    }
    expect(injectedConflict).toBe(true);
    expect(tx.stats.fileCreateCalls).toBe(2);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '竞争报告(1).pdf',
      extension: 'pdf',
      category: FileCategory.PDF,
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'persist_p2002_retry',
    });
    expectNoInternalLeak(res.body, session);

    const files = await prisma.file.findMany({ orderBy: { id: 'asc' } });
    expect(files.map((file) => file.originalName).sort()).toEqual([
      '竞争报告(1).pdf',
      '竞争报告.pdf',
    ]);
    const created = files.find((file) => file.originalName === '竞争报告(1).pdf');
    expect(created).toMatchObject({
      storageType: 'OSS',
      storageKey: session.objectKey,
      uploaderId: userId,
      uploaderUsername: 'persist_p2002_retry',
    });
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(created?.id ?? null);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(completeCalls()).toHaveLength(1);
    expect(deleteCalls()).toHaveLength(0);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
  });

  it('事务内更新会话失败：files 插入整体回滚无半成品，保留对象回退 ACTIVE，重试不重复合并成功', async () => {
    const { userId, cookie } = await setupUser('persist_tx_rollback');
    const { session } = await seedCompleteSession(userId, { fileName: '事务回滚.pdf' });

    let failOnce = true;
    const tx = spyPersistTransactions(prisma, {
      onSessionCompletedUpdate: async (_args, proceed) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('simulated session update failure inside transaction');
        }
        return proceed();
      },
    });

    try {
      const first = await completeRequest(cookie, session.sessionId);
      expect(first.status).toBe(502);
      const body = first.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'OSS_COMPLETE_FAILED',
        details: { reason: 'persist_failed', storageType: 'OSS', retryable: true },
      });
      expectNoInternalLeak(body, session);

      // files 已插入但随事务回滚：外部不可见、无半成品记录；会话回退 ACTIVE、分片保留。
      expect(tx.stats.fileCreateCalls).toBe(1);
      expect(tx.stats.sessionCompletedUpdateCalls).toBe(1);
      expect(await prisma.file.count()).toBe(0);
      expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.ACTIVE);
      expect((await getSessionRow(session.sessionId)).completedFileId).toBeNull();
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
      // 已合并对象保留用于重试幂等复用，不重复合并、不删除。
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(deleteCalls()).toHaveLength(0);
      expect(completeCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual(['listParts', 'completeMultipartUpload', 'headObject']);

      const persistLog = logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'persist_failed',
      );
      expect(persistLog).toMatchObject({ keptObject: true, retryable: true });

      // 重试：经对象已存在路径复用同一对象落库，不再次调用 CompleteMultipartUpload。
      const retry = await completeRequest(cookie, session.sessionId);
      expect(retry.status).toBe(200);
      expect(retry.body).toMatchObject({
        originalName: '事务回滚.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'persist_tx_rollback',
      });
      expectNoInternalLeak(retry.body, session);
      expect(tx.stats.fileCreateCalls).toBe(2);
      expect(tx.stats.sessionCompletedUpdateCalls).toBe(2);
      expect(completeCalls()).toHaveLength(1);
      expect(deleteCalls()).toHaveLength(0);
      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'listParts',
        'headObject',
      ]);
      expect(await prisma.file.count()).toBe(1);
      const created = await prisma.file.findFirstOrThrow();
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.COMPLETED);
      expect(row.completedFileId).toBe(created.id);
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    } finally {
      tx.restore();
    }
  });

  it('提交前文件不可见；持久化事务期间并发 complete 返回 409，完成后幂等返回同一文件', async () => {
    const { userId, cookie } = await setupUser('persist_visibility');
    const { session } = await seedCompleteSession(userId, { fileName: '可见性.pdf' });

    const createdSignal = deferred<void>();
    const gate = deferred<void>();
    const tx = spyPersistTransactions(prisma, {
      onFileCreate: async (_args, proceed, attempt) => {
        const file = await proceed();
        if (attempt === 1) {
          createdSignal.resolve();
          await gate.promise;
        }
        return file;
      },
    });

    try {
      const firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await createdSignal.promise;

      // 事务尚未提交：其他连接看不到 files 记录；会话仍 MERGING、分片尚未清理。
      expect(await prisma.file.count()).toBe(0);
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect(tx.stats.fileCreateCalls).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      expect(await prisma.file.count()).toBe(0);

      gate.resolve();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      const body = first.body as { id: string; originalName: string; storageType: string };
      expect(body).toMatchObject({
        originalName: '可见性.pdf',
        storageType: 'OSS',
      });
      expectNoInternalLeak(first.body, session);
      expect(await prisma.file.count()).toBe(1);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.COMPLETED);
      expect(row.completedFileId).toBe(BigInt(body.id));
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

      const callsAfterFirst = ossFake.calls.length;
      const third = await completeRequest(cookie, session.sessionId);
      expect(third.status).toBe(200);
      expect((third.body as { id: string }).id).toBe(body.id);
      expect(ossFake.calls.length).toBe(callsAfterFirst);
      expect(await prisma.file.count()).toBe(1);
    } finally {
      gate.resolve();
      tx.restore();
    }
  });

  it('同名冲突重试耗尽：返回明确错误、无半成品，保留对象回退 ACTIVE 后可重试成功', async () => {
    const { userId, cookie } = await setupUser('persist_name_exhausted');
    const { session } = await seedCompleteSession(userId, { fileName: '饱和名称.pdf' });

    let failRemaining = MAX_MERGE_NAME_CONFLICTS;
    const tx = spyPersistTransactions(prisma, {
      onFileCreate: async (_args, proceed) => {
        if (failRemaining > 0) {
          failRemaining -= 1;
          throw uniqueConstraintError('files_original_name_key');
        }
        return proceed();
      },
    });

    try {
      const first = await completeRequest(cookie, session.sessionId);
      expect(first.status).toBe(409);
      const body = first.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'name_conflict_exhausted', retryable: true },
      });
      expectNoInternalLeak(body, session);
      expect(tx.stats.fileCreateCalls).toBe(MAX_MERGE_NAME_CONFLICTS);
      expect(await prisma.file.count()).toBe(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.ACTIVE);
      expect(row.completedFileId).toBeNull();
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(deleteCalls()).toHaveLength(0);
      const persistLog = logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'persist_failed',
      );
      expect(persistLog).toMatchObject({
        reason: 'name_conflict_exhausted',
        keptObject: true,
        retryable: true,
      });

      // 释放冲突后重试：对象已存在，不重复合并，走同一对象完成落库。
      failRemaining = 0;
      const retry = await completeRequest(cookie, session.sessionId);
      expect(retry.status).toBe(200);
      expect(retry.body).toMatchObject({
        originalName: '饱和名称.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'persist_name_exhausted',
      });
      expectNoInternalLeak(retry.body, session);
      expect(completeCalls()).toHaveLength(1);
      expect(deleteCalls()).toHaveLength(0);
      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'listParts',
        'headObject',
      ]);
      expect(await prisma.file.count()).toBe(1);
      const created = await prisma.file.findFirstOrThrow();
      const finalRow = await getSessionRow(session.sessionId);
      expect(finalRow.status).toBe(UploadSessionStatus.COMPLETED);
      expect(finalRow.completedFileId).toBe(created.id);
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    } finally {
      tx.restore();
    }
  });

  it('两个 OSS 会话并发完成同名文件：唯一冲突重试后分别落库 并发报告.pdf 与 并发报告(1).pdf', async () => {
    const { userId, cookie } = await setupUser('persist_concurrent_names');
    const firstSeed = await seedCompleteSession(userId, { fileName: '并发报告.pdf' });
    const secondSeed = await seedCompleteSession(userId, { fileName: '并发报告.pdf' });
    expect(firstSeed.session.objectKey).not.toBe(secondSeed.session.objectKey);

    let readyCount = 0;
    let resolveBothReady!: () => void;
    const bothReady = new Promise<void>((resolve) => {
      resolveBothReady = resolve;
    });
    const gate = deferred<void>();
    const tx = spyPersistTransactions(prisma, {
      onFileCreate: async (_args, proceed, attempt) => {
        if (attempt <= 2) {
          readyCount += 1;
          if (readyCount === 2) {
            resolveBothReady();
          }
          await bothReady;
          await gate.promise;
        }
        return proceed();
      },
    });

    try {
      const firstPromise = completeRequest(cookie, firstSeed.session.sessionId).then((res) => res);
      const secondPromise = completeRequest(cookie, secondSeed.session.sessionId).then(
        (res) => res,
      );
      await bothReady;
      expect(tx.stats.fileCreateCalls).toBe(2);
      expect(await prisma.file.count()).toBe(0);
      gate.resolve();

      const [first, second] = await Promise.all([firstPromise, secondPromise]);
      expect([first.status, second.status]).toEqual([200, 200]);
      const names = [
        (first.body as { originalName: string }).originalName,
        (second.body as { originalName: string }).originalName,
      ].sort();
      expect(names).toEqual(['并发报告(1).pdf', '并发报告.pdf']);

      const files = await prisma.file.findMany({ orderBy: { id: 'asc' } });
      expect(files).toHaveLength(2);
      expect(files.map((file) => file.originalName).sort()).toEqual(names);
      for (const file of files) {
        expect(file.storageType).toBe('OSS');
        expect(file.size).toBe(BigInt(10));
        expect(file.uploaderId).toBe(userId);
        expect(file.uploaderUsername).toBe('persist_concurrent_names');
      }

      const firstRow = await getSessionRow(firstSeed.session.sessionId);
      const secondRow = await getSessionRow(secondSeed.session.sessionId);
      expect(firstRow.status).toBe(UploadSessionStatus.COMPLETED);
      expect(secondRow.status).toBe(UploadSessionStatus.COMPLETED);
      expect(firstRow.completedFileId).not.toBeNull();
      expect(secondRow.completedFileId).not.toBeNull();
      expect(firstRow.completedFileId).not.toBe(secondRow.completedFileId);
      const firstFile = files.find((file) => file.id === firstRow.completedFileId);
      const secondFile = files.find((file) => file.id === secondRow.completedFileId);
      expect(firstFile?.storageKey).toBe(firstSeed.session.objectKey);
      expect(secondFile?.storageKey).toBe(secondSeed.session.objectKey);
      expect(ossFake.hasObject(firstSeed.session.objectKey)).toBe(true);
      expect(ossFake.hasObject(secondSeed.session.objectKey)).toBe(true);
      expect(await prisma.uploadChunk.count()).toBe(0);
      expect(completeCalls()).toHaveLength(2);
      expect(deleteCalls()).toHaveLength(0);
      // 两次事务首轮均写入同名，至少有一个触发 P2002 后重试。
      expect(tx.stats.fileCreateCalls).toBeGreaterThanOrEqual(3);
    } finally {
      gate.resolve();
      tx.restore();
    }
  });

  it('存储键唯一冲突：不重试、不删除已被引用的对象、不产生半成品文件', async () => {
    const { userId, cookie } = await setupUser('persist_storage_key');
    const { session } = await seedCompleteSession(userId, { fileName: '新文件.pdf' });
    const existing = await seedExistingFile(userId, 'persist_storage_key', {
      originalName: '既有记录.pdf',
      storageType: 'OSS',
      storageKey: session.objectKey,
    });

    const tx = spyPersistTransactions(prisma);
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(409);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'storage_key_conflict', retryable: false },
      });
      expectNoInternalLeak(body, session);
      expect(tx.stats.fileCreateCalls).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      // 该对象键已由既有 files 记录引用，失败时绝不能删除对象。
      expect(deleteCalls()).toHaveLength(0);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      const files = await prisma.file.findMany();
      expect(files).toHaveLength(1);
      expect(files[0]).toMatchObject({
        id: existing.id,
        originalName: '既有记录.pdf',
        storageKey: session.objectKey,
      });
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.ACTIVE);
      expect(row.completedFileId).toBeNull();
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
      const persistLog = logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'persist_failed',
      );
      expect(persistLog).toMatchObject({
        reason: 'storage_key_conflict',
        keptObject: true,
        retryable: false,
      });
    } finally {
      tx.restore();
    }
  });

  it('会话在落库前被取消：事务回滚、清理已合并对象、保留 CANCELED 且无文件记录', async () => {
    const { userId, cookie } = await setupUser('persist_canceled');
    const { session } = await seedCompleteSession(userId, { fileName: '取消落库.pdf' });

    const headStarted = deferred<void>();
    const headGate = deferred<void>();
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      headStarted.resolve();
      await headGate.promise;
      return originalHead(input);
    });

    try {
      const pending = completeRequest(cookie, session.sessionId).then((res) => res);
      await headStarted.promise;
      expect((await getSessionRow(session.sessionId)).status).toBe('MERGING');
      await prisma.uploadSession.update({
        where: { id: session.sessionId },
        data: { status: 'CANCELED' },
      });
      headGate.resolve();
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'session_changed' },
      });
      expectNoInternalLeak(res.body, session);
      expect(await prisma.file.count()).toBe(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe('CANCELED');
      expect(row.completedFileId).toBeNull();
      expect(ossFake.hasObject(session.objectKey)).toBe(false);
      expect(deleteCalls()).toHaveLength(1);
      expect(completeCalls()).toHaveLength(1);
      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'deleteObject',
      ]);
    } finally {
      headGate.resolve();
      headSpy.mockRestore();
    }
  });

  it('0 字节共用落库路径无回归：同名重命名、会话完成、分片清理与重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('persist_zero_shared');
    await seedExistingFile(userId, 'persist_zero_shared', {
      originalName: '共享空文件.pdf',
    });
    const session = await seedZeroByteSession(userId, '共享空文件.pdf');

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(COMPLETE_RESULT_KEYS);
    expect(body).toMatchObject({
      originalName: '共享空文件(1).pdf',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'persist_zero_shared',
    });
    expectNoInternalLeak(body, session);

    const files = await prisma.file.findMany({ orderBy: { id: 'asc' } });
    expect(files).toHaveLength(2);
    const created = files.find((file) => file.originalName === '共享空文件(1).pdf');
    expect(created).toMatchObject({
      storageType: 'OSS',
      storageKey: session.objectKey,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      fingerprint: session.fingerprint,
      fileHash: EMPTY_SHA256,
      uploaderId: userId,
      uploaderUsername: 'persist_zero_shared',
    });
    expect(created?.size).toBe(BigInt(0));
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(created?.id ?? null);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(ossOperations()).toEqual(['putObject', 'headObject']);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey)?.length).toBe(0);

    const callsAfterFirst = ossFake.calls.length;
    const retry = await completeRequest(cookie, session.sessionId);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(res.body);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(2);
  });
});
