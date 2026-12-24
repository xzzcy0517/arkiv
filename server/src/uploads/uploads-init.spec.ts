import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';
import { UploadsService } from './uploads.service';

const CHUNK_SIZE = 5 * 1024 * 1024;

function makeFingerprint(
  fileName: string,
  totalSize: number,
  lastModified: number,
  fileHash: string,
): string {
  return createHash('sha256')
    .update(`${fileName}\n${totalSize}\n${lastModified}\n${fileHash}`)
    .digest('hex');
}

describe('上传会话创建与恢复接口', () => {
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

  async function setupUserAndCookie(username = 'uploader') {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { user, cookie };
  }

  function metadata(
    overrides?: Partial<{
      fileName: string;
      totalSize: number;
      fileHash: string;
      fingerprint: string;
    }>,
  ) {
    const fileName = overrides?.fileName ?? '年度 报告.PDF';
    const totalSize = overrides?.totalSize ?? 10;
    const fileHash = overrides?.fileHash ?? createHash('sha256').update('0123456789').digest('hex');
    const fingerprint =
      overrides?.fingerprint ?? makeFingerprint(fileName, totalSize, 1700000000000, fileHash);
    return { fileName, totalSize, fingerprint, fileHash };
  }

  it('需要登录；非法参数返回中文校验错误；超限返回 FILE_TOO_LARGE', async () => {
    const server = ctx.app.getHttpServer();
    const anonymous = await request(server).post('/api/uploads/init').send(metadata());
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const { cookie } = await setupUserAndCookie();

    const invalid = await request(server).post('/api/uploads/init').set('Cookie', cookie).send({
      fileName: 'a/b.pdf',
      totalSize: -1,
      fingerprint: 'abc',
      fileHash: 'xyz',
      chunkSize: 1024,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    const details = (invalid.body as { details: Array<{ field: string; message: string }> })
      .details;
    expect(details.find((item) => item.field === 'fileName')?.message).toContain('路径分隔符');
    expect(details.find((item) => item.field === 'totalSize')?.message).toContain('不能为负数');
    expect(details.find((item) => item.field === 'fingerprint')?.message).toContain('64 位');
    expect(details.find((item) => item.field === 'fileHash')?.message).toContain('64 位');
    expect(details.some((item) => item.field === 'chunkSize')).toBe(true);

    const tooLarge = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(metadata({ totalSize: 10737418241 }));
    expect(tooLarge.status).toBe(400);
    const tooLargeBody = tooLarge.body as { code?: string; message?: string };
    expect(tooLargeBody.code).toBe('FILE_TOO_LARGE');
    expect(tooLargeBody.message ?? '').toContain('超过限制');
  });

  it('拒绝客户端指定对象键/存储类型/上传任务等内部字段，不创建会话', async () => {
    const { cookie } = await setupUserAndCookie('init_internal_fields');
    const server = ctx.app.getHttpServer();
    const res = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({
        ...metadata(),
        storageType: 'OSS',
        objectKey: 'dev/files/attacker/object.pdf',
        ossObjectKey: 'dev/files/attacker/oss-object.pdf',
        uploadId: 'attacker-upload-id',
        chunkSize: 1024,
      });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: '请求参数校验失败',
    });
    const details = (res.body as { details?: Array<{ field: string; message: string }> }).details;
    expect(Array.isArray(details)).toBe(true);
    for (const field of ['storageType', 'objectKey', 'ossObjectKey', 'uploadId', 'chunkSize']) {
      expect(details?.some((item) => item.field === field)).toBe(true);
    }
    expect(await ctx.prisma.uploadSession.count()).toBe(0);
  });

  it('创建新会话：服务端决定 chunkSize/totalChunks，返回完整元数据并落库', async () => {
    const { user, cookie } = await setupUserAndCookie();
    const body = metadata({ totalSize: CHUNK_SIZE + 1 });
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      storageType: 'LOCAL',
      chunkSize: CHUNK_SIZE,
      totalChunks: 2,
      uploadedChunks: [],
      missingChunks: [0, 1],
      status: 'created',
    });
    const response = res.body as Record<string, unknown>;
    expect(response.sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(typeof response.expiresAt).toBe('string');

    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: response.sessionId as string },
    });
    expect(session.userId).toBe(user.id);
    expect(session.fingerprint).toBe(body.fingerprint.toLowerCase());
    expect(session.originalName).toBe('年度 报告.PDF');
    expect(session.totalSize).toBe(BigInt(CHUNK_SIZE + 1));
    expect(session.chunkSize).toBe(CHUNK_SIZE);
    expect(session.totalChunks).toBe(2);
    expect(session.fileHash).toBe(body.fileHash.toLowerCase());
    expect(session.fileCrc64).toBeNull();
    expect(session.storageType).toBe('LOCAL');
    expect(session.status).toBe('ACTIVE');
    expect(session.expiresAt.toISOString()).toBe(response.expiresAt);
    const ttlDays = (session.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(ttlDays).toBeGreaterThan(6.9);
    expect(ttlDays).toBeLessThanOrEqual(7);
  });

  it('0 字节文件 totalChunks=0，uploaded/missing 均为空', async () => {
    const { cookie } = await setupUserAndCookie();
    const body = metadata({
      fileName: 'empty.txt',
      totalSize: 0,
      fileHash: createHash('sha256').update('').digest('hex'),
      fingerprint: makeFingerprint(
        'empty.txt',
        0,
        1,
        createHash('sha256').update('').digest('hex'),
      ),
    });
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      totalChunks: 0,
      uploadedChunks: [],
      missingChunks: [],
      status: 'created',
    });
  });

  it('fileCrc64 合法值写入 file_crc64（含空文件 0 与大值边界），响应结构保持兼容', async () => {
    const { cookie } = await setupUserAndCookie();
    const server = ctx.app.getHttpServer();
    const cases = [
      { fileName: '普通文件.bin', totalSize: 10, content: '0123456789', fileCrc64: '123456789' },
      { fileName: '空文件.txt', totalSize: 0, content: '', fileCrc64: '0' },
      {
        fileName: '边界文件.bin',
        totalSize: 10,
        content: '1234567890',
        fileCrc64: '18446744073709551615',
      },
    ];
    for (const item of cases) {
      const fileHash = createHash('sha256').update(item.content).digest('hex');
      const body = metadata({ fileName: item.fileName, totalSize: item.totalSize, fileHash });
      const res = await request(server)
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send({ ...body, fileCrc64: item.fileCrc64 });
      expect(res.status).toBe(200);
      const response = res.body as Record<string, unknown>;
      expect(Object.keys(response).sort()).toEqual([
        'chunkSize',
        'expiresAt',
        'missingChunks',
        'sessionId',
        'status',
        'storageType',
        'totalChunks',
        'uploadedChunks',
      ]);
      expect(response.storageType).toBe('LOCAL');
      const session = await ctx.prisma.uploadSession.findUniqueOrThrow({
        where: { id: response.sessionId as string },
      });
      expect(session.fileCrc64).toBe(item.fileCrc64);
      expect(session.storageType).toBe('LOCAL');
    }
    expect(await ctx.prisma.uploadSession.count()).toBe(3);
  });

  it('非法 fileCrc64 返回 VALIDATION_ERROR 且不创建会话', async () => {
    const { cookie } = await setupUserAndCookie();
    const server = ctx.app.getHttpServer();
    const body = metadata();
    const invalidValues: unknown[] = [
      '',
      ' ',
      ' 123',
      '123 ',
      '-1',
      '+1',
      'abc',
      '12a',
      '01',
      '00',
      '18446744073709551616',
      '99999999999999999999',
      '100000000000000000000',
      0,
      null,
      true,
      [],
    ];
    for (const fileCrc64 of invalidValues) {
      const res = await request(server)
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send({ ...body, fileCrc64 });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', message: '请求参数校验失败' });
      const details = (res.body as { details: Array<{ field: string; message: string }> }).details;
      const issue = details.find((item) => item.field === 'fileCrc64');
      expect(issue).toBeDefined();
      expect(issue?.message).toMatch(/[\u4e00-\u9fff]/);
    }
    expect(await ctx.prisma.uploadSession.count()).toBe(0);
  });

  it('服务层直接调用同样拒绝非法 fileCrc64 且不创建会话', async () => {
    const { user } = await setupUserAndCookie();
    const uploads = ctx.app.get(UploadsService);
    const body = metadata();
    const error = await uploads
      .init(user.id, { ...body, fileCrc64: '01' })
      .then(() => null)
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'fileCrc64', message: expect.stringContaining('前导零') as string }],
    });
    expect(await ctx.prisma.uploadSession.count()).toBe(0);
  });

  it('本地续传兼容不传 fileCrc64；后续传入可补齐并保留已有值', async () => {
    const { cookie } = await setupUserAndCookie();
    const server = ctx.app.getHttpServer();
    const body = metadata();
    const first = await request(server).post('/api/uploads/init').set('Cookie', cookie).send(body);
    expect(first.status).toBe(200);
    const sessionId = (first.body as { sessionId: string }).sessionId;
    const readCrc64 = async (): Promise<string | null> =>
      (await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } })).fileCrc64;
    expect(await readCrc64()).toBeNull();

    const resumedOld = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumedOld.status).toBe(200);
    expect(resumedOld.body).toMatchObject({ sessionId, status: 'resumed' });
    expect(await readCrc64()).toBeNull();

    const resumedBackfill = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, fileCrc64: '123456789' });
    expect(resumedBackfill.status).toBe(200);
    expect(resumedBackfill.body).toMatchObject({ sessionId, status: 'resumed' });
    expect(await readCrc64()).toBe('123456789');

    const resumedSameValue = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, fileCrc64: '123456789' });
    expect(resumedSameValue.status).toBe(200);
    expect(await readCrc64()).toBe('123456789');

    const resumedWithout = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumedWithout.status).toBe(200);
    expect(await readCrc64()).toBe('123456789');
    expect(await ctx.prisma.uploadSession.count()).toBe(1);
  });

  it('恢复会话：返回实际存在的分片并刷新 expiresAt；磁盘缺失/损坏分片视为缺失', async () => {
    const { cookie } = await setupUserAndCookie();
    const body = metadata();
    const created = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    const sessionId = (created.body as { sessionId: string }).sessionId;

    const payload = Buffer.from('0123456789');
    const write = await storage.writeChunk(sessionId, 0, Readable.from([payload]));
    await ctx.prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: 0,
        chunkSize: payload.length,
        checksum: createHash('md5').update(payload).digest('hex'),
        storageKey: write.storageKey,
      },
    });
    await ctx.prisma.uploadSession.update({
      where: { id: sessionId },
      data: { expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });

    const resumed = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({
      sessionId,
      status: 'resumed',
      uploadedChunks: [0],
      missingChunks: [],
      totalChunks: 1,
    });
    const refreshed = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(refreshed.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * 3600 * 1000);
    expect(await ctx.prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);

    // 磁盘分片丢失 → 实际缺失，但保留记录供后续重传修复
    await storage.deleteChunk(sessionId, 0);
    const missing = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(missing.body).toMatchObject({
      sessionId,
      status: 'resumed',
      uploadedChunks: [],
      missingChunks: [0],
    });
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);

    // 磁盘分片大小不符 → 视为缺失
    await storage.writeChunk(sessionId, 0, Readable.from([Buffer.from('short')]));
    const sizeMismatch = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(sizeMismatch.body).toMatchObject({
      uploadedChunks: [],
      missingChunks: [0],
      status: 'resumed',
    });

    // 数据库记录大小损坏 → 清理记录并视为缺失
    await ctx.prisma.uploadChunk.updateMany({
      where: { sessionId, chunkIndex: 0 },
      data: { chunkSize: 5 },
    });
    const corrupt = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(corrupt.body).toMatchObject({ uploadedChunks: [], missingChunks: [0] });
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  });

  it('相同指纹但参数不一致返回 409，不误续传', async () => {
    const { cookie } = await setupUserAndCookie();
    const body = metadata();
    const created = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    expect(created.status).toBe(200);

    const differentName = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, fileName: '另一个文件.PDF' });
    expect(differentName.status).toBe(409);
    expect(differentName.body).toMatchObject({ code: 'CONFLICT' });

    const differentSize = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send({ ...body, totalSize: 11 });
    expect(differentSize.status).toBe(409);
    expect(await ctx.prisma.uploadSession.count()).toBe(1);
  });

  it('已完成/已取消/已失败/已过期会话不复用，过期会话顺手标记 EXPIRED', async () => {
    const { cookie } = await setupUserAndCookie();
    const body = metadata();
    const server = ctx.app.getHttpServer();

    for (const status of ['COMPLETED', 'CANCELED', 'FAILED'] as const) {
      const created = await request(server)
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      const oldId = (created.body as { sessionId: string }).sessionId;
      await ctx.prisma.uploadSession.update({ where: { id: oldId }, data: { status } });
      const again = await request(server)
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({
        status: 'created',
        uploadedChunks: [],
        missingChunks: [0],
      });
      expect((again.body as { sessionId: string }).sessionId).not.toBe(oldId);
      await ctx.prisma.uploadSession.update({
        where: { id: (again.body as { sessionId: string }).sessionId },
        data: { status },
      });
    }

    const expired = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(body);
    const expiredId = (expired.body as { sessionId: string }).sessionId;
    await ctx.prisma.uploadSession.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const fresh = await request(server).post('/api/uploads/init').set('Cookie', cookie).send(body);
    expect(fresh.status).toBe(200);
    expect(fresh.body).toMatchObject({ status: 'created' });
    expect((fresh.body as { sessionId: string }).sessionId).not.toBe(expiredId);
    const old = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: expiredId } });
    expect(old.status).toBe('EXPIRED');
    expect(await ctx.prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('并发 init 同一用户同一指纹只保留一个有效会话', async () => {
    const { cookie } = await setupUserAndCookie();
    const body = metadata();
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(ctx.app.getHttpServer()).post('/api/uploads/init').set('Cookie', cookie).send(body),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
    }
    const sessionIds = new Set(
      responses.map((res) => (res.body as { sessionId: string }).sessionId),
    );
    expect(sessionIds.size).toBe(1);
    const statuses = responses.map((res) => (res.body as { status: string }).status);
    expect(statuses.filter((status) => status === 'created')).toHaveLength(1);
    expect(statuses.filter((status) => status === 'resumed')).toHaveLength(3);
    expect(await ctx.prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('不同用户使用相同指纹互不影响', async () => {
    const first = await setupUserAndCookie('user_one');
    await setupUserAndCookie('user_two');
    // login cookie for second user
    const cookieTwo = await loginTestUser(ctx.app, 'user_two', 'TestPass1');
    const body = metadata();
    const res1 = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', first.cookie)
      .send(body);
    const res2 = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookieTwo)
      .send(body);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect((res1.body as { sessionId: string }).sessionId).not.toBe(
      (res2.body as { sessionId: string }).sessionId,
    );
    expect(await ctx.prisma.uploadSession.count({ where: { status: 'ACTIVE' } })).toBe(2);
  });
});
