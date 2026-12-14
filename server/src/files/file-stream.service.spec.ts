import { createHash, randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { Readable } from 'node:stream';
import * as path from 'node:path';
import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory } from '@prisma/client';
import { Request, Response } from 'express';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { FileStreamService } from './file-stream.service';
import { FilesModule } from './files.module';

@Controller('stream-test')
class StreamTestController {
  constructor(private readonly streamService: FileStreamService) {}

  @Get(':id')
  async stream(@Req() req: Request, @Res() res: Response, @Param('id') id: string): Promise<void> {
    await this.streamService.serveFileById(req, res, id, {
      disposition: 'inline',
      contentType: 'application/octet-stream',
    });
  }
}

describe('流式文件读取服务（Range / HEAD）', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let cookie: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, FilesModule],
      controllers: [StreamTestController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    await createTestUser(prisma, { username: 'stream_user' });
    cookie = await loginTestUser(app, 'stream_user', 'TestPass1');
  });

  async function seedFile(content: Buffer, options?: { dbSize?: number; fileName?: string }) {
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([content]));
    const storageKey = await storage.commitTempToFinal(temp.storageKey, 'bin');
    const file = await prisma.file.create({
      data: {
        originalName: options?.fileName ?? '测试文件.bin',
        storageKey,
        extension: 'bin',
        category: FileCategory.OTHER,
        mimeType: 'application/octet-stream',
        size: BigInt(options?.dbSize ?? content.length),
        uploaderUsername: 'stream_user',
      },
    });
    return { file, storageKey };
  }

  it('完整 GET 200：正确头、内容与安全头', async () => {
    const content = Buffer.from('0123456789');
    const { file } = await seedFile(content);
    const res = await request(app.getHttpServer())
      .get(`/api/stream-test/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['content-length']).toBe('10');
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-type']).toContain('application/octet-stream');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['etag']).toMatch(/^"\d+-10-\d+"$/);
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="/);
    expect(Buffer.from(res.body as Buffer).toString()).toBe('0123456789');
    expect(
      createHash('sha256')
        .update(res.body as Buffer)
        .digest('hex'),
    ).toBe(createHash('sha256').update(content).digest('hex'));
  });

  it('Range 首段/中段/尾段/开放尾/后缀/超长截断返回 206', async () => {
    const content = Buffer.from('0123456789');
    const { file } = await seedFile(content);
    const url = `/api/stream-test/${file.id.toString()}`;
    const cases: Array<[string, string, string]> = [
      ['bytes=0-3', '0-3/10', '0123'],
      ['bytes=3-6', '3-6/10', '3456'],
      ['bytes=7-', '7-9/10', '789'],
      ['bytes=-2', '8-9/10', '89'],
      ['bytes=5-100', '5-9/10', '56789'],
    ];
    for (const [range, contentRange, expected] of cases) {
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', cookie)
        .set('Range', range);
      expect(res.status).toBe(206);
      expect(res.headers['content-range']).toBe(`bytes ${contentRange}`);
      expect(res.headers['content-length']).toBe(String(expected.length));
      expect(res.headers['accept-ranges']).toBe('bytes');
      expect(Buffer.from(res.body as Buffer).toString()).toBe(expected);
    }
  });

  it('非法/越界/多区间 Range 返回 416 + Content-Range bytes */size', async () => {
    const { file } = await seedFile(Buffer.from('0123456789'));
    const url = `/api/stream-test/${file.id.toString()}`;
    for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=0-1,3-4', 'bytes=abc', 'bytes=-0']) {
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', cookie)
        .set('Range', range);
      expect(res.status).toBe(416);
      expect(res.headers['content-range']).toBe('bytes */10');
      expect(res.body).toMatchObject({ code: 'RANGE_NOT_SATISFIABLE' });
    }
  });

  it('HEAD 请求返回同等响应头且无 body（含 Range）', async () => {
    const { file } = await seedFile(Buffer.from('0123456789'));
    const url = `/api/stream-test/${file.id.toString()}`;
    const full = await request(app.getHttpServer()).head(url).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(full.headers['content-length']).toBe('10');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.text ?? '').toBe('');

    const ranged = await request(app.getHttpServer())
      .head(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=2-5');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe('bytes 2-5/10');
    expect(ranged.headers['content-length']).toBe('4');
  });

  it('0 字节文件：GET 200 空内容，Range 416', async () => {
    const { file } = await seedFile(Buffer.alloc(0));
    const url = `/api/stream-test/${file.id.toString()}`;
    const full = await request(app.getHttpServer()).get(url).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(full.headers['content-length']).toBe('0');
    expect(full.headers['accept-ranges']).toBe('bytes');

    const ranged = await request(app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-');
    expect(ranged.status).toBe(416);
    expect(ranged.headers['content-range']).toBe('bytes */0');
  });

  it('数据库大小与磁盘不一致时按磁盘实际大小处理；磁盘缺失返回 404', async () => {
    const { file, storageKey } = await seedFile(Buffer.from('0123456789'), { dbSize: 9999 });
    const url = `/api/stream-test/${file.id.toString()}`;
    const res = await request(app.getHttpServer()).get(url).set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['content-length']).toBe('10');
    const ranged = await request(app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-2');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe('bytes 0-2/10');

    // 删除最终文件
    const filePath = path.join(getTestDataDir(), ...storageKey.split('/'));
    await unlink(filePath);
    const missing = await request(app.getHttpServer()).get(url).set('Cookie', cookie);
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('ETag 支持 If-None-Match 304；未知/非法 ID 404', async () => {
    const { file } = await seedFile(Buffer.from('etag'));
    const url = `/api/stream-test/${file.id.toString()}`;
    const first = await request(app.getHttpServer()).get(url).set('Cookie', cookie);
    const etag = first.headers['etag'] ?? '';
    const cached = await request(app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('If-None-Match', etag);
    expect(cached.status).toBe(304);
    expect(cached.text ?? '').toBe('');

    expect(
      (await request(app.getHttpServer()).get('/api/stream-test/abc').set('Cookie', cookie)).status,
    ).toBe(404);
    expect(
      (await request(app.getHttpServer()).get('/api/stream-test/999999').set('Cookie', cookie))
        .status,
    ).toBe(404);
    expect((await request(app.getHttpServer()).get(url)).status).toBe(401);
  });
});
