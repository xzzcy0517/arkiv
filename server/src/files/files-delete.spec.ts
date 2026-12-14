import { randomUUID } from 'node:crypto';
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

describe('文件删除接口', () => {
  let ctx: TestAppContext;
  let storage: StorageService;
  let subCookie: string;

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
    const sub = await createTestUser(ctx.prisma, { username: 'sub_deleter' });
    subCookie = await loginTestUser(ctx.app, 'sub_deleter', 'TestPass1');
    expect(sub.id).toBeTruthy();
  });

  async function seedFile(
    originalName: string,
    content: Buffer,
    uploader?: { id: bigint | null; username: string },
  ) {
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([content]));
    const storageKey = await storage.commitTempToFinal(temp.storageKey, 'pdf');
    return ctx.prisma.file.create({
      data: {
        originalName,
        storageKey,
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
        size: BigInt(content.length),
        uploaderId: uploader?.id ?? null,
        uploaderUsername: uploader?.username ?? 'sub_deleter',
      },
    });
  }

  it('删除成功：DB 与磁盘清理、列表/详情/内容/下载立即失效、重复删除 404', async () => {
    const file = await seedFile('待删除.pdf', Buffer.from('delete-me'));
    const server = ctx.app.getHttpServer();
    const id = file.id.toString();

    expect((await request(server).get(`/api/files/${id}`).set('Cookie', subCookie)).status).toBe(
      200,
    );
    const removed = await request(server).delete(`/api/files/${id}`).set('Cookie', subCookie);
    expect(removed.status).toBe(204);
    expect(await ctx.prisma.file.count()).toBe(0);
    expect(await storage.statFile(file.storageKey)).toBeNull();
    await expect(
      unlink(path.join(getTestDataDir(), ...file.storageKey.split('/'))),
    ).rejects.toThrow();

    expect((await request(server).get(`/api/files/${id}`).set('Cookie', subCookie)).status).toBe(
      404,
    );
    expect(
      (await request(server).get(`/api/files/${id}/content`).set('Cookie', subCookie)).status,
    ).toBe(404);
    expect(
      (await request(server).get(`/api/files/${id}/download`).set('Cookie', subCookie)).status,
    ).toBe(404);

    const list = await request(server).get('/api/files').set('Cookie', subCookie);
    expect(list.body).toEqual({ items: [], nextCursor: null, hasMore: false });
    const search = await request(server)
      .get('/api/files')
      .query({ keyword: '待删除' })
      .set('Cookie', subCookie);
    expect((search.body as { items: unknown[] }).items).toEqual([]);

    const again = await request(server).delete(`/api/files/${id}`).set('Cookie', subCookie);
    expect(again.status).toBe(404);
    expect(again.body).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (await request(server).delete('/api/files/not-a-number').set('Cookie', subCookie)).status,
    ).toBe(404);
    expect(
      (await request(server).delete('/api/files/999999').set('Cookie', subCookie)).status,
    ).toBe(404);
    expect((await request(server).delete(`/api/files/${id}`)).status).toBe(401);
  });

  it('子管理员可删除他人上传的文件；超级管理员同样可删除', async () => {
    const superAdmin = await createTestUser(ctx.prisma, {
      username: 'super_deleter',
      role: 'SUPER_ADMIN',
    });
    const superCookie = await loginTestUser(ctx.app, 'super_deleter', 'TestPass1');
    const fileBySuper = await seedFile('超管上传.pdf', Buffer.from('by-super'), {
      id: superAdmin.id,
      username: 'super_deleter',
    });
    const fileBySub = await seedFile('子管上传.pdf', Buffer.from('by-sub'), {
      id: null,
      username: 'sub_deleter',
    });
    const server = ctx.app.getHttpServer();

    const subDeletesSuperFile = await request(server)
      .delete(`/api/files/${fileBySuper.id.toString()}`)
      .set('Cookie', subCookie);
    expect(subDeletesSuperFile.status).toBe(204);

    const superDeletesSubFile = await request(server)
      .delete(`/api/files/${fileBySub.id.toString()}`)
      .set('Cookie', superCookie);
    expect(superDeletesSubFile.status).toBe(204);
    expect(await ctx.prisma.file.count()).toBe(0);
  });

  it('磁盘文件已缺失时删除仍成功清理数据库记录', async () => {
    const file = await seedFile('磁盘缺失.pdf', Buffer.from('missing-disk'));
    await unlink(path.join(getTestDataDir(), ...file.storageKey.split('/')));
    const res = await request(ctx.app.getHttpServer())
      .delete(`/api/files/${file.id.toString()}`)
      .set('Cookie', subCookie);
    expect(res.status).toBe(204);
    expect(await ctx.prisma.file.count()).toBe(0);
  });

  it('并发删除同一文件只有一个成功，另一个返回 404', async () => {
    const file = await seedFile('并发删除.pdf', Buffer.from('race'));
    const server = ctx.app.getHttpServer();
    const [first, second] = await Promise.all([
      request(server).delete(`/api/files/${file.id.toString()}`).set('Cookie', subCookie),
      request(server).delete(`/api/files/${file.id.toString()}`).set('Cookie', subCookie),
    ]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([204, 404]);
    expect(await ctx.prisma.file.count()).toBe(0);
    expect(await storage.statFile(file.storageKey)).toBeNull();
  });
});
