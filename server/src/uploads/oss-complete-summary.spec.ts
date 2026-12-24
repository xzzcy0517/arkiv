import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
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
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import { createOssClientError } from '../storage/oss/oss-client.errors';
import { OSS_CLIENT, type OssCompleteMultipartUploadInput } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { CleanupService } from '../tasks/cleanup.service';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { UploadsService } from './uploads.service';

const BUCKET = 'arkiv-complete-summary-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tCompleteSummaryPermanentKeyId';
const PERMANENT_ACCESS_KEY_SECRET = 'summary-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.completeSummaryTempKeyId';
const TEMP_ACCESS_KEY_SECRET = 'summary-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'summary-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.complete-summary.example.com';
const UPLOAD_PREFIX = 'dev/';
const FIXED_NOW = new Date('2026-12-24T02:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const CHUNK_SIZE = 100 * 1024;
const CRC64_HIGH = '18446744073709551614';
const CRC64_OTHER = '18446744073709551615';
const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');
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
  CHUNK_SIZE: String(CHUNK_SIZE),
};

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';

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
    [key: string]: unknown;
  };
}

interface SeededOssSession {
  sessionId: string;
  userId: bigint;
  fileName: string;
  objectKey: string;
  uploadId: string | null;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  fingerprint: string;
  fileCrc64: string | null;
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

async function readStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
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

function forwardProperty(target: object, prop: PropertyKey, receiver: unknown): unknown {
  const value = Reflect.get(target, prop, receiver) as unknown;
  if (typeof value === 'function') {
    return (value as (...args: unknown[]) => unknown).bind(target);
  }
  return value;
}

/**
 * 在真实落库事务内注入一次失败（发生在 files 插入之后、会话更新时），用于验证事务整体回滚、
 * 无半成品文件、会话回退 ACTIVE 以及错误日志脱敏；其余事务原样透传。
 */
function spyFailCompletedSessionUpdate(
  prisma: PrismaService,
  errorMessage: string,
): { restore: () => void; failed: () => boolean } {
  let failed = false;
  const originalTransaction = prisma.$transaction.bind(prisma) as unknown as (
    ...args: unknown[]
  ) => unknown;
  const spy = jest.spyOn(prisma, '$transaction').mockImplementation(((...args: unknown[]) => {
    const [callback, options] = args;
    if (typeof callback !== 'function') {
      return originalTransaction(...args);
    }
    return originalTransaction(async (tx: Prisma.TransactionClient) => {
      const wrapped = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop === 'uploadSession') {
            return new Proxy(target.uploadSession, {
              get(sessionTarget, sessionProp, sessionReceiver) {
                if (sessionProp === 'update') {
                  return async (updateArgs: { data?: Record<string, unknown> }) => {
                    if (!failed && updateArgs.data?.status === UploadSessionStatus.COMPLETED) {
                      failed = true;
                      throw new Error(errorMessage);
                    }
                    const update = Reflect.get(
                      sessionTarget,
                      sessionProp,
                      sessionReceiver,
                    ) as unknown as (input: unknown) => Promise<unknown>;
                    return update.call(sessionTarget, updateArgs);
                  };
                }
                return forwardProperty(sessionTarget, sessionProp, sessionReceiver);
              },
            });
          }
          return forwardProperty(target, prop, receiver);
        },
      });
      return (callback as (client: Prisma.TransactionClient) => Promise<unknown>)(wrapped);
    }, options);
  }) as never);
  return { restore: () => spy.mockRestore(), failed: () => failed };
}

/**
 * TODO 4.8 OSS 完成合并自动化测试汇总：以黑盒 HTTP/服务入口覆盖完成、异常与恢复全链路：
 * 正常多分片、0 字节、缺片/坏片、CRC64/大小不一致、Complete 超时/不确定结果、NoSuchUpload、
 * 重复/并发 complete、同名并发去重、事务失败回滚、MERGING 恢复四分支与本地 complete 回归；
 * 统一断言失败场景无半成品文件、会话可恢复、异常对象清理/可被清理以及日志脱敏。
 */
