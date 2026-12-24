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
import { UploadsService } from './uploads.service';

function sha256(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}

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

describe('合并完成接口', () => {
  let ctx: TestAppContext;
  let storage: StorageService;
  let uploadsService: UploadsService;

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(StorageService);
    uploadsService = ctx.app.get(UploadsService);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await resetTestStorage(storage);
  });

  async function setupUser(username = 'complete_user') {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { user, cookie };
  }

  async function listTmp(): Promise<string[]> {
    return readdir(path.join(getTestDataDir(), 'tmp')).catch(() => []);
  }

  function buildInitBody(fileName: string, content: Buffer) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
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
    return res.body as { sessionId: string; totalChunks: number };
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
      fileName?: string;
      content: Buffer;
      chunkSize: number;
      status?: 'ACTIVE' | 'MERGING' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'FAILED';
      expiresAt?: Date;
      fileHash?: string;
    },
  ): Promise<{ sessionId: string; totalChunks: number }> {
    const fileName = options.fileName ?? 'seed.bin';
    const totalSize = options.content.length;
    const totalChunks = calculateTotalChunks(totalSize, options.chunkSize);
    const sessionId = randomUUID();
    await ctx.prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId,
        fingerprint: sha256(`${fileName}:${totalSize}:${randomUUID()}`),
        originalName: fileName,
        totalSize: BigInt(totalSize),
        chunkSize: options.chunkSize,
        totalChunks,
        fileHash: options.fileHash ?? sha256(options.content),
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return { sessionId, totalChunks };
  }

  async function seedChunk(sessionId: string, index: number, data: Buffer): Promise<void> {
    const checksum = md5(data);
    await storage.writeChunk(sessionId, index, Readable.from([data]));
    await ctx.prisma.uploadChunk.create({
      data: {
        sessionId,
        chunkIndex: index,
        chunkSize: data.length,
        checksum,
        storageKey: `chunks/${sessionId}/${index}.part`,
      },
    });
  }

  async function seedAllChunks(
    sessionId: string,
    content: Buffer,
    chunkSize: number,
    skip?: number,
  ): Promise<void> {
    const totalChunks = calculateTotalChunks(content.length, chunkSize);
    for (let index = 0; index < totalChunks; index += 1) {
      if (index === skip) continue;
      await seedChunk(
        sessionId,
        index,
        content.subarray(index * chunkSize, (index + 1) * chunkSize),
      );
    }
  }

  function completeRequest(cookie: string, sessionId: string) {
    return request(ctx.app.getHttpServer())
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
  }

  it('普通单分片文件：初始化→上传→合并成功，返回完整文件记录并清理分片', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('%PDF-1.4 hello arkiv');
    const { sessionId } = await initViaApi(cookie, '报告.PDF', content);
    expect((await putChunk(cookie, sessionId, 0, content)).status).toBe(200);

    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(200);
    const fileItem = res.body as Record<string, unknown>;
    expect(fileItem).toMatchObject({
      originalName: '报告.PDF',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/pdf',
      size: content.length,
      uploaderId: user.id.toString(),
      uploaderUsername: 'complete_user',
      storageType: 'LOCAL',
    });
    expect(typeof fileItem.id).toBe('string');
    expect(typeof fileItem.uploadedAt).toBe('string');
    expect(fileItem.uploadedAt as string).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Object.keys(fileItem).sort()).toEqual([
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
    ]);

    const dbFile = await ctx.prisma.file.findUniqueOrThrow({
      where: { id: BigInt(fileItem.id as string) },
    });
    expect(dbFile.storageKey).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f-]{36}\.pdf$/);
    expect(dbFile.fileHash).toBe(sha256(content));
    expect(dbFile.fingerprint).toBe(buildInitBody('报告.PDF', content).fingerprint);
    expect((await storage.statFile(dbFile.storageKey))?.size).toBe(content.length);
    expect(
      (await readStream(storage.createFileReadStream(dbFile.storageKey))).equals(content),
    ).toBe(true);

    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('COMPLETED');
    expect(session.completedFileId).toBe(dbFile.id);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
    expect(await listTmp()).toEqual([]);

    // 幂等：再次 complete 返回同一文件记录
    const again = await completeRequest(cookie, sessionId);
    expect(again.status).toBe(200);
    expect((again.body as { id: string; storageType: string }).id).toBe(fileItem.id);
    expect((again.body as { storageType: string }).storageType).toBe('LOCAL');
    expect(await ctx.prisma.file.count()).toBe(1);
  });

  it('0 字节文件可直接合并，生成大小为 0 的最终文件', async () => {
    const { cookie } = await setupUser();
    const empty = Buffer.alloc(0);
    const { sessionId, totalChunks } = await initViaApi(cookie, '空文件.txt', empty);
    expect(totalChunks).toBe(0);

    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      originalName: '空文件.txt',
      extension: 'txt',
      category: 'OTHER',
      mimeType: 'text/plain',
      size: 0,
    });
    const fileRow = await ctx.prisma.file.findFirstOrThrow();
    expect(fileRow.fileHash).toBe(sha256(Buffer.alloc(0)));
    expect((await storage.statFile(fileRow.storageKey))?.size).toBe(0);
    expect((await readStream(storage.createFileReadStream(fileRow.storageKey))).length).toBe(0);
  });

  it('恰好整分片倍数：最后一片大小等于 chunkSize 合并成功', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('1234567890AB');
    const { sessionId } = await seedSession(user.id, {
      fileName: 'exact.bin',
      content,
      chunkSize: content.length,
    });
    await seedAllChunks(sessionId, content, content.length);
    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ size: content.length, originalName: 'exact.bin' });
    const fileRow = await ctx.prisma.file.findFirstOrThrow();
    expect(
      (await readStream(storage.createFileReadStream(fileRow.storageKey))).equals(content),
    ).toBe(true);
  });

  it('多分片缺片返回 409 UPLOAD_INCOMPLETE，补齐后合并成功', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('0123456789');
    const { sessionId } = await seedSession(user.id, {
      fileName: 'multi.bin',
      content,
      chunkSize: 4,
    });
    // totalSize 10, chunkSize 4 => 3 片（4,4,2）；缺 index 1
    await seedAllChunks(sessionId, content, 4, 1);

    const incomplete = await completeRequest(cookie, sessionId);
    expect(incomplete.status).toBe(409);
    expect(incomplete.body).toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    const details = (incomplete.body as { details?: { missingChunks?: number[] } }).details;
    expect(details?.missingChunks).toEqual([1]);
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(await ctx.prisma.file.count()).toBe(0);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(2);
    expect(await listTmp()).toEqual([]);

    // 通过 API 补传缺失分片后完成
    const missingData = content.subarray(4, 8);
    expect((await putChunk(cookie, sessionId, 1, missingData)).status).toBe(200);
    const ok = await completeRequest(cookie, sessionId);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ size: 10, originalName: 'multi.bin' });
    const fileRow = await ctx.prisma.file.findFirstOrThrow();
    expect(
      (await readStream(storage.createFileReadStream(fileRow.storageKey))).equals(content),
    ).toBe(true);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  });

  it('坏片：MD5 与记录不符返回 422 CHUNK_CORRUPTED，删除坏片并保留其他分片可重传', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('0123456789');
    const { sessionId } = await seedSession(user.id, {
      fileName: 'corrupt.bin',
      content,
      chunkSize: 4,
    });
    await seedAllChunks(sessionId, content, 4);
    // 篡改磁盘上第 1 片内容（大小相同、MD5 不符）
    await storage.writeChunk(sessionId, 1, Readable.from([Buffer.from('XXXX')]));

    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'CHUNK_CORRUPTED' });
    expect((res.body as { details?: { missingChunks?: number[] } }).details?.missingChunks).toEqual(
      [1],
    );
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(await ctx.prisma.file.count()).toBe(0);
    const remaining = await ctx.prisma.uploadChunk.findMany({
      where: { sessionId },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(remaining.map((item) => item.chunkIndex)).toEqual([0, 2]);
    expect(await storage.statChunk(sessionId, 1)).toBeNull();
    expect(await storage.statChunk(sessionId, 0)).not.toBeNull();
    expect(await storage.statChunk(sessionId, 2)).not.toBeNull();
    expect(await listTmp()).toEqual([]);

    const repaired = await putChunk(cookie, sessionId, 1, content.subarray(4, 8));
    expect(repaired.status).toBe(200);
    const success = await completeRequest(cookie, sessionId);
    expect(success.status).toBe(200);
    const fileRow = await ctx.prisma.file.findFirstOrThrow();
    expect(
      (await readStream(storage.createFileReadStream(fileRow.storageKey))).equals(content),
    ).toBe(true);
  });

  it('整文件哈希不符返回 422 FILE_HASH_MISMATCH，保留分片并回退 ACTIVE', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('012345');
    const { sessionId } = await seedSession(user.id, {
      fileName: 'hash.bin',
      content,
      chunkSize: 3,
      fileHash: sha256('wrong content'),
    });
    await seedAllChunks(sessionId, content, 3);

    const res = await completeRequest(cookie, sessionId);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'FILE_HASH_MISMATCH' });
    expect((res.body as { details?: { reason?: string } }).details?.reason).toBe('hash');
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('ACTIVE');
    expect(await ctx.prisma.file.count()).toBe(0);
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(2);
    expect(await storage.statChunk(sessionId, 0)).not.toBeNull();
    expect(await storage.statChunk(sessionId, 1)).not.toBeNull();
    expect(await listTmp()).toEqual([]);
  });

  it('同名文件依次上传自动重命名为 报告.pdf / 报告(1).pdf', async () => {
    const { cookie } = await setupUser();
    const firstContent = Buffer.from('first-content');
    const secondContent = Buffer.from('second-content');

    const firstInit = await initViaApi(cookie, '年度报告.pdf', firstContent);
    await putChunk(cookie, firstInit.sessionId, 0, firstContent);
    const first = await completeRequest(cookie, firstInit.sessionId);
    expect(first.status).toBe(200);
    expect((first.body as { originalName: string }).originalName).toBe('年度报告.pdf');

    const secondInit = await initViaApi(cookie, '年度报告.pdf', secondContent);
    await putChunk(cookie, secondInit.sessionId, 0, secondContent);
    const second = await completeRequest(cookie, secondInit.sessionId);
    expect(second.status).toBe(200);
    expect((second.body as { originalName: string }).originalName).toBe('年度报告(1).pdf');

    const files = await ctx.prisma.file.findMany({ orderBy: { id: 'asc' } });
    expect(files).toHaveLength(2);
    expect(files.map((f) => f.originalName)).toEqual(['年度报告.pdf', '年度报告(1).pdf']);
    expect(files[0]?.storageKey).not.toBe(files[1]?.storageKey);
    expect(
      (await readStream(storage.createFileReadStream(files[0].storageKey))).equals(firstContent),
    ).toBe(true);
    expect(
      (await readStream(storage.createFileReadStream(files[1].storageKey))).equals(secondContent),
    ).toBe(true);
  });

  it('并发完成同名文件：唯一约束冲突重试生成不同文件名', async () => {
    const { user, cookie } = await setupUser();
    const firstContent = Buffer.from('AAAA');
    const secondContent = Buffer.from('BBBB');
    const s1 = await seedSession(user.id, {
      fileName: '并发同名.txt',
      content: firstContent,
      chunkSize: 2,
    });
    const s2 = await seedSession(user.id, {
      fileName: '并发同名.txt',
      content: secondContent,
      chunkSize: 2,
    });
    await seedAllChunks(s1.sessionId, firstContent, 2);
    await seedAllChunks(s2.sessionId, secondContent, 2);

    const [r1, r2] = await Promise.all([
      completeRequest(cookie, s1.sessionId),
      completeRequest(cookie, s2.sessionId),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const files = await ctx.prisma.file.findMany();
    expect(files).toHaveLength(2);
    expect(files.map((f) => f.originalName).sort()).toEqual(['并发同名(1).txt', '并发同名.txt']);
    const contents = await Promise.all(
      files.map(async (f) =>
        (await readStream(storage.createFileReadStream(f.storageKey))).toString(),
      ),
    );
    expect(contents.sort()).toEqual(['AAAA', 'BBBB']);
  });

  it('并发 complete 同一会话只生成一个文件记录', async () => {
    const { user, cookie } = await setupUser();
    const content = Buffer.from('0123456789');
    const { sessionId } = await seedSession(user.id, {
      fileName: 'concurrent.bin',
      content,
      chunkSize: 4,
    });
    await seedAllChunks(sessionId, content, 4);

    const responses = await Promise.all(
      Array.from({ length: 3 }, () => completeRequest(cookie, sessionId)),
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((status) => status === 200).length).toBeGreaterThanOrEqual(1);
    for (const res of responses) {
      if (res.status === 409) {
        expect(res.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });
      } else {
        expect(res.status).toBe(200);
      }
    }
    const okIds = new Set(
      responses.filter((r) => r.status === 200).map((r) => (r.body as { id: string }).id),
    );
    expect(okIds.size).toBe(1);
    expect(await ctx.prisma.file.count()).toBe(1);
    const session = await ctx.prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe('COMPLETED');
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
  });

  it('完成接口状态与归属校验：404/401/410/409', async () => {
    const owner = await setupUser('owner_complete');
    await createTestUser(ctx.prisma, { username: 'other_complete' });
    const otherCookie = await loginTestUser(ctx.app, 'other_complete', 'TestPass1');
    const content = Buffer.from('test');

    const active = await seedSession(owner.user.id, {
      fileName: 'state.bin',
      content,
      chunkSize: 4,
    });
    await seedAllChunks(active.sessionId, content, 4);

    expect((await completeRequest(otherCookie, active.sessionId)).status).toBe(404);
    expect(
      (await request(ctx.app.getHttpServer()).post(`/api/uploads/${active.sessionId}/complete`))
        .status,
    ).toBe(401);

    const canceled = await seedSession(owner.user.id, {
      fileName: 'canceled.bin',
      content,
      chunkSize: 4,
      status: 'CANCELED',
    });
    const canceledRes = await completeRequest(owner.cookie, canceled.sessionId);
    expect(canceledRes.status).toBe(409);
    expect(canceledRes.body).toMatchObject({ code: 'CONFLICT' });

    const merging = await seedSession(owner.user.id, {
      fileName: 'merging.bin',
      content,
      chunkSize: 4,
      status: 'MERGING',
    });
    const mergingRes = await completeRequest(owner.cookie, merging.sessionId);
    expect(mergingRes.status).toBe(409);
    expect(mergingRes.body).toMatchObject({ code: 'UPLOAD_IN_PROGRESS' });

    const expired = await seedSession(owner.user.id, {
      fileName: 'expired.bin',
      content,
      chunkSize: 4,
      status: 'EXPIRED',
    });
    const expiredRes = await completeRequest(owner.cookie, expired.sessionId);
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body).toMatchObject({ code: 'SESSION_EXPIRED' });

    const expiredActive = await seedSession(owner.user.id, {
      fileName: 'expired-active.bin',
      content,
      chunkSize: 4,
      expiresAt: new Date(Date.now() - 1000),
    });
    const expiredActiveRes = await completeRequest(owner.cookie, expiredActive.sessionId);
    expect(expiredActiveRes.status).toBe(410);
    expect(expiredActiveRes.body).toMatchObject({ code: 'SESSION_EXPIRED' });
    const expiredRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: expiredActive.sessionId },
    });
    expect(expiredRow.status).toBe('EXPIRED');

    const failed = await seedSession(owner.user.id, {
      fileName: 'failed.bin',
      content,
      chunkSize: 4,
      status: 'FAILED',
    });
    const failedRes = await completeRequest(owner.cookie, failed.sessionId);
    expect(failedRes.status).toBe(409);
    expect(failedRes.body).toMatchObject({ code: 'CONFLICT' });

    const missing = await completeRequest(owner.cookie, '00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
  });

  it('恢复长时间卡住的 MERGING 会话：回退 ACTIVE 并清理临时合并文件', async () => {
    const { user } = await setupUser();
    const content = Buffer.from('recover');
    const stale = await seedSession(user.id, {
      fileName: 'stale.bin',
      content,
      chunkSize: 4,
      status: 'MERGING',
    });
    const fresh = await seedSession(user.id, {
      fileName: 'fresh.bin',
      content,
      chunkSize: 4,
      status: 'MERGING',
    });
    const temp = await storage.writeTempMerge(stale.sessionId, Readable.from([content]));
    const freshTemp = await storage.writeTempMerge(fresh.sessionId, Readable.from([content]));
    const oldDate = new Date(Date.now() - 31 * 60 * 1000);
    await ctx.prisma
      .$executeRaw`UPDATE upload_sessions SET updated_at = ${oldDate} WHERE id = ${stale.sessionId}`;

    const recovered = await uploadsService.recoverStaleMergingSessions();
    expect(recovered).toBe(1);
    const staleRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: stale.sessionId },
    });
    expect(staleRow.status).toBe('ACTIVE');
    const freshRow = await ctx.prisma.uploadSession.findUniqueOrThrow({
      where: { id: fresh.sessionId },
    });
    expect(freshRow.status).toBe('MERGING');
    const tmpFiles = await listTmp();
    expect(tmpFiles).not.toContain(path.basename(temp.storageKey));
    expect(tmpFiles).toContain(path.basename(freshTemp.storageKey));
  });
});
