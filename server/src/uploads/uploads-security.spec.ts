import { createHash } from 'node:crypto';
import * as http from 'node:http';
import { readdir } from 'node:fs/promises';
import { AddressInfo } from 'node:net';
import * as path from 'node:path';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer): string {
  return createHash('md5').update(input).digest('hex');
}

describe('上传接口安全与异常处理', () => {
  let ctx: TestAppContext;
  let storage: StorageService;
  let port: number;

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(StorageService);
    await ctx.app.listen(0, '127.0.0.1');
    port = (ctx.app.getHttpServer().address() as AddressInfo).port;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await resetTestStorage(storage);
  });

  function initBody(fileName: string, content: Buffer) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1\n${fileHash}`);
    return { fileName, totalSize: content.length, fingerprint, fileHash };
  }

  async function setupUserCookie(username: string): Promise<{ id: bigint; cookie: string }> {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { id: user.id, cookie };
  }

  async function initSession(cookie: string, content: Buffer): Promise<string> {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(initBody('security.bin', content));
    if (res.status !== 200) throw new Error(`init 失败：${res.status}`);
    return (res.body as { sessionId: string }).sessionId;
  }

  function putChunk(cookie: string, sessionId: string, index: number, content: Buffer) {
    return request(ctx.app.getHttpServer())
      .put(`/api/uploads/${sessionId}/chunks/${index}`)
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Chunk-MD5', md5(content))
      .send(content);
  }

  it('所有上传接口非本人统一返回 404，不泄露会话存在性', async () => {
    const owner = await setupUserCookie('sec_owner');
    const other = await setupUserCookie('sec_other');
    const content = Buffer.from('0123456789');
    const sessionId = await initSession(owner.cookie, content);
    const server = ctx.app.getHttpServer();

    const responses = await Promise.all([
      request(server).get(`/api/uploads/${sessionId}`).set('Cookie', other.cookie),
      request(server)
        .put(`/api/uploads/${sessionId}/chunks/0`)
        .set('Cookie', other.cookie)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Chunk-MD5', md5(content))
        .send(content),
      request(server).put(`/api/uploads/${sessionId}/parts/0`).set('Cookie', other.cookie).send({}),
      request(server).post(`/api/uploads/${sessionId}/credentials`).set('Cookie', other.cookie),
      request(server).post(`/api/uploads/${sessionId}/complete`).set('Cookie', other.cookie),
      request(server).delete(`/api/uploads/${sessionId}`).set('Cookie', other.cookie),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND', message: '上传会话不存在' });
    }

    const anonymousResponses = await Promise.all([
      request(server).get(`/api/uploads/${sessionId}`),
      request(server)
        .put(`/api/uploads/${sessionId}/chunks/0`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Chunk-MD5', md5(content))
        .send(content),
      request(server).put(`/api/uploads/${sessionId}/parts/0`).send({}),
      request(server).post(`/api/uploads/${sessionId}/credentials`),
      request(server).post(`/api/uploads/${sessionId}/complete`),
      request(server).delete(`/api/uploads/${sessionId}`),
    ]);
    for (const res of anonymousResponses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });
    }

    const sessionRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(sessionRow.status).toBe('ACTIVE');
    expect(other.id).not.toBe(owner.id);
  });

  it('客户端中途断开连接：销毁流、清理临时文件、不写记录，之后可正常重传', async () => {
    const { cookie } = await setupUserCookie('abort_user');
    const content = Buffer.alloc(100, 7);
    const sessionId = await initSession(cookie, content);

    await new Promise<void>((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        method: 'PUT',
        path: `/api/uploads/${sessionId}/chunks/0`,
        headers: {
          Cookie: cookie,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(content.length),
          'X-Chunk-MD5': md5(content),
        },
      });
      req.on('error', () => undefined);
      req.write(content.subarray(0, 10));
      setTimeout(() => {
        req.destroy();
        setTimeout(resolve, 150);
      }, 150);
    });

    // 等待服务端清理完成（轮询最多 2 秒）
    const chunkDir = path.join(getTestDataDir(), 'chunks', sessionId);
    let leftovers: string[] = [];
    for (let attempt = 0; attempt < 40; attempt += 1) {
      leftovers = await readdir(chunkDir).catch(() => []);
      const count = await ctx.prisma.uploadChunk.count({ where: { sessionId } });
      if (leftovers.length === 0 && count === 0) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(leftovers).toEqual([]);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();

    const retry = await putChunk(cookie, sessionId, 0, content);
    expect(retry.status).toBe(200);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(1);
    expect((await storage.statChunk(sessionId, 0))?.size).toBe(content.length);
  });

  it('并发 complete 与 cancel：状态互斥，结果保持一致', async () => {
    const { cookie } = await setupUserCookie('race_user');
    const content = Buffer.from('race-content');
    const sessionId = await initSession(cookie, content);
    expect((await putChunk(cookie, sessionId, 0, content)).status).toBe(200);
    const server = ctx.app.getHttpServer();

    const [completeRes, cancelRes] = await Promise.all([
      request(server).post(`/api/uploads/${sessionId}/complete`).set('Cookie', cookie),
      request(server).delete(`/api/uploads/${sessionId}`).set('Cookie', cookie),
    ]);

    const fileCount = await ctx.prisma.file.count();
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    if (completeRes.status === 200) {
      expect(cancelRes.status).toBe(409);
      const cancelCode = (cancelRes.body as { code?: string }).code;
      expect(['UPLOAD_IN_PROGRESS', 'CONFLICT']).toContain(cancelCode);
      expect(session.status).toBe('COMPLETED');
      expect(fileCount).toBe(1);
    } else {
      expect(cancelRes.status).toBe(204);
      expect(completeRes.status).toBe(409);
      expect(completeRes.body).toMatchObject({ code: 'CONFLICT' });
      expect(session.status).toBe('CANCELED');
      expect(fileCount).toBe(0);
    }
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  });

  it('合并期间（MERGING）拒绝分片写入、取消与二次合并', async () => {
    const { id, cookie } = await setupUserCookie('merging_guard');
    const content = Buffer.from('data');
    const sessionId = await initSession(cookie, content);
    await ctx.prisma.uploadSession.update({
      where: { id: sessionId },
      data: { status: 'MERGING' },
    });
    const server = ctx.app.getHttpServer();

    const put = await putChunk(cookie, sessionId, 0, content);
    expect(put.status).toBe(409);
    expect(put.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

    const del = await request(server).delete(`/api/uploads/${sessionId}`).set('Cookie', cookie);
    expect(del.status).toBe(409);
    expect(del.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

    const complete = await request(server)
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
    expect(complete.status).toBe(409);
    expect(complete.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

    const row = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row.userId).toBe(id);
    expect(row.status).toBe('MERGING');
  });
});
