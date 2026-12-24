import { createHash, randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { FileCategory } from '@prisma/client';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { getTestDataDir, resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

describe('下载与内联内容接口', () => {
  let ctx: TestAppContext;
  let storage: StorageService;
  let cookie: string;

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
    await createTestUser(ctx.prisma, { username: 'download_user' });
    cookie = await loginTestUser(ctx.app, 'download_user', 'TestPass1');
  });

  async function seedFile(
    fileName: string,
    content: Buffer,
    category: FileCategory,
    extension: string,
    mimeType: string,
  ) {
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([content]));
    const storageKey = await storage.commitTempToFinal(temp.storageKey, extension);
    return ctx.prisma.file.create({
      data: {
        originalName: fileName,
        storageKey,
        extension,
        category,
        mimeType,
        size: BigInt(content.length),
        uploaderUsername: 'download_user',
      },
    });
  }

  it('可内联类型（PDF/图片/视频/音频/SVG）通过 /content 返回 inline 与原 MIME 及安全头', async () => {
    const cases: Array<[string, FileCategory, string, string]> = [
      ['文档 报告.pdf', FileCategory.PDF, 'pdf', 'application/pdf'],
      ['图片 01.png', FileCategory.IMAGE, 'png', 'image/png'],
      ['图标.svg', FileCategory.IMAGE, 'svg', 'image/svg+xml'],
      ['演示视频.mp4', FileCategory.VIDEO, 'mp4', 'video/mp4'],
      ['语音.mp3', FileCategory.AUDIO, 'mp3', 'audio/mpeg'],
    ];
    for (const [name, category, extension, mime] of cases) {
      const content = Buffer.from(`content-of-${name}`);
      const file = await seedFile(name, content, category, extension, mime);
      const res = await request(ctx.app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain(mime);
      expect(res.headers['content-disposition']).toMatch(/^inline; filename="/);
      expect(res.headers['content-disposition']).toContain("filename*=UTF-8''");
      expect(res.headers['content-security-policy']).toBe(
        "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['accept-ranges']).toBe('bytes');
      expect(Buffer.from(res.body as Buffer).equals(content)).toBe(true);
    }
  });

  it('视频 /content 支持 Range 拖动定位（206）与非法 Range（416）', async () => {
    const content = Buffer.from('0123456789ABCDEF');
    const file = await seedFile('视频.mp4', content, FileCategory.VIDEO, 'mp4', 'video/mp4');
    const url = `/api/files/${file.id.toString()}/content`;

    const partial = await request(ctx.app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=4-9');
    expect(partial.status).toBe(206);
    expect(partial.headers['content-range']).toBe('bytes 4-9/16');
    expect(partial.headers['content-length']).toBe('6');
    expect(partial.headers['content-type']).toContain('video/mp4');
    expect(Buffer.from(partial.body as Buffer).toString()).toBe('456789');

    const invalid = await request(ctx.app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=99-');
    expect(invalid.status).toBe(416);
    expect(invalid.headers['content-range']).toBe('bytes */16');
  });

  it('非预览类型 /content 强制 attachment + application/octet-stream 并保留 CSP sandbox', async () => {
    const cases: Array<[string, FileCategory, string, string]> = [
      [
        '合同.docx',
        FileCategory.WORD,
        'docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      ['网页.html', FileCategory.OTHER, 'html', 'text/html'],
      ['压缩包.zip', FileCategory.OTHER, 'zip', 'application/zip'],
      ['表格.xlsx', FileCategory.EXCEL, 'xlsx', 'application/vnd.ms-excel'],
    ];
    for (const [name, category, extension, mime] of cases) {
      const content = Buffer.from(`<script>alert(1)</script>${name}`);
      const file = await seedFile(name, content, category, extension, mime);
      const res = await request(ctx.app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/octet-stream');
      expect(res.headers['content-disposition']).toMatch(/^attachment; filename="/);
      expect(res.headers['content-security-policy']).toContain('sandbox');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.from(res.body as Buffer).equals(content)).toBe(true);
    }
  });

  it('下载：内容/大小/SHA-256 一致，中文文件名 RFC 5987 正确编码，支持 Range 与 HEAD', async () => {
    const content = Buffer.from('这是原始文件内容，用于校验下载结果。'.repeat(10));
    const originalName = '年度 报告(终稿).pdf';
    const file = await seedFile(originalName, content, FileCategory.PDF, 'pdf', 'application/pdf');
    const url = `/api/files/${file.id.toString()}/download`;

    const res = await request(ctx.app.getHttpServer()).get(url).set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-length']).toBe(String(content.length));
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(res.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent(originalName).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    );
    expect(res.headers['content-disposition']).not.toMatch(/[\r\n]/);
    const downloaded = Buffer.from(res.body as Buffer);
    expect(downloaded.length).toBe(content.length);
    expect(createHash('sha256').update(downloaded).digest('hex')).toBe(
      createHash('sha256').update(content).digest('hex'),
    );

    const ranged = await request(ctx.app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-9');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe(`bytes 0-9/${content.length}`);
    expect(ranged.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(Buffer.from(ranged.body as Buffer).equals(content.subarray(0, 10))).toBe(true);

    const head = await request(ctx.app.getHttpServer()).head(url).set('Cookie', cookie);
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(String(content.length));
    expect(head.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(head.text ?? '').toBe('');
  });

  it('历史/异常原始文件名含 CR/LF 与引号：下载响应头编码清洗，不发生响应头注入', async () => {
    const content = Buffer.from('legacy-malformed-name');
    const originalName = '恶意\r\nX-Injected: 1"\\;报告.txt';
    const file = await seedFile(
      originalName,
      content,
      FileCategory.OTHER,
      'txt',
      'application/octet-stream',
    );

    const res = await request(ctx.app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/download`)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['x-injected']).toBeUndefined();
    const disposition = String(res.headers['content-disposition'] ?? '');
    expect(disposition).not.toMatch(/[\r\n]/);
    expect(disposition).not.toMatch(/%0D|%0A/i);
    const match = /^attachment; filename="([^"]*)"; filename\*=UTF-8''(\S+)$/.exec(disposition);
    expect(match).not.toBeNull();
    const [, fallback, encoded] = match as unknown as [string, string, string];
    expect(fallback).not.toMatch(/["\\\r\n]/);
    expect(encoded).toContain('X-Injected%3A%201');
    expect(encoded).not.toContain('X-Injected: 1');
  });

  it('本地下载/预览 Range 回归：后缀 Range 206、非法 Range 416 且附件/内联文件名保持不变', async () => {
    const content = Buffer.from('0123456789ABCDEF');
    const originalName = 'Range 回归(1).bin';
    const file = await seedFile(
      originalName,
      content,
      FileCategory.OTHER,
      'bin',
      'application/octet-stream',
    );
    const server = ctx.app.getHttpServer();
    const downloadUrl = `/api/files/${file.id.toString()}/download`;
    const contentUrl = `/api/files/${file.id.toString()}/content`;

    const downloadSuffix = await request(server)
      .get(downloadUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=-4');
    expect(downloadSuffix.status).toBe(206);
    expect(downloadSuffix.headers['content-range']).toBe('bytes 12-15/16');
    expect(downloadSuffix.headers['content-length']).toBe('4');
    expect(downloadSuffix.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(Buffer.from(downloadSuffix.body as Buffer).toString()).toBe('CDEF');

    const downloadInvalid = await request(server)
      .get(downloadUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=16-20');
    expect(downloadInvalid.status).toBe(416);
    expect(downloadInvalid.headers['content-range']).toBe('bytes */16');
    expect(downloadInvalid.body).toMatchObject({ code: 'RANGE_NOT_SATISFIABLE' });

    const previewSuffix = await request(server)
      .get(contentUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=2-5');
    expect(previewSuffix.status).toBe(206);
    expect(previewSuffix.headers['content-range']).toBe('bytes 2-5/16');
    // 非内联类型 /content 仍按附件语义返回，Range 与文件名规则与下载一致
    expect(previewSuffix.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(previewSuffix.headers['content-disposition']).toContain("filename*=UTF-8''");
    expect(Buffer.from(previewSuffix.body as Buffer).toString()).toBe('2345');

    const previewInvalid = await request(server)
      .get(contentUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=99-');
    expect(previewInvalid.status).toBe(416);
    expect(previewInvalid.headers['content-range']).toBe('bytes */16');
  });

  it('较大文件（2MB）流式下载与 Range/HEAD 读取一致', async () => {
    const size = 2 * 1024 * 1024;
    const content = Buffer.alloc(size);
    for (let index = 0; index < size; index += 1) {
      content[index] = index % 251;
    }
    const file = await seedFile(
      '大文件流式.bin',
      content,
      FileCategory.OTHER,
      'bin',
      'application/octet-stream',
    );
    const url = `/api/files/${file.id.toString()}/download`;
    const server = ctx.app.getHttpServer();

    const full = await request(server).get(url).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(full.headers['content-length']).toBe(String(size));
    expect(Buffer.from(full.body as Buffer).equals(content)).toBe(true);
    expect(
      createHash('sha256')
        .update(full.body as Buffer)
        .digest('hex'),
    ).toBe(createHash('sha256').update(content).digest('hex'));

    const tail = await request(server).get(url).set('Cookie', cookie).set('Range', 'bytes=-1024');
    expect(tail.status).toBe(206);
    expect(tail.headers['content-range']).toBe(`bytes ${size - 1024}-${size - 1}/${size}`);
    expect(tail.headers['content-length']).toBe('1024');
    expect(Buffer.from(tail.body as Buffer).equals(content.subarray(size - 1024))).toBe(true);

    const middleStart = size - 2048;
    const middleEnd = size - 1025;
    const middle = await request(server)
      .get(url)
      .set('Cookie', cookie)
      .set('Range', `bytes=${middleStart}-${middleEnd}`);
    expect(middle.status).toBe(206);
    expect(middle.headers['content-range']).toBe(`bytes ${middleStart}-${middleEnd}/${size}`);
    expect(
      Buffer.from(middle.body as Buffer).equals(content.subarray(middleStart, middleEnd + 1)),
    ).toBe(true);

    const head = await request(server).head(url).set('Cookie', cookie);
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(String(size));
    expect(head.text ?? '').toBe('');
  });

  it('鉴权与错误：未登录 401、非法/不存在 ID 404、磁盘缺失 404', async () => {
    const content = Buffer.from('auth-test');
    const file = await seedFile('权限.pdf', content, FileCategory.PDF, 'pdf', 'application/pdf');
    const contentUrl = `/api/files/${file.id.toString()}/content`;
    const downloadUrl = `/api/files/${file.id.toString()}/download`;
    const server = ctx.app.getHttpServer();

    expect((await request(server).get(contentUrl)).status).toBe(401);
    expect((await request(server).get(downloadUrl)).status).toBe(401);
    expect((await request(server).get('/api/files/abc/content').set('Cookie', cookie)).status).toBe(
      404,
    );
    expect(
      (await request(server).get('/api/files/999999/download').set('Cookie', cookie)).status,
    ).toBe(404);

    const dbFile = await ctx.prisma.file.findUniqueOrThrow({ where: { id: file.id } });
    await unlink(path.join(getTestDataDir(), ...dbFile.storageKey.split('/')));
    const missingContent = await request(server).get(contentUrl).set('Cookie', cookie);
    expect(missingContent.status).toBe(404);
    expect(missingContent.body).toMatchObject({ code: 'NOT_FOUND' });
    const missingDownload = await request(server).get(downloadUrl).set('Cookie', cookie);
    expect(missingDownload.status).toBe(404);
  });
});
