import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

const CHUNK_SIZE = 5 * 1024 * 1024;

function md5(buffer: Buffer): string {
  return createHash('md5').update(buffer).digest('hex');
}

async function readStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
}

describe('分片上传接口', () => {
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

  function initBody(
    totalSize: number,
    fileName = '测试文件.bin',
    content = Buffer.from('0123456789'),
  ) {
    const fileHash = createHash('sha256').update(content).digest('hex');
    const fingerprint = createHash('sha256')
      .update(`${fileName}\n${totalSize}\n1700000000000\n${fileHash}`)
      .digest('hex');
    return { fileName, totalSize, fingerprint, fileHash };
  }

  async function setupUser(username = 'chunk_user') {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { user, cookie };
  }

  async function initSession(
    cookie: string,
    totalSize = 10,
    content = Buffer.from('0123456789'),
    fileName = '测试文件.bin',
  ): Promise<{ sessionId: string }> {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(initBody(totalSize, fileName, content));
    if (res.status !== 200) {
      throw new Error(`init 失败：${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body as { sessionId: string };
  }

  function putChunk(
    cookie: string,
    sessionId: string,
    index: number,
    buffer: Buffer,
    options?: { md5?: string; contentType?: string | null; contentLength?: string },
  ) {
    let req = request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/${index}`)
      .set('Cookie', cookie);
    if (options?.contentType !== null) {
      req = req.set('Content-Type', options?.contentType ?? 'application/octet-stream');
    }
    req = req.set('X-Chunk-MD5', options?.md5 ?? md5(buffer));
    if (options?.contentLength !== undefined) {
      req = req.set('Content-Length', options.contentLength);
    }
    return req.send(buffer);
  }

  it('上传单个分片成功：流式校验落盘、写入记录、滑动续期', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');
    const res = await putChunk(cookie, sessionId, 0, payload);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      chunkIndex: 0,
      size: 10,
      checksum: md5(payload),
    });

    const record = await ctx.prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId, chunkIndex: 0 } },
    });
    expect(record.chunkSize).toBe(10);
    expect(record.checksum).toBe(md5(payload));
    expect(record.storageKey).toBe(`chunks/${sessionId}/0.part`);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(10);
    expect((await readStream(storage.createChunkReadStream(sessionId, 0))).equals(payload)).toBe(
      true,
    );

    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 24 * 3600 * 1000);

    const status = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(initBody(10));
    expect(status.body).toMatchObject({
      sessionId,
      status: 'resumed',
      uploadedChunks: [0],
      missingChunks: [],
    });
  });

  it('多分片：最后一片大小正确，5MB 分片流式上传', async () => {
    const { cookie } = await setupUser();
    const totalSize = CHUNK_SIZE + 1;
    const fullChunk = Buffer.alloc(CHUNK_SIZE, 7);
    const tailChunk = Buffer.from([9]);
    const fileContent = Buffer.concat([fullChunk, tailChunk]);
    const { sessionId } = await initSession(cookie, totalSize, fileContent);
    const server = ctx.app.getHttpServer();

    const tail = await putChunk(cookie, sessionId, 1, tailChunk);
    expect(tail.status).toBe(200);
    expect(tail.body).toMatchObject({ chunkIndex: 1, size: 1 });

    const full = await putChunk(cookie, sessionId, 0, fullChunk);
    expect(full.status).toBe(200);
    expect(full.body).toMatchObject({ chunkIndex: 0, size: CHUNK_SIZE });

    expect((await storage.statChunk(sessionId, 0))?.size).toBe(CHUNK_SIZE);
    expect((await storage.statChunk(sessionId, 1))?.size).toBe(1);
    const resumed = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(initBody(totalSize, '测试文件.bin', Buffer.alloc(0)));
    // 指纹不同（内容不同）会创建新会话；直接查询当前会话分片状态即可
    expect(resumed.status).toBe(200);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(2);
  });

  it('重复上传同一分片幂等：不重复记录', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');
    const first = await putChunk(cookie, sessionId, 0, payload);
    const second = await putChunk(cookie, sessionId, 0, payload);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(10);
  });

  it('MD5 错误返回 400 CHUNK_CHECKSUM_MISMATCH，清理临时文件且不写记录', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');
    const res = await putChunk(cookie, sessionId, 0, payload, { md5: '0'.repeat(32) });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'CHUNK_CHECKSUM_MISMATCH' });
    expect(await ctx.prisma.uploadChunk.count()).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    const chunkDir = path.join(getTestDataDir(), 'chunks', sessionId);
    const entries = await readdir(chunkDir).catch(() => []);
    expect(entries).toEqual([]);
  });

  it('非法请求头与分片序号被提前拒绝', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');

    const noMd5 = await request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/0`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .send(payload);
    expect(noMd5.status).toBe(400);
    expect(noMd5.body).toMatchObject({ code: 'BAD_REQUEST' });

    const badMd5Format = await putChunk(cookie, sessionId, 0, payload, { md5: 'xyz' });
    expect(badMd5Format.status).toBe(400);

    const wrongType = await putChunk(cookie, sessionId, 0, payload, {
      contentType: 'application/json',
    });
    expect(wrongType.status).toBe(400);

    const outOfRange = await putChunk(cookie, sessionId, 1, payload);
    expect(outOfRange.status).toBe(400);
    expect(outOfRange.body).toMatchObject({ code: 'BAD_REQUEST' });

    const nonNumeric = await putChunk(cookie, sessionId, Number('abc'), payload);
    expect(nonNumeric.status).toBe(400);

    const wrongLength = await putChunk(cookie, sessionId, 0, payload, {
      contentLength: '999',
    });
    expect(wrongLength.status).toBe(400);
    expect(await ctx.prisma.uploadChunk.count()).toBe(0);
  });

  it('已有分片校验值不同返回 409，不覆盖原数据', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const firstPayload = Buffer.from('0123456789');
    const secondPayload = Buffer.from('abcdefghij');
    const first = await putChunk(cookie, sessionId, 0, firstPayload);
    expect(first.status).toBe(200);

    const conflict = await putChunk(cookie, sessionId, 0, secondPayload);
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: 'CONFLICT' });
    const record = await ctx.prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId, chunkIndex: 0 } },
    });
    expect(record.checksum).toBe(md5(firstPayload));
    expect(
      (await readStream(storage.createChunkReadStream(sessionId, 0))).equals(firstPayload),
    ).toBe(true);
  });

  it('磁盘分片丢失或大小损坏时重传可修复', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');
    expect((await putChunk(cookie, sessionId, 0, payload)).status).toBe(200);

    await storage.deleteChunk(sessionId, 0);
    const repair = await putChunk(cookie, sessionId, 0, payload);
    expect(repair.status).toBe(200);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(10);

    await storage.writeChunk(sessionId, 0, Readable.from([Buffer.from('bad')]));
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(3);
    const repair2 = await putChunk(cookie, sessionId, 0, payload);
    expect(repair2.status).toBe(200);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(10);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
  });

  it('会话归属：非本人或不存在会话统一 404', async () => {
    const first = await setupUser('owner_user');
    await createTestUser(ctx.prisma, { username: 'other_user' });
    const otherCookie = await loginTestUser(ctx.app, 'other_user', 'TestPass1');
    const { sessionId } = await initSession(first.cookie);
    const payload = Buffer.from('0123456789');

    const notOwner = await putChunk(otherCookie, sessionId, 0, payload);
    expect(notOwner.status).toBe(404);
    expect(notOwner.body).toMatchObject({ code: 'NOT_FOUND' });

    const missing = await putChunk(
      first.cookie,
      '00000000-0000-4000-8000-000000000000',
      0,
      payload,
    );
    expect(missing.status).toBe(404);

    const anonymous = await request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/0`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(payload))
      .send(payload);
    expect(anonymous.status).toBe(401);
  });

  it('过期/取消/合并中/已完成会话拒绝分片上传', async () => {
    const { cookie } = await setupUser();
    const payload = Buffer.from('0123456789');
    const server = ctx.app.getHttpServer();

    const { sessionId } = await initSession(cookie);
    await ctx.prisma.uploadSession.update({
      where: { id: sessionId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await putChunk(cookie, sessionId, 0, payload);
    expect(expired.status).toBe(410);
    expect(expired.body).toMatchObject({ code: 'SESSION_EXPIRED' });

    const second = await initSession(cookie, 10, payload, 'another.bin');
    await ctx.prisma.uploadSession.update({
      where: { id: second.sessionId },
      data: { status: 'MERGING' },
    });
    const merging = await putChunk(cookie, second.sessionId, 0, payload);
    expect(merging.status).toBe(409);
    expect(merging.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

    await ctx.prisma.uploadSession.update({
      where: { id: second.sessionId },
      data: { status: 'CANCELED' },
    });
    const canceled = await putChunk(cookie, second.sessionId, 0, payload);
    expect(canceled.status).toBe(409);
    expect(canceled.body).toMatchObject({ code: 'CONFLICT' });

    // 会话状态检查应早于分片序号检查
    const canceledBadIndex = await request(server)
      .put(`/api/uploads/${second.sessionId}/chunks/99`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(payload))
      .send(payload);
    expect(canceledBadIndex.status).toBe(409);
  });

  it('并发上传同一分片（相同内容）只产生一条记录', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const payload = Buffer.from('0123456789');
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => putChunk(cookie, sessionId, 0, payload)),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
    }
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(10);
  });

  it('并发上传同一分片（不同内容）仅一个成功，其余 409，数据一致', async () => {
    const { cookie } = await setupUser();
    const { sessionId } = await initSession(cookie);
    const first = Buffer.from('0123456789');
    const second = Buffer.from('abcdefghij');
    const [res1, res2] = await Promise.all([
      putChunk(cookie, sessionId, 0, first),
      putChunk(cookie, sessionId, 0, second),
    ]);
    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const record = await ctx.prisma.uploadChunk.findUniqueOrThrow({
      where: { sessionId_chunkIndex: { sessionId, chunkIndex: 0 } },
    });
    const disk = await readStream(storage.createChunkReadStream(sessionId, 0));
    expect(md5(disk)).toBe(record.checksum);
    expect([md5(first), md5(second)]).toContain(record.checksum);
  });
});
