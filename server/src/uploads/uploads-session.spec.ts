import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import request from 'supertest';
import { calculateTotalChunks } from '../files/file-utils';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

function sha256(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function md5(buffer: Buffer): string {
  return createHash('md5').update(buffer).digest('hex');
}

describe('上传会话查询与取消接口', () => {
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

  async function setupUser(username = 'session_user') {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { user, cookie };
  }

  function buildInitBody(fileName: string, content: Buffer) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1\n${fileHash}`);
    return { fileName, totalSize: content.length, fingerprint, fileHash };
  }

  async function initViaApi(cookie: string, fileName: string, content: Buffer) {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(buildInitBody(fileName, content));
    if (res.status !== 200) {
      throw new Error(`init 失败：${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body as { sessionId: string; chunkSize: number; totalChunks: number };
  }

  async function putChunk(cookie: string, sessionId: string, index: number, data: Buffer) {
    return request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/${index}`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(data))
      .send(data);
  }

  async function seedSession(
    userId: bigint,
    options: {
      content: Buffer;
      chunkSize: number;
      status?: 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
    },
  ): Promise<string> {
    const sessionId = randomUUID();
    const totalChunks = calculateTotalChunks(options.content.length, options.chunkSize);
    await ctx.prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`seed:${randomUUID()}`),
        originalName: 'seed.bin',
        totalSize: BigInt(options.content.length),
        chunkSize: options.chunkSize,
        totalChunks,
        fileHash: sha256(options.content),
        status: options.status ?? 'ACTIVE',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return sessionId;
  }

  async function seedChunkWithFile(sessionId: string, index: number, data: Buffer): Promise<void> {
    await storage.writeChunk(sessionId, index, Readable.from([data]));
    await ctx.prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: index,
        chunkSize: data.length,
        checksum: md5(data),
        storageKey: `chunks/${sessionId}/${index}.part`,
      },
    });
  }

  it('GET 会话详情返回实际已完成与缺失分片，删除磁盘分片后反映缺失', async () => {
    const { cookie } = await setupUser();
    const content = Buffer.from('0123456789');
    const init = await initViaApi(cookie, '查询.bin', content);
    expect((await putChunk(cookie, init.sessionId, 0, content)).status).toBe(200);

    const res = await request(ctx.app.getHttpServer())
      .get(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      sessionId: init.sessionId,
      storageType: 'LOCAL',
      status: 'ACTIVE',
      originalName: '查询.bin',
      totalSize: 10,
      chunkSize: 5 * 1024 * 1024,
      totalChunks: 1,
      fileHash: sha256(content),
      uploadedChunks: [0],
      missingChunks: [],
      expiresAt: expect.any(String) as string,
    });

    await storage.deleteChunk(init.sessionId, 0);
    const missing = await request(ctx.app.getHttpServer())
      .get(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(missing.status).toBe(200);
    expect(missing.body).toMatchObject({ uploadedChunks: [], missingChunks: [0] });

    // 完成后查询：非 ACTIVE 状态 uploaded/missing 为空
    await putChunk(cookie, init.sessionId, 0, content);
    const complete = await request(ctx.app.getHttpServer())
      .post(`/api/uploads/${init.sessionId}/complete`)
      .set('Cookie', cookie);
    expect(complete.status).toBe(200);
    const completed = await request(ctx.app.getHttpServer())
      .get(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      status: 'COMPLETED',
      uploadedChunks: [],
      missingChunks: [],
    });
  });

  it('GET 归属校验：非本人/不存在 404，未登录 401', async () => {
    const owner = await setupUser('owner_query');
    await createTestUser(ctx.prisma, { username: 'other_query' });
    const otherCookie = await loginTestUser(ctx.app, 'other_query', 'TestPass1');
    const init = await initViaApi(owner.cookie, 'owner.bin', Buffer.from('x'));

    expect(
      (
        await request(ctx.app.getHttpServer())
          .get(`/api/uploads/${init.sessionId}`)
          .set('Cookie', otherCookie)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .get(`/api/uploads/${init.sessionId}`)
          .set('Cookie', owner.cookie)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .get('/api/uploads/00000000-0000-4000-8000-000000000000')
          .set('Cookie', owner.cookie)
      ).status,
    ).toBe(404);
    expect(
      (await request(ctx.app.getHttpServer()).get(`/api/uploads/${init.sessionId}`)).status,
    ).toBe(401);
  });

  it('DELETE ACTIVE：标记 CANCELED、删除记录与磁盘分片/临时文件、重复取消幂等', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('0123456789');
    const init = await initViaApi(cookie, '取消.bin', content);
    expect((await putChunk(cookie, init.sessionId, 0, content)).status).toBe(200);
    const temp = await storage.writeTempMerge(
      init.sessionId,
      Readable.from([Buffer.from('merge-temp')]),
    );

    const cancel = await request(ctx.app.getHttpServer())
      .delete(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(cancel.status).toBe(204);

    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: init.sessionId },
    });
    expect(session.status).toBe('CANCELED');
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId: init.sessionId } })).toBe(0);
    expect(await storage.statChunk(init.sessionId, 0)).toBeNull();
    const chunkDirEntries = await readdir(
      path.join(getTestDataDir(), 'chunks', init.sessionId),
    ).catch(() => []);
    expect(chunkDirEntries).toEqual([]);
    const tmpEntries = await readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
    expect(tmpEntries).not.toContain(path.basename(temp.storageKey));

    const again = await request(ctx.app.getHttpServer())
      .delete(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(again.status).toBe(204);

    const queried = await request(ctx.app.getHttpServer())
      .get(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(queried.body).toMatchObject({
      status: 'CANCELED',
      uploadedChunks: [],
      missingChunks: [],
    });

    // 取消后无法继续上传/合并，init 会创建新会话
    expect((await putChunk(cookie, init.sessionId, 0, content)).status).toBe(409);
    const completeOld = await request(ctx.app.getHttpServer())
      .post(`/api/uploads/${init.sessionId}/complete`)
      .set('Cookie', cookie);
    expect(completeOld.status).toBe(409);
    const reinit = await initViaApi(cookie, '取消.bin', content);
    expect(reinit.sessionId).not.toBe(init.sessionId);
    expect(await ctx.prisma.uploadSession.count({ where: { userId: user.id } })).toBe(2);
  });

  it('DELETE MERGING 返回 409 UPLOAD_IN_PROGRESS，保留会话与分片', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('test');
    const sessionId = await seedSession(user.id, {
      content,
      chunkSize: 4,
      status: 'MERGING',
    });
    await seedChunkWithFile(sessionId, 0, content);
    const res = await request(ctx.app.getHttpServer())
      .delete(`/api/uploads/${sessionId}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('MERGING');
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
  });

  it('DELETE COMPLETED 被拒绝，文件保留', async () => {
    const { cookie } = await setupUser();
    const content = Buffer.from('done');
    const init = await initViaApi(cookie, '已完成.bin', content);
    expect((await putChunk(cookie, init.sessionId, 0, content)).status).toBe(200);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .post(`/api/uploads/${init.sessionId}/complete`)
          .set('Cookie', cookie)
      ).status,
    ).toBe(200);

    const res = await request(ctx.app.getHttpServer())
      .delete(`/api/uploads/${init.sessionId}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'CONFLICT' });
    expect(await ctx.prisma.file.count()).toBe(1);
  });

  it('DELETE EXPIRED/FAILED 幂等成功并清理残留分片', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('expired');
    for (const status of ['EXPIRED', 'FAILED'] as const) {
      const sessionId = await seedSession(user.id, { content, chunkSize: 7, status });
      await seedChunkWithFile(sessionId, 0, content.subarray(0, 7));
      const temp = await storage.writeTempMerge(sessionId, Readable.from([Buffer.from('tmp')]));
      const res = await request(ctx.app.getHttpServer())
        .delete(`/api/uploads/${sessionId}`)
        .set('Cookie', cookie);
      expect(res.status).toBe(204);
      expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
      expect(await storage.statChunk(sessionId, 0)).toBeNull();
      const tmpEntries = await readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
      expect(tmpEntries).not.toContain(path.basename(temp.storageKey));
      const row = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
      expect(row.status).toBe(status);
    }
  });

  it('DELETE 归属校验：非本人/不存在 404，未登录 401', async () => {
    const owner = await setupUser('owner_cancel');
    await createTestUser(ctx.prisma, { username: 'other_cancel' });
    const otherCookie = await loginTestUser(ctx.app, 'other_cancel', 'TestPass1');
    const init = await initViaApi(owner.cookie, 'owner-cancel.bin', Buffer.from('abc'));

    expect(
      (
        await request(ctx.app.getHttpServer())
          .delete(`/api/uploads/${init.sessionId}`)
          .set('Cookie', otherCookie)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .delete(`/api/uploads/${init.sessionId}`)
          .set('Cookie', owner.cookie)
      ).status,
    ).toBe(204);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .delete('/api/uploads/00000000-0000-4000-8000-000000000000')
          .set('Cookie', owner.cookie)
      ).status,
    ).toBe(404);
    expect(
      (await request(ctx.app.getHttpServer()).delete(`/api/uploads/${init.sessionId}`)).status,
    ).toBe(401);
  });
});
