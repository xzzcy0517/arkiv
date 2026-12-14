import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import request from 'supertest';
import { calculateTotalChunks } from '../files/file-utils';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer): string {
  return createHash('md5').update(input).digest('hex');
}

async function readStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
}

describe('上传模块端到端流程', () => {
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

  function buildInitBody(fileName: string, content: Buffer, lastModified = 1700000000000) {
    const fileHash = sha256(content);
    const fingerprint = sha256(`${fileName}\n${content.length}\n${lastModified}\n${fileHash}`);
    return { fileName, totalSize: content.length, fingerprint, fileHash };
  }

  it('创建会话→并发上传多个分片→合并→最终文件内容与哈希一致', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'flow_user' });
    const cookie = await loginTestUser(ctx.app, 'flow_user', 'TestPass1');
    const content = Buffer.from('0123456789ABCDEFGHIJ');
    const chunkSize = 4;
    const totalChunks = calculateTotalChunks(content.length, chunkSize);
    expect(totalChunks).toBe(5);
    const sessionId = randomUUID();
    await ctx.prisma.uploadSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        fingerprint: sha256(`flow:${sessionId}`),
        originalName: '流程测试.bin',
        totalSize: BigInt(content.length),
        chunkSize,
        totalChunks,
        fileHash: sha256(content),
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const server = ctx.app.getHttpServer();

    const uploads = await Promise.all(
      Array.from({ length: totalChunks }, (_, index) => {
        const chunk = content.subarray(index * chunkSize, (index + 1) * chunkSize);
        return request(server)
          .put(`/api/uploads/${sessionId}/chunks/${index}`)
          .set('Cookie', cookie)
          .set('Content-Type', 'application/octet-stream')
          .set('X-Chunk-MD5', md5(chunk))
          .send(chunk);
      }),
    );
    for (const res of uploads) {
      expect(res.status).toBe(200);
    }
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(totalChunks);

    const query = await request(server).get(`/api/uploads/${sessionId}`).set('Cookie', cookie);
    expect(query.body).toMatchObject({
      status: 'ACTIVE',
      uploadedChunks: [0, 1, 2, 3, 4],
      missingChunks: [],
    });

    const complete = await request(server)
      .post(`/api/uploads/${sessionId}/complete`)
      .set('Cookie', cookie);
    expect(complete.status).toBe(200);
    expect(complete.body).toMatchObject({
      originalName: '流程测试.bin',
      size: content.length,
      category: 'OTHER',
      mimeType: 'application/octet-stream',
    });

    const fileRow = await ctx.prisma.file.findFirstOrThrow();
    expect(fileRow.fileHash).toBe(sha256(content));
    const finalContent = await readStream(storage.createFileReadStream(fileRow.storageKey));
    expect(finalContent.equals(content)).toBe(true);
    expect(sha256(finalContent)).toBe(sha256(content));
    expect(await ctx.prisma.uploadChunk.count({ where: { sessionId } })).toBe(0);
    expect(await storage.statChunk(sessionId, 0)).toBeNull();
  });

  it('本地文件变化（指纹变化）创建新会话，不误续传旧会话', async () => {
    const user = await createTestUser(ctx.prisma, { username: 'fingerprint_user' });
    const cookie = await loginTestUser(ctx.app, 'fingerprint_user', 'TestPass1');
    const server = ctx.app.getHttpServer();
    const contentA = Buffer.from('version-A');
    const contentB = Buffer.from('version-B');

    const first = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(buildInitBody('本地文件.txt', contentA));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: 'created', uploadedChunks: [], missingChunks: [0] });
    const firstId = (first.body as { sessionId: string }).sessionId;

    // 同一文件名与大小、内容哈希/指纹变化（模拟本地文件被修改后重新上传）
    const second = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(buildInitBody('本地文件.txt', contentB));
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({
      status: 'created',
      uploadedChunks: [],
      missingChunks: [0],
    });
    const secondId = (second.body as { sessionId: string }).sessionId;
    expect(secondId).not.toBe(firstId);
    expect(
      await ctx.prisma.uploadSession.count({ where: { userId: user.id, status: 'ACTIVE' } }),
    ).toBe(2);

    // 原指纹再次 init 仍恢复到原会话
    const resumed = await request(server)
      .post('/api/uploads/init')
      .set('Cookie', cookie)
      .send(buildInitBody('本地文件.txt', contentA));
    expect(resumed.status).toBe(200);
    expect(resumed.body).toMatchObject({ sessionId: firstId, status: 'resumed' });
  });
});