describe('OSS 完成合并全链路自动化测试汇总（TODO 4.8）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let uploadsService: UploadsService;
  let cleanupService: CleanupService;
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
    uploadsService = app.get(UploadsService);
    cleanupService = app.get(CleanupService);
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
    // 完成合并/恢复流程绝不回读对象内容；所有测试的日志都不得泄露永久/临时凭证与签名。
    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(0);
    expectNoCredentialLeaks(serializedLogs());
  });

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

  function makeObjectKey(sessionId: string, fileName: string): string {
    const extension = extractExtension(fileName);
    return `${UPLOAD_PREFIX}files/${sessionId}/${randomUUID()}${extension ? `.${extension}` : ''}`;
  }

  function metadata(fileName: string, content: Buffer, options: { fileCrc64?: string } = {}) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
    return {
      fileName,
      totalSize: content.length,
      fingerprint,
      fileHash,
      ...(options.fileCrc64 !== undefined ? { fileCrc64: options.fileCrc64 } : {}),
    };
  }

  function buildParts(
    totalSize: number,
    chunkSize: number,
  ): {
    totalChunks: number;
    parts: SeededPart[];
    content: Buffer;
  } {
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const parts: SeededPart[] = [];
    const contents: Buffer[] = [];
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const size = getExpectedChunkSize(chunkIndex, totalChunks, totalSize, chunkSize);
      const content = Buffer.alloc(size, 0x61 + (chunkIndex % 26));
      const normalized = md5(content);
      contents.push(content);
      parts.push({
        partNumber: chunkIndex + 1,
        etag: `"${normalized.toUpperCase()}"`,
        size,
        content,
      });
    }
    return { totalChunks, parts, content: Buffer.concat(contents) };
  }

  async function seedOssSession(
    userId: bigint,
    options: {
      fileName?: string;
      totalSize?: number;
      chunkSize?: number;
      fileCrc64?: string | null;
      hashCrc64Ecma?: string | null;
      fingerprint?: string;
      fileHash?: string;
      status?: SessionStatus;
      uploadId?: string | null;
      registerMultipart?: boolean;
      ossPartNumbers?: number[];
      contentType?: string;
      updatedAt?: Date;
    } = {},
  ): Promise<{ session: SeededOssSession; parts: SeededPart[] }> {
    const sessionId = randomUUID();
    const fileName = options.fileName ?? '汇总测试.pdf';
    const totalSize = options.totalSize ?? 10;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const objectKey = makeObjectKey(sessionId, fileName);
    const uploadId =
      options.uploadId === undefined
        ? totalChunks > 0
          ? `summary-upload-${randomUUID()}`
          : null
        : options.uploadId;
    const fileHash = options.fileHash ?? sha256(`file:${sessionId}`);
    const fingerprint = options.fingerprint ?? sha256(`fingerprint:${sessionId}`);
    const fileCrc64 =
      options.fileCrc64 === undefined ? (totalSize === 0 ? '0' : CRC64_HIGH) : options.fileCrc64;
    const extension = extractExtension(fileName);
    const contentType = options.contentType ?? mimeTypeForExtension(extension);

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
        ossBucket: objectKey ? BUCKET : null,
        status: options.status ?? 'ACTIVE',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    if (options.updatedAt) {
      await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${options.updatedAt} WHERE id = ${sessionId}`;
    }

    const { parts } = buildParts(totalSize, chunkSize);
    for (const part of parts) {
      const chunkIndex = part.partNumber - 1;
      const normalizedEtag = md5(part.content);
      await prisma.uploadChunk.create({
        data: {
          sessionId,
          chunkIndex,
          chunkSize: part.size,
          checksum: normalizedEtag,
          etag: normalizedEtag,
          storageKey: `oss-parts/${sessionId}/${chunkIndex}`,
        },
      });
    }

    if (totalChunks > 0 && uploadId && options.registerMultipart !== false) {
      const seededNumbers = new Set(options.ossPartNumbers ?? parts.map((part) => part.partNumber));
      const seededParts = parts.filter((part) => seededNumbers.has(part.partNumber));
      const hashCrc64Ecma = options.hashCrc64Ecma === undefined ? fileCrc64 : options.hashCrc64Ecma;
      ossFake.seedMultipartUpload({
        objectKey,
        uploadId,
        contentType,
        parts: seededParts.map((part) => ({
          partNumber: part.partNumber,
          etag: part.etag,
          size: part.size,
          content: part.content,
        })),
        ...(hashCrc64Ecma !== null ? { hashCrc64Ecma } : {}),
      });
    }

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
        fileCrc64,
      },
      parts,
    };
  }

  function seedObjectForSession(
    session: SeededOssSession,
    overrides: {
      content?: Buffer;
      contentLength?: number;
      contentType?: string;
      hashCrc64Ecma?: string | null;
    } = {},
  ): void {
    const content = overrides.content ?? Buffer.alloc(session.totalSize, 0x63);
    const hashCrc64Ecma =
      overrides.hashCrc64Ecma === undefined ? session.fileCrc64 : overrides.hashCrc64Ecma;
    ossFake.seedObject({
      objectKey: session.objectKey,
      content,
      contentType:
        overrides.contentType ?? mimeTypeForExtension(extractExtension(session.fileName)),
      ...(overrides.contentLength !== undefined ? { contentLength: overrides.contentLength } : {}),
      ...(hashCrc64Ecma !== null ? { hashCrc64Ecma } : {}),
    });
  }

  async function seedExistingFile(
    userId: bigint,
    username: string,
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
        size: BigInt(10),
        fingerprint: sha256(`existing-fp:${options.originalName}`),
        fileHash: sha256(`existing-hash:${options.originalName}`),
        uploaderId: userId,
        uploaderUsername: username,
      },
    });
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  function initRequest(cookie: string, body: Record<string, unknown>) {
    return request(app.getHttpServer()).post('/api/uploads/init').set('Cookie', cookie).send(body);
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

  function putLocalChunk(cookie: string, sessionId: string, index: number, data: Buffer) {
    return request(app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/${index}`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(data))
      .send(data);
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

  async function getChunkIndexes(sessionId: string): Promise<number[]> {
    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    return rows.map((row) => row.chunkIndex);
  }

  async function listTmp(): Promise<string[]> {
    return readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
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
    session: { objectKey: string | null; uploadId: string | null },
  ): void {
    const serialized = JSON.stringify(body);
    if (session.objectKey) {
      expect(serialized).not.toContain(session.objectKey);
    }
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

  it('正常多分片完成（init → 直传上报 → complete）：文件/会话/对象一致，重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('summary_e2e_ok');
    await setStorageMode('OSS');
    const content = Buffer.alloc(CHUNK_SIZE * 2 + 1234, 0x41);
    const body = metadata('端到端汇总.pdf', content, { fileCrc64: CRC64_HIGH });

    const init = await initRequest(cookie, body);
    expect(init.status).toBe(200);
    expect(init.headers['cache-control']).toBe('no-store');
    const initBody = init.body as {
      sessionId: string;
      storageType: string;
      status: string;
      chunkSize: number;
      totalChunks: number;
      uploadedChunks: number[];
      missingChunks: number[];
      oss?: { uploadId: string | null; objectKey: string };
    };
    expect(initBody).toMatchObject({
      storageType: 'OSS',
      status: 'created',
      chunkSize: CHUNK_SIZE,
      totalChunks: 3,
      uploadedChunks: [],
      missingChunks: [0, 1, 2],
    });
    expect(stsFake.calls.length).toBeGreaterThan(0);
    const stsCallsAfterInit = stsFake.calls.length;

    const sessionRow = await getSessionRow(initBody.sessionId);
    expect(sessionRow).toMatchObject({
      storageType: 'OSS',
      status: 'ACTIVE',
      totalChunks: 3,
      ossBucket: BUCKET,
      fileCrc64: CRC64_HIGH,
      fileHash: body.fileHash,
      fingerprint: body.fingerprint,
    });
    const objectKey = sessionRow.ossObjectKey as string;
    const uploadId = sessionRow.ossUploadId as string;
    expect(objectKey).toMatch(new RegExp(`^dev/files/${initBody.sessionId}/[0-9a-f-]{36}\\.pdf$`));
    expect(uploadId.length).toBeGreaterThan(0);

    const parts: Array<{ partNumber: number; size: number; etag: string; content: Buffer }> = [];
    for (let chunkIndex = 0; chunkIndex < initBody.totalChunks; chunkIndex += 1) {
      const chunkContent = content.subarray(
        chunkIndex * CHUNK_SIZE,
        Math.min((chunkIndex + 1) * CHUNK_SIZE, content.length),
      );
      const digest = md5(chunkContent);
      const rawEtag = `"${digest.toUpperCase()}"`;
      const part = {
        partNumber: chunkIndex + 1,
        size: chunkContent.length,
        etag: rawEtag,
        content: chunkContent,
      };
      parts.push(part);
      // 模拟浏览器 STS 直传 OSS：ETag 保留带引号大写原始值，上报携带核对后的元数据。
      ossFake.addUploadPart(uploadId, part);
      const reported = await reportPartRequest(cookie, initBody.sessionId, chunkIndex, {
        size: part.size,
        checksum: digest,
        etag: rawEtag,
      });
      expect(reported.status).toBe(200);
    }
    expect(await prisma.uploadChunk.count({ where: { sessionId: initBody.sessionId } })).toBe(3);

    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        const result = await originalComplete(input);
        // 模拟真实 OSS Complete 响应携带 x-oss-hash-crc64ecma。
        return { ...result, hashCrc64Ecma: CRC64_HIGH };
      });
    let res;
    try {
      res = await completeRequest(cookie, initBody.sessionId);
      expect(res.status).toBe(200);
      const completeBody = res.body as Record<string, unknown>;
      expect(Object.keys(completeBody).sort()).toEqual(COMPLETE_RESULT_KEYS);
      expect(completeBody).toMatchObject({
        originalName: '端到端汇总.pdf',
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: content.length,
        storageType: 'OSS',
        uploaderId: userId.toString(),
        uploaderUsername: 'summary_e2e_ok',
      });
      expectNoInternalLeak(completeBody, { objectKey, uploadId });

      expect(completeCalls()).toHaveLength(1);
      const completeInput = completeCalls()[0]?.input as OssCompleteMultipartUploadInput;
      expect(completeInput.parts).toEqual(
        parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })),
      );
      expect(ossOperations()).toEqual([
        'initiateMultipartUpload',
        'listParts',
        'completeMultipartUpload',
        'headObject',
      ]);
      expect(ossFake.hasObject(objectKey)).toBe(true);
      expect(ossFake.getStoredObjectContent(objectKey)?.equals(content)).toBe(true);
      expect(stsFake.calls).toHaveLength(stsCallsAfterInit);

      const fileRow = await prisma.file.findUniqueOrThrow({
        where: { id: BigInt(String(completeBody.id)) },
      });
      expect(fileRow).toMatchObject({
        originalName: '端到端汇总.pdf',
        storageType: 'OSS',
        storageKey: objectKey,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        fingerprint: body.fingerprint,
        fileHash: body.fileHash,
        uploaderId: userId,
        uploaderUsername: 'summary_e2e_ok',
      });
      expect(fileRow.size).toBe(BigInt(content.length));

      const row = await getSessionRow(initBody.sessionId);
      expect(row.status).toBe(UploadSessionStatus.COMPLETED);
      expect(row.completedFileId).toBe(fileRow.id);
      expect(await prisma.uploadChunk.count({ where: { sessionId: initBody.sessionId } })).toBe(0);

      const completedLog = logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'completed',
      );
      expect(completedLog).toMatchObject({
        storageType: 'OSS',
        sessionId: initBody.sessionId,
        objectKey,
        fileId: fileRow.id.toString(),
        totalSize: content.length,
        totalChunks: 3,
        contentType: 'application/pdf',
      });
    } finally {
      completeSpy.mockRestore();
    }

    // 重复 complete：幂等返回同一文件，不再访问 OSS，不产生重复记录。
    const callsAfterFirst = ossFake.calls.length;
    const repeated = await completeRequest(cookie, initBody.sessionId);
    expect(repeated.status).toBe(200);
    expect(repeated.body).toEqual(res.body);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(1);
  });

  it('0 字节 OSS 会话完成：走 PutObject 不调用分片合并，重复 complete 幂等', async () => {
    const { userId, cookie } = await setupUser('summary_zero_ok');
    await setStorageMode('OSS');
    const body = metadata('初始化空文件.txt', Buffer.alloc(0), { fileCrc64: '0' });

    const init = await initRequest(cookie, body);
    expect(init.status).toBe(200);
    const initBody = init.body as {
      sessionId: string;
      storageType: string;
      totalChunks: number;
      oss?: { uploadId: string | null; objectKey: string };
    };
    expect(initBody).toMatchObject({ storageType: 'OSS', totalChunks: 0 });
    expect(initBody.oss?.uploadId).toBeNull();
    const objectKey = initBody.oss?.objectKey as string;
    expect(objectKey).toMatch(new RegExp(`^dev/files/${initBody.sessionId}/[0-9a-f-]{36}\\.txt$`));
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls.length).toBeGreaterThan(0);

    ossFake.resetCalls();
    stsFake.resetCalls();
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();

    const res = await completeRequest(cookie, initBody.sessionId);
    expect(res.status).toBe(200);
    const completeBody = res.body as Record<string, unknown>;
    expect(completeBody).toMatchObject({
      originalName: '初始化空文件.txt',
      extension: 'txt',
      category: FileCategory.OTHER,
      mimeType: 'text/plain',
      size: 0,
      storageType: 'OSS',
      uploaderId: userId.toString(),
      uploaderUsername: 'summary_zero_ok',
    });
    expectNoInternalLeak(completeBody, { objectKey, uploadId: null });
    expect(ossOperations()).toEqual(['putObject', 'headObject']);
    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.hasObject(objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(objectKey)?.length).toBe(0);

    const fileRow = await prisma.file.findFirstOrThrow();
    expect(fileRow).toMatchObject({
      originalName: '初始化空文件.txt',
      storageType: 'OSS',
      storageKey: objectKey,
      extension: 'txt',
      category: FileCategory.OTHER,
      mimeType: 'text/plain',
      size: BigInt(0),
      fileHash: EMPTY_SHA256,
    });
    const row = await getSessionRow(initBody.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(fileRow.id);
    expect(row.ossUploadId).toBeNull();
    expect(await prisma.file.count()).toBe(1);

    const callsAfterFirst = ossFake.calls.length;
    const repeated = await completeRequest(cookie, initBody.sessionId);
    expect(repeated.status).toBe(200);
    expect(repeated.body).toEqual(res.body);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    expect(await prisma.file.count()).toBe(1);
  });

  it('0 字节失败路径：PutObject 失败无半成品/无对象，回退 ACTIVE 可重试成功，日志脱敏', async () => {
    const { userId, cookie } = await setupUser('summary_zero_fail');
    const { session } = await seedOssSession(userId, {
      fileName: '重试空文件.pdf',
      totalSize: 0,
      fileHash: EMPTY_SHA256,
      fileCrc64: '0',
    });
    const sensitiveMessage =
      `PutObject failed AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} ` +
      'Signature=summaryZeroSignatureLeak';
    ossFake.failNext('putObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      message: sensitiveMessage,
      requestId: 'summary-zero-put-req',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: {
        reason: 'put_object_failed',
        storageType: 'OSS',
        retryable: true,
        ossCode: 'ServiceUnavailable',
        requestId: 'summary-zero-put-req',
      },
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['putObject', 'deleteObject']);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(failedRow.ossObjectKey).toBe(session.objectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

    const logs = serializedLogs();
    expect(logs).toContain('"outcome":"put_failed"');
    for (const marker of ['summaryZeroSignatureLeak', PERMANENT_ACCESS_KEY_SECRET]) {
      expect(logs).not.toContain(marker);
      expect(JSON.stringify(body)).not.toContain(marker);
    }

    // 故障恢复后重试同一会话成功，产生唯一 0 字节对象与文件记录。
    ossFake.clearFailures();
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '重试空文件.pdf',
      mimeType: 'application/pdf',
      size: 0,
      storageType: 'OSS',
    });
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.COMPLETED);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(ossFake.getStoredObjectContent(session.objectKey)?.length).toBe(0);
  });

  it('缺片返回 409 UPLOAD_INCOMPLETE + missingChunks（0 起始），补传上报后完成且不误调用 Complete', async () => {
    const { userId, cookie } = await setupUser('summary_missing');
    const fileName = '缺片汇总.pdf';
    const { session, parts } = await seedOssSession(userId, {
      fileName,
      totalSize: 10,
      chunkSize: 4,
      ossPartNumbers: [1, 3],
    });
    expect(session.totalChunks).toBe(3);
    const missingPart = parts[1];

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(409);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    expect(body.details?.missingChunks).toEqual([1]);
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['listParts']);
    expect(completeCalls()).toHaveLength(0);
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 2]);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(failedRow.ossUploadId).toBe(session.uploadId);
    expect(failedRow.ossObjectKey).toBe(session.objectKey);
    expect(
      logFieldsList().find(
        (fields) => fields.operation === 'verifyOssParts' && fields.outcome === 'incomplete',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      missingChunks: 1,
    });

    // 补传缺失分片并上报后可继续完成，不应调用过 Complete 的失败尝试。
    ossFake.addUploadPart(session.uploadId as string, {
      partNumber: missingPart.partNumber,
      size: missingPart.size,
      etag: missingPart.etag,
      content: missingPart.content,
    });
    const reported = await reportPartRequest(cookie, session.sessionId, 1, {
      size: missingPart.size,
      checksum: md5(missingPart.content),
      etag: missingPart.etag,
    });
    expect(reported.status).toBe(200);
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: fileName,
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'summary_missing',
    });
    expect(completeCalls()).toHaveLength(1);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(1);
    const completedRow = await getSessionRow(session.sessionId);
    expect(completedRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(completedRow.completedFileId).not.toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('坏片返回 422 CHUNK_CORRUPTED + missingChunks（0 起始），清除失效记录并补传后可完成', async () => {
    const { userId, cookie } = await setupUser('summary_corrupted');
    const fileName = '坏片汇总.pdf';
    const { session, parts } = await seedOssSession(userId, {
      fileName,
      totalSize: 10,
      chunkSize: 4,
    });
    const corruptRecord = await prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: session.sessionId, chunkIndex: 1 } },
    });
    await prisma.uploadChunk.update({
      where: { id: corruptRecord.id },
      data: { checksum: md5('corrupted-checksum') },
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({ code: 'CHUNK_CORRUPTED' });
    expect(body.details).toEqual({ missingChunks: [1] });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['listParts']);
    expect(completeCalls()).toHaveLength(0);
    expect(await prisma.file.count()).toBe(0);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 2]);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(
      logFieldsList().find(
        (fields) => fields.operation === 'verifyOssParts' && fields.outcome === 'chunk_corrupted',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      corruptedChunks: [1],
    });

    // 失效记录已清除：补传后重新上报与 complete 均成功。
    const originalPart = parts[1];
    const reported = await reportPartRequest(cookie, session.sessionId, 1, {
      size: originalPart.size,
      checksum: md5(originalPart.content),
      etag: originalPart.etag,
    });
    expect(reported.status).toBe(200);
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ originalName: fileName, size: 10, storageType: 'OSS' });
    expect(completeCalls()).toHaveLength(1);
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.COMPLETED);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('CRC64 不一致：422 FILE_HASH_MISMATCH，无 files、清理异常对象、FAILED 且可清理残留并重新 init 恢复', async () => {
    const { userId, cookie } = await setupUser('summary_crc_mismatch');
    await setStorageMode('OSS');
    const content = Buffer.alloc(10, 0x39);
    const body = metadata('校验失败.pdf', content, { fileCrc64: CRC64_HIGH });
    const { session } = await seedOssSession(userId, {
      fileName: body.fileName,
      totalSize: content.length,
      chunkSize: 4,
      fileCrc64: body.fileCrc64,
      hashCrc64Ecma: CRC64_OTHER,
      fingerprint: body.fingerprint,
      fileHash: body.fileHash,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    const errorBody = res.body as ErrorBody;
    expect(errorBody).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64' },
    });
    expectNoInternalLeak(errorBody, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.FAILED);
    expect(failedRow.completedFileId).toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
    expect(
      logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'crc64_mismatch',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
    });

    // 终态会话的分片记录与失效上传信息可由现有清理任务收敛，且不产生文件。
    const stats = await cleanupService.runCleanup('manual');
    expect(stats).not.toBeNull();
    const cleanedRow = await getSessionRow(session.sessionId);
    expect(cleanedRow.status).toBe(UploadSessionStatus.FAILED);
    expect(cleanedRow.completedFileId).toBeNull();
    expect(cleanedRow.ossUploadId).toBeNull();
    expect(cleanedRow.ossObjectKey).toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    expect(await prisma.file.count()).toBe(0);

    // FAILED 会话不复用：重新 init 同一文件会创建新会话，可重新上传。
    const reinit = await initRequest(cookie, body);
    expect(reinit.status).toBe(200);
    const reinitBody = reinit.body as { sessionId: string; status: string; storageType: string };
    expect(reinitBody).toMatchObject({ status: 'created', storageType: 'OSS' });
    expect(reinitBody.sessionId).not.toBe(session.sessionId);
    const newRow = await getSessionRow(reinitBody.sessionId);
    expect(newRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(newRow.storageType).toBe('OSS');
    expect(newRow.ossObjectKey).not.toBe(session.objectKey);
    expect(newRow.ossUploadId).not.toBe(session.uploadId);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.FAILED);
    expect(await prisma.file.count()).toBe(0);
  });

  it('大小不一致：422 FILE_HASH_MISMATCH（reason=size），无 files、清理异常对象并标记 FAILED', async () => {
    const { userId, cookie } = await setupUser('summary_size_mismatch');
    const { session } = await seedOssSession(userId, { fileName: '大小异常.pdf' });
    const originalHead = ossFake.headObject.bind(ossFake);
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      const head = await originalHead(input);
      return head
        ? { ...head, contentLength: head.contentLength + 1, requestId: 'summary-size-req' }
        : head;
    });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(422);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({
        code: 'FILE_HASH_MISMATCH',
        details: { reason: 'size' },
      });
      expectNoInternalLeak(body, session);
      expect(ossOperations()).toEqual([
        'listParts',
        'completeMultipartUpload',
        'headObject',
        'deleteObject',
      ]);
      expect(ossFake.hasObject(session.objectKey)).toBe(false);
      expect(await prisma.file.count()).toBe(0);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.FAILED);
      expect(row.completedFileId).toBeNull();
      expect(
        logFieldsList().find(
          (fields) =>
            fields.operation === 'finalizeOssObject' && fields.outcome === 'size_mismatch',
        ),
      ).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        expectedSize: 10,
        actualSize: 11,
        requestId: 'summary-size-req',
      });
    } finally {
      headSpy.mockRestore();
    }
  });

  it('异常对象清理失败：保留对象但日志记录精确对象键/RequestId 且脱敏，会话 FAILED 无半成品', async () => {
    const { userId, cookie } = await setupUser('summary_cleanup_fail');
    const { session } = await seedOssSession(userId, {
      fileName: '清理失败.pdf',
      fileCrc64: CRC64_HIGH,
      hashCrc64Ecma: CRC64_OTHER,
    });
    const sensitiveMessage =
      `delete network error AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} ` +
      'Signature=summaryDeleteSignatureLeak Authorization: OSS authorization-leak-marker';
    ossFake.failNext('deleteObject', {
      kind: 'oss-error',
      code: 'ServiceUnavailable',
      message: sensitiveMessage,
      requestId: 'summary-delete-fail-req',
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'FILE_HASH_MISMATCH',
      details: { reason: 'crc64' },
    });
    expectNoInternalLeak(res.body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'deleteObject',
    ]);
    // 清理失败时对象仍在，但日志保留精确对象键与 RequestId 供后续清理，不泄露凭证/签名。
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(0);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.FAILED);
    const cleanupLog = logFieldsList().find(
      (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'cleanup_failed',
    );
    expect(cleanupLog).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      requestId: 'summary-delete-fail-req',
      retryable: true,
    });
    expect(typeof cleanupLog?.err).toBe('string');
    const logs = serializedLogs();
    for (const marker of ['summaryDeleteSignatureLeak', 'authorization-leak-marker']) {
      expect(logs).not.toContain(marker);
      expect(JSON.stringify(res.body)).not.toContain(marker);
    }
  });

  it('Complete 超时但对象已存在：经 HeadObject 确认后成功，不重复合并，日志字段齐全且脱敏', async () => {
    const { userId, cookie } = await setupUser('summary_timeout_existing');
    const { session } = await seedOssSession(userId, { fileName: '超时已存在.pdf' });
    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    let completeAttempts = 0;
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        completeAttempts += 1;
        const result = await originalComplete(input);
        if (completeAttempts === 1) {
          // OSS 已完成合并且对象已生成，但响应超时丢失。
          const timeoutError = Object.assign(new Error('Request timed out'), {
            requestId: 'summary-complete-timeout-existing',
          });
          throw createOssClientError('completeMultipartUpload', timeoutError, {
            retryable: true,
          });
        }
        return result;
      });
    try {
      const res = await completeRequest(cookie, session.sessionId);
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body).toMatchObject({
        originalName: '超时已存在.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'summary_timeout_existing',
      });
      expectNoInternalLeak(body, session);
      expect(completeAttempts).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(await prisma.file.count()).toBe(1);
      const row = await getSessionRow(session.sessionId);
      expect(row.status).toBe(UploadSessionStatus.COMPLETED);
      expect(row.completedFileId).toBe(BigInt(String(body.id)));
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

      const fields = logFieldsList();
      expect(
        fields.find(
          (item) => item.operation === 'completeOssMultipartUpload' && item.outcome === 'uncertain',
        ),
      ).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
        requestId: 'summary-complete-timeout-existing',
        retryable: true,
      });
      expect(
        fields.find(
          (item) =>
            item.operation === 'completeOssMultipartUpload' && item.outcome === 'object_exists',
        ),
      ).toMatchObject({
        storageType: 'OSS',
        sessionId: session.sessionId,
        objectKey: session.objectKey,
      });

      // 再次 complete 幂等，不重复合并。
      const repeated = await completeRequest(cookie, session.sessionId);
      expect(repeated.status).toBe(200);
      expect((repeated.body as { id: string }).id).toBe(String(body.id));
      expect(completeAttempts).toBe(1);
      expect(completeCalls()).toHaveLength(1);
      expect(await prisma.file.count()).toBe(1);
    } finally {
      completeSpy.mockRestore();
    }
  });

  it('Complete 可重试失败（超时/网络）：回退 ACTIVE 保留分片，重试成功且无重复文件，日志脱敏', async () => {
    const { userId, cookie } = await setupUser('summary_merge_retry');
    const { session } = await seedOssSession(userId, { fileName: '重试合并.pdf' });
    const sensitiveMessage =
      `Request timed out AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} ` +
      'Signature=summaryTimeoutSignatureLeak';
    ossFake.failNext('completeMultipartUpload', {
      kind: 'timeout',
      message: sensitiveMessage,
      times: 2,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(502);
    const body = res.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: { reason: 'complete_failed', retryable: true, storageType: 'OSS' },
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual([
      'listParts',
      'completeMultipartUpload',
      'headObject',
      'completeMultipartUpload',
      'headObject',
    ]);
    expect(completeCalls()).toHaveLength(2);
    expect(headCalls()).toHaveLength(2);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(failedRow.ossUploadId).toBe(session.uploadId);
    expect(failedRow.ossObjectKey).toBe(session.objectKey);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1, 2]);
    expect(
      logFieldsList().find(
        (fields) =>
          fields.operation === 'completeOssMultipartUpload' &&
          fields.outcome === 'failure' &&
          fields.sessionId === session.sessionId,
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: session.sessionId,
      objectKey: session.objectKey,
      retryable: true,
    });
    const logs = serializedLogs();
    for (const marker of ['summaryTimeoutSignatureLeak']) {
      expect(logs).not.toContain(marker);
      expect(JSON.stringify(body)).not.toContain(marker);
    }

    // 故障恢复后同一会话重试：分片仍保留，成功合并且只生成一个文件。
    ossFake.clearFailures();
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '重试合并.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'summary_merge_retry',
    });
    expect(completeCalls()).toHaveLength(3);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(1);
    expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.COMPLETED);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('NoSuchUpload 但对象已存在：按成功路径完成，不调用 Complete、不删除对象', async () => {
    const { userId, cookie } = await setupUser('summary_nsu_existing');
    const { session } = await seedOssSession(userId, {
      fileName: '上传失效但对象存在.pdf',
      uploadId: `missing-upload-${randomUUID()}`,
      registerMultipart: false,
    });
    seedObjectForSession(session, { content: Buffer.alloc(10, 0x62) });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      originalName: '上传失效但对象存在.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'summary_nsu_existing',
    });
    expectNoInternalLeak(body, session);
    expect(ossOperations()).toEqual(['listParts', 'headObject']);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(await prisma.file.count()).toBe(1);
    const row = await getSessionRow(session.sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(BigInt(String(body.id)));
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('NoSuchUpload 且对象不存在：410 SESSION_EXPIRED，旧会话可经 init 自动重建恢复', async () => {
    const { userId, cookie } = await setupUser('summary_nsu_missing');
    await setStorageMode('OSS');
    const content = Buffer.alloc(8, 0x31);
    const body = metadata('重建上传.pdf', content, { fileCrc64: '123456789' });
    const { session } = await seedOssSession(userId, {
      fileName: body.fileName,
      totalSize: content.length,
      chunkSize: 4,
      fileCrc64: body.fileCrc64,
      fingerprint: body.fingerprint,
      fileHash: body.fileHash,
      uploadId: `missing-upload-${randomUUID()}`,
      registerMultipart: false,
    });

    const res = await completeRequest(cookie, session.sessionId);
    expect(res.status).toBe(410);
    const errorBody = res.body as ErrorBody;
    expect(errorBody).toMatchObject({
      code: 'SESSION_EXPIRED',
      details: { reason: 'no_such_upload' },
    });
    expectNoInternalLeak(errorBody, session);
    expect(ossOperations()).toEqual(['listParts', 'headObject']);
    expect(completeCalls()).toHaveLength(0);
    expect(ossFake.hasObject(session.objectKey)).toBe(false);
    expect(await prisma.file.count()).toBe(0);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(failedRow.ossUploadId).toBe(session.uploadId);
    expect(failedRow.ossObjectKey).toBe(session.objectKey);
    expect(await getChunkIndexes(session.sessionId)).toEqual([0, 1]);

    // 重新 init 同一文件：对账仍为 NoSuchUpload，旧会话标记 EXPIRED、清理分片并创建新对象键/uploadId。
    const reinit = await initRequest(cookie, body);
    expect(reinit.status).toBe(200);
    const reinitBody = reinit.body as {
      sessionId: string;
      status: string;
      storageType: string;
      totalChunks: number;
      uploadedChunks: number[];
      missingChunks: number[];
      oss?: { uploadId: string | null; objectKey: string };
    };
    expect(reinitBody).toMatchObject({
      status: 'created',
      storageType: 'OSS',
      totalChunks: 1,
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(reinitBody.sessionId).not.toBe(session.sessionId);
    expect(reinitBody.oss?.objectKey).not.toBe(session.objectKey);
    expect(reinitBody.oss?.uploadId).not.toBe(session.uploadId);

    const oldRow = await getSessionRow(session.sessionId);
    expect(oldRow.status).toBe(UploadSessionStatus.EXPIRED);
    expect(oldRow.ossUploadId).toBe(session.uploadId);
    expect(oldRow.ossObjectKey).toBe(session.objectKey);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
    const newRow = await getSessionRow(reinitBody.sessionId);
    expect(newRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(newRow.storageType).toBe('OSS');
    expect(newRow.fileCrc64).toBe('123456789');
    expect(newRow.ossBucket).toBe(BUCKET);
    expect(newRow.ossUploadId).toBe(reinitBody.oss?.uploadId);
    expect(newRow.ossObjectKey).toBe(reinitBody.oss?.objectKey);
    expect(await prisma.file.count()).toBe(0);
  });

  it('重复/并发 complete：仅一个合并，其余 409 UPLOAD_IN_PROGRESS，完成后幂等且无半成品文件', async () => {
    const { userId, cookie } = await setupUser('summary_concurrent');
    const { session } = await seedOssSession(userId, { fileName: '并发完成.pdf' });
    const originalComplete = ossFake.completeMultipartUpload.bind(ossFake);
    const completeStarted = deferred<void>();
    const releaseComplete = deferred<void>();
    const completeSpy = jest
      .spyOn(ossFake, 'completeMultipartUpload')
      .mockImplementation(async (input) => {
        completeStarted.resolve();
        await releaseComplete.promise;
        return originalComplete(input);
      });
    let firstPromise: Promise<request.Response> | undefined;
    try {
      firstPromise = completeRequest(cookie, session.sessionId).then((res) => res);
      await completeStarted.promise;
      expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.MERGING);
      // MERGING 期间提交前文件不可见，无半成品记录。
      expect(await prisma.file.count()).toBe(0);

      const second = await completeRequest(cookie, session.sessionId);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      expect((await getSessionRow(session.sessionId)).status).toBe(UploadSessionStatus.MERGING);
      expect(await prisma.file.count()).toBe(0);

      releaseComplete.resolve();
      const first = await firstPromise;
      expect(first.status).toBe(200);
      const firstBody = first.body as { id: string };
      expect(firstBody).toMatchObject({
        originalName: '并发完成.pdf',
        size: 10,
        storageType: 'OSS',
        uploaderUsername: 'summary_concurrent',
      });
      expectNoInternalLeak(first.body, session);
      expect(completeCalls()).toHaveLength(1);
      expect(ossFake.hasObject(session.objectKey)).toBe(true);
      expect(await prisma.file.count()).toBe(1);
      const completedRow = await getSessionRow(session.sessionId);
      expect(completedRow.status).toBe(UploadSessionStatus.COMPLETED);
      expect(completedRow.completedFileId).toBe(BigInt(firstBody.id));
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);

      const callsAfter = ossFake.calls.length;
      const third = await completeRequest(cookie, session.sessionId);
      expect(third.status).toBe(200);
      expect((third.body as { id: string }).id).toBe(firstBody.id);
      expect(ossFake.calls.length).toBe(callsAfter);
      expect(completeCalls()).toHaveLength(1);
      expect(await prisma.file.count()).toBe(1);
    } finally {
      releaseComplete.resolve();
      if (firstPromise) {
        await firstPromise.catch(() => undefined);
      }
      completeSpy.mockRestore();
    }
  });

  it('同名并发完成：唯一冲突重试后分别生成 并发同名.pdf 与 并发同名(1).pdf，不产生半成品', async () => {
    const { userId, cookie } = await setupUser('summary_same_name');
    const first = await seedOssSession(userId, { fileName: '并发同名.pdf' });
    const second = await seedOssSession(userId, { fileName: '并发同名.pdf' });
    expect(first.session.objectKey).not.toBe(second.session.objectKey);

    const [firstRes, secondRes] = await Promise.all([
      completeRequest(cookie, first.session.sessionId),
      completeRequest(cookie, second.session.sessionId),
    ]);
    expect([firstRes.status, secondRes.status]).toEqual([200, 200]);
    const names = [
      (firstRes.body as { originalName: string }).originalName,
      (secondRes.body as { originalName: string }).originalName,
    ].sort();
    expect(names).toEqual(['并发同名(1).pdf', '并发同名.pdf']);
    expectNoInternalLeak(firstRes.body, first.session);
    expectNoInternalLeak(secondRes.body, second.session);

    const files = await prisma.file.findMany({ orderBy: { id: 'asc' } });
    expect(files).toHaveLength(2);
    expect(files.map((file) => file.originalName).sort()).toEqual(names);
    for (const file of files) {
      expect(file.storageType).toBe('OSS');
      expect(file.uploaderId).toBe(userId);
      expect(file.uploaderUsername).toBe('summary_same_name');
      expect(file.size).toBe(BigInt(10));
    }
    const firstRow = await getSessionRow(first.session.sessionId);
    const secondRow = await getSessionRow(second.session.sessionId);
    expect(firstRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(secondRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(firstRow.completedFileId).not.toBeNull();
    expect(secondRow.completedFileId).not.toBeNull();
    expect(firstRow.completedFileId).not.toBe(secondRow.completedFileId);
    const firstFile = files.find((file) => file.id === firstRow.completedFileId);
    const secondFile = files.find((file) => file.id === secondRow.completedFileId);
    expect(firstFile?.storageKey).toBe(first.session.objectKey);
    expect(secondFile?.storageKey).toBe(second.session.objectKey);
    expect(ossFake.hasObject(first.session.objectKey)).toBe(true);
    expect(ossFake.hasObject(second.session.objectKey)).toBe(true);
    expect(completeCalls()).toHaveLength(2);
    expect(deleteCalls()).toHaveLength(0);
    expect(await prisma.uploadChunk.count()).toBe(0);
  });

  it('落库事务失败回滚：无半成品文件、保留对象回退 ACTIVE、日志脱敏，重试不重复合并成功', async () => {
    const { userId, cookie } = await setupUser('summary_tx_rollback');
    const { session } = await seedOssSession(userId, { fileName: '事务回滚.pdf' });
    const sensitiveMessage =
      `database transaction failed AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} ` +
      'Signature=summaryRollbackSignatureLeak';
    const txSpy = spyFailCompletedSessionUpdate(prisma, sensitiveMessage);
    let first;
    try {
      first = await completeRequest(cookie, session.sessionId);
    } finally {
      txSpy.restore();
    }
    expect(txSpy.failed()).toBe(true);
    expect(first.status).toBe(502);
    const body = first.body as ErrorBody;
    expect(body).toMatchObject({
      code: 'OSS_COMPLETE_FAILED',
      details: { reason: 'persist_failed', storageType: 'OSS', retryable: true },
    });
    expectNoInternalLeak(body, session);

    // files 已插入但随事务整体回滚：外部不可见、无半成品；会话回退 ACTIVE、分片保留。
    expect(await prisma.file.count()).toBe(0);
    const failedRow = await getSessionRow(session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.ACTIVE);
    expect(failedRow.completedFileId).toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(3);
    // 已合并对象保留供重试幂等复用，不删除、不重复合并。
    expect(ossFake.hasObject(session.objectKey)).toBe(true);
    expect(completeCalls()).toHaveLength(1);
    expect(deleteCalls()).toHaveLength(0);
    expect(
      logFieldsList().find(
        (fields) => fields.operation === 'finalizeOssObject' && fields.outcome === 'persist_failed',
      ),
    ).toMatchObject({ keptObject: true, retryable: true });
    const logs = serializedLogs();
    for (const marker of ['summaryRollbackSignatureLeak']) {
      expect(logs).not.toContain(marker);
      expect(JSON.stringify(body)).not.toContain(marker);
    }
    expect(logs).toContain('[REDACTED]');

    // 重试：对象已存在，经 ListParts(NoSuchUpload)+HeadObject 复用同一对象落库，不再次 Complete。
    const retried = await completeRequest(cookie, session.sessionId);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({
      originalName: '事务回滚.pdf',
      size: 10,
      storageType: 'OSS',
      uploaderUsername: 'summary_tx_rollback',
    });
    expectNoInternalLeak(retried.body, session);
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
    const completedRow = await getSessionRow(session.sessionId);
    expect(completedRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(completedRow.completedFileId).not.toBeNull();
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.sessionId } })).toBe(0);
  });

  it('MERGING 恢复四分支：对象存在落库/补全会话、对象缺失 uploadId 有效回退 ACTIVE、无效 EXPIRED 清理并幂等', async () => {
    const { userId } = await setupUser('summary_recovery_branches');
    const staleAt = new Date(Date.now() - 60 * 60 * 1000);

    // 分支1：对象存在且无对应文件记录 -> 复用 4.5/4.6 落库，不重复合并。
    const branch1 = await seedOssSession(userId, {
      fileName: '恢复一.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      uploadId: `stale-upload-${randomUUID()}`,
      registerMultipart: false,
      updatedAt: staleAt,
    });
    seedObjectForSession(branch1.session);

    // 分支2：对象存在且已有对应文件记录 -> 补全会话 COMPLETED/completedFileId。
    const branch2 = await seedOssSession(userId, {
      fileName: '已有恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      uploadId: `stale-upload-${randomUUID()}`,
      registerMultipart: false,
      updatedAt: staleAt,
    });
    const existingFile = await seedExistingFile(userId, 'summary_recovery_branches', {
      originalName: '已有恢复.pdf',
      storageType: 'OSS',
      storageKey: branch2.session.objectKey,
    });
    seedObjectForSession(branch2.session);

    // 分支3：对象不存在且 uploadId 仍有效 -> 回退 ACTIVE 保留分片与上传信息。
    const branch3 = await seedOssSession(userId, {
      fileName: '可续传.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      updatedAt: staleAt,
    });

    // 分支4：对象不存在且 uploadId 无效 -> 标记 EXPIRED、清理分片并尽力 Abort。
    const branch4 = await seedOssSession(userId, {
      fileName: '上传失效.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      uploadId: `invalid-upload-${randomUUID()}`,
      registerMultipart: false,
      updatedAt: staleAt,
    });

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(4);
    expect(await prisma.file.count()).toBe(2);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);

    // 分支1
    const branch1Row = await getSessionRow(branch1.session.sessionId);
    expect(branch1Row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(branch1Row.completedFileId).not.toBeNull();
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: branch1.session.sessionId } }),
    ).toBe(0);
    const branch1File = await prisma.file.findUniqueOrThrow({
      where: { id: branch1Row.completedFileId as bigint },
    });
    expect(branch1File).toMatchObject({
      originalName: '恢复一.pdf',
      storageType: 'OSS',
      storageKey: branch1.session.objectKey,
      size: BigInt(10),
      uploaderId: userId,
      uploaderUsername: 'summary_recovery_branches',
    });
    expect(ossFake.hasObject(branch1.session.objectKey)).toBe(true);

    // 分支2
    const branch2Row = await getSessionRow(branch2.session.sessionId);
    expect(branch2Row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(branch2Row.completedFileId).toBe(existingFile.id);
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: branch2.session.sessionId } }),
    ).toBe(0);
    expect(await prisma.file.count({ where: { originalName: '已有恢复.pdf' } })).toBe(1);
    expect(ossFake.hasObject(branch2.session.objectKey)).toBe(true);

    // 分支3
    const branch3Row = await getSessionRow(branch3.session.sessionId);
    expect(branch3Row.status).toBe(UploadSessionStatus.ACTIVE);
    expect(branch3Row.completedFileId).toBeNull();
    expect(branch3Row.ossUploadId).toBe(branch3.session.uploadId);
    expect(branch3Row.ossObjectKey).toBe(branch3.session.objectKey);
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: branch3.session.sessionId } }),
    ).toBe(3);
    expect(ossFake.hasObject(branch3.session.objectKey)).toBe(false);

    // 分支4
    const branch4Row = await getSessionRow(branch4.session.sessionId);
    expect(branch4Row.status).toBe(UploadSessionStatus.EXPIRED);
    expect(branch4Row.completedFileId).toBeNull();
    expect(branch4Row.ossUploadId).toBeNull();
    expect(branch4Row.ossObjectKey).toBeNull();
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: branch4.session.sessionId } }),
    ).toBe(0);
    expect(ossFake.hasObject(branch4.session.objectKey)).toBe(false);

    expect(headCalls()).toHaveLength(4);
    expect(listPartsCalls()).toHaveLength(2);
    expect(abortCalls()).toHaveLength(1);
    expect(abortCalls()[0]).toMatchObject({
      objectKey: branch4.session.objectKey,
      uploadId: branch4.session.uploadId,
    });
    const recoveryLogs = logFieldsList().filter(
      (fields) => fields.operation === 'recoverStaleOssMerging',
    );
    expect(
      recoveryLogs.find(
        (fields) =>
          fields.sessionId === branch1.session.sessionId &&
          fields.result === 'completed_existing_object',
      ),
    ).toMatchObject({ storageType: 'OSS', objectKey: branch1.session.objectKey });
    expect(
      recoveryLogs.find(
        (fields) =>
          fields.sessionId === branch2.session.sessionId &&
          fields.result === 'completed_existing_file',
      ),
    ).toMatchObject({ storageType: 'OSS', fileId: existingFile.id.toString() });
    expect(
      recoveryLogs.find(
        (fields) =>
          fields.sessionId === branch3.session.sessionId && fields.result === 'reverted_active',
      ),
    ).toMatchObject({ storageType: 'OSS', reason: 'upload_id_valid' });
    expect(
      recoveryLogs.find(
        (fields) => fields.sessionId === branch4.session.sessionId && fields.result === 'expired',
      ),
    ).toMatchObject({ storageType: 'OSS', abort: 'success' });

    // 重复恢复：已收敛会话不再命中陈旧查询，不调用 OSS、不产生重复文件。
    const callsAfter = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfter);
    expect(await prisma.file.count()).toBe(2);
    expect((await getSessionRow(branch1.session.sessionId)).status).toBe(
      UploadSessionStatus.COMPLETED,
    );
    expect((await getSessionRow(branch3.session.sessionId)).status).toBe(
      UploadSessionStatus.ACTIVE,
    );
  });

  it('恢复失败场景：落库瞬时失败保留 MERGING 与对象且日志脱敏，重试成功；不可恢复对象精确清理并标记 FAILED', async () => {
    const { userId } = await setupUser('summary_recovery_failures');
    const staleAt = new Date(Date.now() - 60 * 60 * 1000);

    // 瞬时落库失败：保留 MERGING 与对象，不删除、不重复合并，脱敏记录后重试成功。
    const transient = await seedOssSession(userId, {
      fileName: '恢复瞬时失败.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      uploadId: `stale-upload-${randomUUID()}`,
      registerMultipart: false,
      updatedAt: staleAt,
    });
    seedObjectForSession(transient.session);
    const sensitiveMessage =
      `database failure AccessKeyId=${PERMANENT_ACCESS_KEY_ID} ` +
      `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=${TEMP_SECURITY_TOKEN} ` +
      'Signature=summaryRecoverySignatureLeak';
    const txSpy = jest
      .spyOn(prisma, '$transaction')
      .mockRejectedValueOnce(new Error(sensitiveMessage));
    let firstRecovered: number;
    try {
      firstRecovered = await uploadsService.recoverStaleMergingSessions();
    } finally {
      txSpy.mockRestore();
    }
    expect(firstRecovered).toBe(0);
    expect(await prisma.file.count()).toBe(0);
    const keptRow = await getSessionRow(transient.session.sessionId);
    expect(keptRow.status).toBe(UploadSessionStatus.MERGING);
    expect(keptRow.completedFileId).toBeNull();
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: transient.session.sessionId } }),
    ).toBe(3);
    expect(ossFake.hasObject(transient.session.objectKey)).toBe(true);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(putCalls()).toHaveLength(0);
    expect(ossOperations()).toEqual(['headObject']);
    expect(
      logFieldsList().find(
        (fields) =>
          fields.operation === 'recoverStaleOssMerging' &&
          fields.result === 'kept_merging' &&
          fields.sessionId === transient.session.sessionId,
      ),
    ).toMatchObject({
      storageType: 'OSS',
      sessionId: transient.session.sessionId,
      objectKey: transient.session.objectKey,
      result: 'kept_merging',
      outcome: 'failure',
    });
    const logs = serializedLogs();
    for (const marker of ['summaryRecoverySignatureLeak']) {
      expect(logs).not.toContain(marker);
    }
    expect(logs).toContain('[REDACTED]');

    // 失败后按当前时间退避：立即重试不会高频重复请求 OSS，超过陈旧窗口后重试成功。
    const callsAfterFirst = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfterFirst);
    await prisma.$executeRaw`UPDATE upload_sessions SET updated_at = ${staleAt} WHERE id = ${transient.session.sessionId}`;
    const retried = await uploadsService.recoverStaleMergingSessions();
    expect(retried).toBe(1);
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(2);
    expect(completeCalls()).toHaveLength(0);
    expect(deleteCalls()).toHaveLength(0);
    expect(await prisma.file.count()).toBe(1);
    const recoveredRow = await getSessionRow(transient.session.sessionId);
    expect(recoveredRow.status).toBe(UploadSessionStatus.COMPLETED);
    expect(recoveredRow.completedFileId).not.toBeNull();
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: transient.session.sessionId } }),
    ).toBe(0);

    // 不可恢复对象（大小不一致）：精确删除该对象并标记 FAILED，不产生文件，不误删其他对象。
    const unrecoverable = await seedOssSession(userId, {
      fileName: '不可恢复.pdf',
      totalSize: 10,
      chunkSize: 4,
      status: 'MERGING',
      uploadId: `stale-upload-${randomUUID()}`,
      registerMultipart: false,
      updatedAt: staleAt,
    });
    seedObjectForSession(unrecoverable.session, {
      content: Buffer.from('short'),
      contentType: 'application/pdf',
      hashCrc64Ecma: unrecoverable.session.fileCrc64,
    });
    const otherKey = `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.pdf`;
    ossFake.seedObject({ objectKey: otherKey, content: Buffer.from('keep-me') });

    const cleanupRecovered = await uploadsService.recoverStaleMergingSessions();
    expect(cleanupRecovered).toBe(1);
    expect(await prisma.file.count()).toBe(1);
    const failedRow = await getSessionRow(unrecoverable.session.sessionId);
    expect(failedRow.status).toBe(UploadSessionStatus.FAILED);
    expect(failedRow.completedFileId).toBeNull();
    expect(
      await prisma.uploadChunk.count({ where: { sessionId: unrecoverable.session.sessionId } }),
    ).toBe(0);
    expect(ossFake.hasObject(unrecoverable.session.objectKey)).toBe(false);
    expect(ossFake.hasObject(otherKey)).toBe(true);
    expect(deleteCalls()).toEqual([
      expect.objectContaining({ objectKey: unrecoverable.session.objectKey }),
    ]);
    expect(completeCalls()).toHaveLength(0);
    expect(
      logFieldsList().find(
        (fields) =>
          fields.operation === 'recoverStaleOssMerging' &&
          fields.sessionId === unrecoverable.session.sessionId &&
          fields.result === 'failed',
      ),
    ).toMatchObject({
      storageType: 'OSS',
      objectKey: unrecoverable.session.objectKey,
      result: 'failed',
      reason: 'size',
    });

    const callsAfter = ossFake.calls.length;
    expect(await uploadsService.recoverStaleMergingSessions()).toBe(0);
    expect(ossFake.calls.length).toBe(callsAfter);
  });

  it('本地 complete 回归：多分片合并成功/重复幂等，不触碰 OSS/STS', async () => {
    const { userId, cookie } = await setupUser('summary_local');
    await setStorageMode('LOCAL');
    const content = Buffer.alloc(CHUNK_SIZE * 2 + 1234, 0x44);
    const body = metadata('本地回归.pdf', content);

    const init = await initRequest(cookie, body);
    expect(init.status).toBe(200);
    const initBody = init.body as {
      sessionId: string;
      storageType: string;
      totalChunks: number;
      chunkSize: number;
    };
    expect(initBody).toMatchObject({
      storageType: 'LOCAL',
      totalChunks: 3,
      chunkSize: CHUNK_SIZE,
    });
    const { sessionId } = initBody;
    for (let index = 0; index < initBody.totalChunks; index += 1) {
      const chunk = content.subarray(
        index * CHUNK_SIZE,
        Math.min((index + 1) * CHUNK_SIZE, content.length),
      );
      const res = await putLocalChunk(cookie, sessionId, index, chunk);
      expect(res.status).toBe(200);
    }

    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(200);
    const completeBody = res.body as Record<string, unknown>;
    expect(Object.keys(completeBody).sort()).toEqual(COMPLETE_RESULT_KEYS);
    expect(completeBody).toMatchObject({
      originalName: '本地回归.pdf',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      size: content.length,
      storageType: 'LOCAL',
      uploaderId: userId.toString(),
      uploaderUsername: 'summary_local',
    });
    expectNoInternalLeak(completeBody, { objectKey: null, uploadId: null });

    const fileRow = await prisma.file.findUniqueOrThrow({
      where: { id: BigInt(String(completeBody.id)) },
    });
    expect(fileRow).toMatchObject({
      originalName: '本地回归.pdf',
      storageType: 'LOCAL',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      fingerprint: body.fingerprint,
      fileHash: body.fileHash,
      uploaderId: userId,
      uploaderUsername: 'summary_local',
    });
    expect(fileRow.storageKey).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f-]{36}\.pdf$/);
    expect(fileRow.size).toBe(BigInt(content.length));
    expect((await storage.statFile(fileRow.storageKey))?.size).toBe(content.length);
    expect(
      (await readStream(storage.createFileReadStream(fileRow.storageKey))).equals(content),
    ).toBe(true);

    const row = await getSessionRow(sessionId);
    expect(row.status).toBe(UploadSessionStatus.COMPLETED);
    expect(row.completedFileId).toBe(fileRow.id);
    expect(await prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    expect(await listTmp()).toEqual([]);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);

    // 重复 complete 幂等返回同一文件，不产生重复记录。
    const repeated = await completeRequest(cookie, sessionId);
    expect(repeated.status).toBe(200);
    expect((repeated.body as { id: string }).id).toBe(String(completeBody.id));
    expect((repeated.body as { storageType: string }).storageType).toBe('LOCAL');
    expect(await prisma.file.count()).toBe(1);
    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });
});
