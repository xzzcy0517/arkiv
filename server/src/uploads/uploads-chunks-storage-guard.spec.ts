import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import request from 'supertest';
import { calculateTotalChunks } from '../files/file-utils';
import { STORAGE_MODE_SETTING_KEY } from '../settings/system-settings.service';
import { StorageService } from '../storage/storage.types';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type SessionStatus = 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
type StorageTypeValue = 'LOCAL' | 'OSS';

interface PutChunkOptions {
  md5?: string;
  contentType?: string;
  withMd5?: boolean;
}

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer): string {
  return createHash('md5').update(input).digest('hex');
}

describe('本地分片接口存储类型守卫', () => {
  let ctx: TestAppContext;
  let storage: StorageService;

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(StorageService);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await resetTestStorage(storage);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function setupUser(username: string): Promise<{ userId: bigint; cookie: string }> {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { userId: user.id, cookie };
  }

  async function seedSession(
    userId: bigint,
    options: {
      storageType?: StorageTypeValue;
      totalSize?: number;
      chunkSize?: number;
      status?: SessionStatus;
      expiresAt?: Date;
    } = {},
  ): Promise<{ sessionId: string; totalChunks: number }> {
    const totalSize = options.totalSize ?? 10;
    const chunkSize = options.chunkSize ?? 4;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const storageType = options.storageType ?? 'LOCAL';
    const sessionId = randomUUID();
    await ctx.prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`guard-fp:${sessionId}`),
        originalName: `${storageType.toLowerCase()}-guard.bin`,
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks,
        fileHash: sha256(`guard-content:${sessionId}`),
        storageType,
        ...(storageType === 'OSS'
          ? {
              fileCrc64: '123456789',
              ossUploadId: totalChunks > 0 ? `guard-upload-${sessionId}` : null,
              ossObjectKey: totalChunks > 0 ? `dev/files/${sessionId}/${randomUUID()}.bin` : null,
              ossBucket: totalChunks > 0 ? 'arkiv-test-bucket' : null,
            }
          : {}),
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + HOUR_MS),
      },
    });
    return { sessionId, totalChunks };
  }

  async function initLocalSession(
    cookie: string,
    content: Buffer,
    fileName = '本地分片.bin',
  ): Promise<string> {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ fileName, totalSize: content.length, fingerprint, fileHash });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'created', storageType: 'LOCAL' });
    return (res.body as { sessionId: string }).sessionId;
  }

  function putChunk(
    cookie: string | undefined,
    sessionId: string,
    index: string | number,
    content: Buffer,
    options: PutChunkOptions = {},
  ) {
    let req = request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/${index}`)
      .set('Content-Type', options.contentType ?? 'application/octet-stream');
    if (cookie !== undefined) {
      req = req.set('Cookie', cookie);
    }
    if (options.withMd5 !== false) {
      req = req.set('X-Chunk-MD5', options.md5 ?? md5(content));
    }
    return req.send(content);
  }

  async function listEntries(subdir: 'chunks' | 'tmp' | 'files'): Promise<string[]> {
    return readdir(path.join(getTestDataDir(), subdir)).catch(() => []);
  }

  function createStorageSpies() {
    return {
      writeChunk: jest.spyOn(storage, 'writeChunk'),
      statChunk: jest.spyOn(storage, 'statChunk'),
      deleteChunk: jest.spyOn(storage, 'deleteChunk'),
      writeTempMerge: jest.spyOn(storage, 'writeTempMerge'),
    };
  }

  function expectStorageUntouched(spies: ReturnType<typeof createStorageSpies>): void {
    expect(spies.writeChunk).not.toHaveBeenCalled();
    expect(spies.statChunk).not.toHaveBeenCalled();
    expect(spies.deleteChunk).not.toHaveBeenCalled();
    expect(spies.writeTempMerge).not.toHaveBeenCalled();
  }

  it('OSS ACTIVE 会话调用本地分片接口返回 409 STORAGE_TYPE_MISMATCH，且无 DB/磁盘副作用', async () => {
    const { userId, cookie } = await setupUser('guard_oss_active');
    const { sessionId } = await seedSession(userId, {
      storageType: 'OSS',
      totalSize: 10,
      chunkSize: 4,
    });
    const before = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    const spies = createStorageSpies();
    const payload = Buffer.from('abcd');

    const res = await putChunk(cookie, sessionId, 0, payload);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      code: 'STORAGE_TYPE_MISMATCH',
      message: '存储类型不匹配，当前操作无法执行',
    });
    expect(await ctx.prisma.uploadChunk.count()).toBe(0);
    expect(await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      before,
    );
    expect(await listEntries('chunks')).toEqual([]);
    expect(await listEntries('tmp')).toEqual([]);
    expect(await listEntries('files')).toEqual([]);
    expectStorageUntouched(spies);
  });

  it('OSS 会话存在历史分片记录时仍直接返回类型不匹配，不进入幂等分支、不读取磁盘、不刷新过期时间', async () => {
    const { userId, cookie } = await setupUser('guard_oss_existing_chunk');
    const payload = Buffer.from('abcd');
    const { sessionId } = await seedSession(userId, {
      storageType: 'OSS',
      totalSize: 4,
      chunkSize: 4,
    });
    await ctx.prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: 0,
        chunkSize: payload.length,
        checksum: md5(payload),
        storageKey: `chunks/${sessionId}/0.part`,
      },
    });
    const beforeSession = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    const beforeChunk = await ctx.prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId, chunkIndex: 0 } },
    });
    const spies = createStorageSpies();

    const res = await putChunk(cookie, sessionId, 0, payload);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });
    expect(
      await ctx.prisma.uploadChunk.findUniqueOrThrow({
        where: { sessionId_chunkIndex: { sessionId, chunkIndex: 0 } },
      }),
    ).toEqual(beforeChunk);
    expect(await ctx.prisma.uploadChunk.count()).toBe(1);
    expect(await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).toEqual(
      beforeSession,
    );
    expect(await listEntries('chunks')).toEqual([]);
    expectStorageUntouched(spies);
  });

  it('OSS 会话类型守卫早于索引、请求头、0 字节与状态校验，均返回 STORAGE_TYPE_MISMATCH 且无副作用', async () => {
    const { userId, cookie } = await setupUser('guard_oss_precedence');
    const payload = Buffer.from('abcd');
    const spies = createStorageSpies();

    const active = await seedSession(userId, {
      storageType: 'OSS',
      totalSize: 10,
      chunkSize: 4,
    });
    const activeBefore = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: active.sessionId },
    });
    const activeCases: Array<{
      name: string;
      index: string | number;
      options?: PutChunkOptions;
    }> = [
      { name: '索引格式非法', index: 'abc' },
      { name: '索引越界', index: 99 },
      {
        name: '请求头非法',
        index: 0,
        options: { md5: 'not-a-valid-md5', contentType: 'application/json' },
      },
      { name: '缺少 MD5 请求头', index: 0, options: { withMd5: false } },
    ];
    for (const item of activeCases) {
      const res = await putChunk(cookie, active.sessionId, item.index, payload, item.options);
      expect({ name: item.name, status: res.status }).toEqual({ name: item.name, status: 409 });
      expect(res.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });
    }
    expect(
      await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: active.sessionId } }),
    ).toEqual(activeBefore);

    const stateCases: Array<{
      name: string;
      status: SessionStatus;
      expiresAt?: Date;
    }> = [
      { name: 'ACTIVE 已过期', status: 'ACTIVE', expiresAt: new Date(Date.now() - 1000) },
      { name: 'EXPIRED', status: 'EXPIRED' },
      { name: 'MERGING', status: 'MERGING' },
      { name: 'COMPLETED', status: 'COMPLETED' },
      { name: 'CANCELED', status: 'CANCELED' },
      { name: 'FAILED', status: 'FAILED' },
    ];
    for (const item of stateCases) {
      const seeded = await seedSession(userId, {
        storageType: 'OSS',
        totalSize: 10,
        chunkSize: 4,
        status: item.status,
        expiresAt: item.expiresAt,
      });
      const before = await ctx.prisma.uploadSession.findUniqueOrThrow({
        where: { id: seeded.sessionId },
      });
      const res = await putChunk(cookie, seeded.sessionId, 0, payload);
      expect({ name: item.name, status: res.status }).toEqual({ name: item.name, status: 409 });
      expect(res.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });
      expect(
        await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: seeded.sessionId } }),
      ).toEqual(before);
    }

    const zeroByte = await seedSession(userId, {
      storageType: 'OSS',
      totalSize: 0,
      chunkSize: 4,
    });
    const zeroBefore = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: zeroByte.sessionId },
    });
    const zeroRes = await putChunk(cookie, zeroByte.sessionId, 0, payload);
    expect(zeroRes.status).toBe(409);
    expect(zeroRes.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });
    expect(
      await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: zeroByte.sessionId } }),
    ).toEqual(zeroBefore);

    expect(await ctx.prisma.uploadChunk.count()).toBe(0);
    expect(await listEntries('chunks')).toEqual([]);
    expect(await listEntries('tmp')).toEqual([]);
    expect(await listEntries('files')).toEqual([]);
    expectStorageUntouched(spies);
  });

  it('匿名 401、非本人/不存在 404 先于类型守卫，不泄露 OSS 会话存在性或存储类型', async () => {
    const owner = await setupUser('guard_auth_owner');
    const other = await setupUser('guard_auth_other');
    const oss = await seedSession(owner.userId, {
      storageType: 'OSS',
      totalSize: 10,
      chunkSize: 4,
    });
    const local = await seedSession(owner.userId, {
      storageType: 'LOCAL',
      totalSize: 10,
      chunkSize: 4,
    });
    const ossBefore = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: oss.sessionId },
    });
    const localBefore = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: local.sessionId },
    });
    const spies = createStorageSpies();
    const payload = Buffer.from('abcd');

    const crossOss = await putChunk(other.cookie, oss.sessionId, 0, payload);
    expect(crossOss.status).toBe(404);
    expect(crossOss.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const crossOssBadIndex = await putChunk(other.cookie, oss.sessionId, 'abc', payload);
    expect(crossOssBadIndex.status).toBe(404);
    expect(crossOssBadIndex.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const crossLocal = await putChunk(other.cookie, local.sessionId, 0, payload);
    expect(crossLocal.status).toBe(404);
    expect(crossLocal.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });

    const missing = await putChunk(
      owner.cookie,
      '00000000-0000-4000-8000-000000000000',
      0,
      payload,
    );
    expect(missing.status).toBe(404);

    const anonymousOss = await putChunk(undefined, oss.sessionId, 0, payload);
    expect(anonymousOss.status).toBe(401);
    expect(anonymousOss.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const anonymousBadIndex = await putChunk(undefined, oss.sessionId, 'abc', payload);
    expect(anonymousBadIndex.status).toBe(401);
    expect(anonymousBadIndex.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(await ctx.prisma.uploadChunk.count()).toBe(0);
    expect(
      await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: oss.sessionId } }),
    ).toEqual(ossBefore);
    expect(
      await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: local.sessionId } }),
    ).toEqual(localBefore);
    expect(await listEntries('chunks')).toEqual([]);
    expectStorageUntouched(spies);
  });

  it('本地会话行为无回归：全局模式切换不影响、上传/幂等/索引与状态语义保持既有行为', async () => {
    const { userId, cookie } = await setupUser('guard_local_regression');
    const content = Buffer.from('0123456789');
    const localSessionId = await initLocalSession(cookie, content);

    await ctx.prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: { key: STORAGE_MODE_SETTING_KEY, value: 'OSS' },
      update: { value: 'OSS' },
    });

    const upload = await putChunk(cookie, localSessionId, 0, content);
    expect(upload.status).toBe(200);
    expect(upload.body).toEqual({
      chunkIndex: 0,
      size: content.length,
      checksum: md5(content),
    });
    const record = await ctx.prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId: localSessionId, chunkIndex: 0 } },
    });
    expect(record).toMatchObject({
      chunkSize: content.length,
      checksum: md5(content),
      storageKey: `chunks/${localSessionId}/0.part`,
    });
    expect((await storage.statChunk(localSessionId, 0))?.size).toBe(content.length);
    const uploadedSession = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: localSessionId },
    });
    expect(uploadedSession.storageType).toBe('LOCAL');
    expect(uploadedSession.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * DAY_MS);

    const repeat = await putChunk(cookie, localSessionId, 0, content);
    expect(repeat.status).toBe(200);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId: localSessionId } })).toBe(1);

    const malformed = await putChunk(cookie, localSessionId, 'abc', content);
    expect(malformed.status).toBe(400);
    expect(malformed.body).toMatchObject({ code: 'BAD_REQUEST' });

    const outOfRange = await putChunk(cookie, localSessionId, 1, content);
    expect(outOfRange.status).toBe(400);
    expect(outOfRange.body).toMatchObject({ code: 'BAD_REQUEST' });

    const stateCases: Array<{
      name: string;
      status: SessionStatus;
      expiresAt?: Date;
      expectedStatus: number;
      expectedCode: string;
    }> = [
      {
        name: 'ACTIVE 已过期',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 1000),
        expectedStatus: 410,
        expectedCode: 'SESSION_EXPIRED',
      },
      {
        name: 'EXPIRED',
        status: 'EXPIRED',
        expectedStatus: 410,
        expectedCode: 'SESSION_EXPIRED',
      },
      {
        name: 'MERGING',
        status: 'MERGING',
        expectedStatus: 409,
        expectedCode: 'UPLOAD_IN_PROGRESS',
      },
      {
        name: 'COMPLETED',
        status: 'COMPLETED',
        expectedStatus: 409,
        expectedCode: 'CONFLICT',
      },
      {
        name: 'CANCELED',
        status: 'CANCELED',
        expectedStatus: 409,
        expectedCode: 'CONFLICT',
      },
      {
        name: 'FAILED',
        status: 'FAILED',
        expectedStatus: 409,
        expectedCode: 'CONFLICT',
      },
    ];
    let canceledSessionId: string | undefined;
    for (const scenario of stateCases) {
      const seeded = await seedSession(userId, {
        storageType: 'LOCAL',
        totalSize: 10,
        chunkSize: 4,
        status: scenario.status,
        expiresAt: scenario.expiresAt,
      });
      const before = await ctx.prisma.uploadSession.findUniqueOrThrow({
        where: { id: seeded.sessionId },
      });
      const res = await putChunk(cookie, seeded.sessionId, 0, Buffer.from('abcd'));
      expect({ name: scenario.name, status: res.status }).toEqual({
        name: scenario.name,
        status: scenario.expectedStatus,
      });
      expect(res.body).toMatchObject({ code: scenario.expectedCode });
      expect(
        await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: seeded.sessionId } }),
      ).toEqual(before);
      expect(await ctx.prisma.uploadChunk.count({ where: { sessionId: seeded.sessionId } })).toBe(
        0,
      );
      if (scenario.status === 'CANCELED') {
        canceledSessionId = seeded.sessionId;
      }
    }

    // 状态检查早于分片序号范围检查
    const canceledBadIndex = await putChunk(
      cookie,
      canceledSessionId as string,
      99,
      Buffer.from('abcd'),
    );
    expect(canceledBadIndex.status).toBe(409);
    expect(canceledBadIndex.body).toMatchObject({ code: 'CONFLICT' });
  });
});
