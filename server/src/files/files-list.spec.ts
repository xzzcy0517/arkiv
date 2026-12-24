import { randomUUID } from 'node:crypto';
import { FileCategory } from '@prisma/client';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

describe('文件列表与详情接口', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await resetTestStorage(ctx.app.get(StorageService));
  });

  async function setupUser(username = 'files_user') {
    const user = await createTestUser(ctx.prisma, { username });
    const cookie = await loginTestUser(ctx.app, username, 'TestPass1');
    return { user, cookie };
  }

  async function seedFile(options: {
    originalName: string;
    uploadedAt: Date;
    category?: FileCategory;
    extension?: string;
    size?: number;
    uploaderId?: bigint | null;
    uploaderUsername?: string;
  }) {
    const extension = options.extension ?? 'bin';
    return ctx.prisma.file.create({
      data: {
        originalName: options.originalName,
        storageKey: `files/ab/${randomUUID()}.${extension}`,
        extension,
        category: options.category ?? FileCategory.OTHER,
        mimeType: 'application/octet-stream',
        size: BigInt(options.size ?? 10),
        uploaderId: options.uploaderId ?? null,
        uploaderUsername: options.uploaderUsername ?? 'seed_user',
        uploadedAt: options.uploadedAt,
        createdAt: options.uploadedAt,
      },
    });
  }

  it('分页：按 uploadedAt DESC, id DESC 游标分页无重复无遗漏', async () => {
    const { user, cookie } = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    const created = [];
    for (let i = 0; i < 5; i += 1) {
      created.push(
        await seedFile({
          originalName: `文件-${i}.txt`,
          uploadedAt: new Date(base.getTime() + i * 1000),
          uploaderId: user.id,
          uploaderUsername: user.username,
          size: 100 + i,
        }),
      );
    }
    // 两条相同 uploadedAt，按 id 倒序
    const sameTime = new Date(base.getTime() + 10_000);
    const tieA = await seedFile({ originalName: '同时间-A.txt', uploadedAt: sameTime });
    const tieB = await seedFile({ originalName: '同时间-B.txt', uploadedAt: sameTime });

    const expected = [...created, tieA, tieB]
      .sort((a, b) => {
        const diff = b.uploadedAt.getTime() - a.uploadedAt.getTime();
        if (diff !== 0) return diff;
        return b.id > a.id ? 1 : b.id < a.id ? -1 : 0;
      })
      .map((file) => file.id.toString());

    const collected: string[] = [];
    let cursor: string | undefined;
    let pageCount = 0;
    for (;;) {
      const res = await request(ctx.app.getHttpServer())
        .get('/api/files')
        .query({ pageSize: 2, ...(cursor ? { cursor } : {}) })
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      const body = res.body as {
        items: Array<Record<string, unknown>>;
        nextCursor: string | null;
        hasMore: boolean;
      };
      expect(body.items.length).toBeLessThanOrEqual(2);
      for (const item of body.items) {
        expect(typeof item.id).toBe('string');
        expect(typeof item.size).toBe('number');
        expect(typeof item.originalName).toBe('string');
        expect(typeof item.uploadedAt).toBe('string');
        expect(item.uploadedAt as string).toMatch(/Z$/);
        collected.push(item.id as string);
      }
      pageCount += 1;
      if (!body.hasMore) {
        expect(body.nextCursor).toBeNull();
        break;
      }
      expect(typeof body.nextCursor).toBe('string');
      cursor = body.nextCursor ?? undefined;
    }
    expect(pageCount).toBe(4);
    expect(collected).toEqual(expected);
    expect(new Set(collected).size).toBe(expected.length);

    const firstItem = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .set('Cookie', cookie);
    const body = firstItem.body as { items: Array<Record<string, unknown>> };
    const newest = body.items[0];
    expect(newest).toMatchObject({
      originalName: '同时间-B.txt',
      extension: 'bin',
      category: 'OTHER',
      mimeType: 'application/octet-stream',
      size: 10,
      uploaderId: null,
      uploaderUsername: 'seed_user',
    });
  });

  it('新数据插入时游标稳定：下一页不包含新数据也不重复上一页', async () => {
    const { cookie } = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    for (let i = 0; i < 4; i += 1) {
      await seedFile({
        originalName: `旧文件-${i}.txt`,
        uploadedAt: new Date(base.getTime() + i * 1000),
      });
    }
    const page1 = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .query({ pageSize: 2 })
      .set('Cookie', cookie);
    const body1 = page1.body as { items: Array<{ id: string }>; nextCursor: string };
    expect(body1.items).toHaveLength(2);

    await seedFile({
      originalName: '新插入.txt',
      uploadedAt: new Date(base.getTime() + 100_000),
    });

    const page2 = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .query({ pageSize: 2, cursor: body1.nextCursor })
      .set('Cookie', cookie);
    const body2 = page2.body as {
      items: Array<{ id: string; originalName: string }>;
      hasMore: boolean;
      nextCursor: string | null;
    };
    expect(body2.items).toHaveLength(2);
    expect(body2.items.map((item) => item.originalName)).toEqual(['旧文件-1.txt', '旧文件-0.txt']);
    expect(body2.hasMore).toBe(false);
    expect(body2.nextCursor).toBeNull();
    const page1Ids = new Set(body1.items.map((item) => item.id));
    expect(body2.items.some((item) => page1Ids.has(item.id))).toBe(false);
    expect(body2.items.some((item) => item.originalName === '新插入.txt')).toBe(false);
  });

  it('默认每页 20 条且最大 100；非法分页参数与非法游标返回中文校验错误', async () => {
    const { cookie } = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    await ctx.prisma.file.createMany({
      data: Array.from({ length: 21 }, (_, i) => ({
        originalName: `批量-${i}.txt`,
        storageKey: `files/ab/${randomUUID()}.txt`,
        extension: 'txt',
        category: FileCategory.OTHER,
        mimeType: 'text/plain',
        size: BigInt(i),
        uploaderUsername: 'batch_user',
        uploadedAt: new Date(base.getTime() + i * 1000),
      })),
    });

    const defaultPage = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .set('Cookie', cookie);
    expect(defaultPage.status).toBe(200);
    expect((defaultPage.body as { items: unknown[] }).items).toHaveLength(20);
    expect(defaultPage.body).toMatchObject({ hasMore: true });

    for (const badQuery of [
      { pageSize: 0 },
      { pageSize: 101 },
      { pageSize: 'abc' },
      { cursor: 'not-a-valid-cursor' },
      { category: 'UNKNOWN' },
      { keyword: 'x'.repeat(256) },
      { extra: 'unknown' },
    ]) {
      const res = await request(ctx.app.getHttpServer())
        .get('/api/files')
        .query(badQuery)
        .set('Cookie', cookie);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      const details = (res.body as { details?: Array<{ field: string; message: string }> }).details;
      expect(details?.length).toBeGreaterThan(0);
      expect(details?.every((item) => /[\u4e00-\u9fff]/.test(item.message))).toBe(true);
    }
  });

  it('中文搜索与 LIKE 通配符转义、分类筛选及组合、空结果', async () => {
    const { user, cookie } = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    const files = [
      await seedFile({
        originalName: '年度报告.PDF',
        uploadedAt: new Date(base.getTime() + 6000),
        category: FileCategory.PDF,
        extension: 'pdf',
        uploaderId: user.id,
        uploaderUsername: user.username,
      }),
      await seedFile({
        originalName: '季度报告.docx',
        uploadedAt: new Date(base.getTime() + 5000),
        category: FileCategory.WORD,
        extension: 'docx',
      }),
      await seedFile({
        originalName: '100%完成.txt',
        uploadedAt: new Date(base.getTime() + 4000),
      }),
      await seedFile({
        originalName: 'a_b.txt',
        uploadedAt: new Date(base.getTime() + 3000),
      }),
      await seedFile({
        originalName: 'back\\slash.txt',
        uploadedAt: new Date(base.getTime() + 2000),
      }),
      await seedFile({
        originalName: 'other.pdf',
        uploadedAt: new Date(base.getTime() + 1000),
        category: FileCategory.PDF,
        extension: 'pdf',
      }),
    ];

    async function names(query: Record<string, string>) {
      const res = await request(ctx.app.getHttpServer())
        .get('/api/files')
        .query(query)
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      return (res.body as { items: Array<{ originalName: string }> }).items.map(
        (item) => item.originalName,
      );
    }

    expect(await names({ keyword: '报告' })).toEqual(['年度报告.PDF', '季度报告.docx']);
    expect(await names({ keyword: '  报告  ' })).toEqual(['年度报告.PDF', '季度报告.docx']);
    // 大小写不敏感（utf8mb4_0900_ai_ci）
    expect(await names({ keyword: 'other' })).toEqual(['other.pdf']);
    expect(await names({ keyword: 'pdf' })).toEqual(['年度报告.PDF', 'other.pdf']);
    expect(await names({ keyword: '.PDF' })).toEqual(['年度报告.PDF', 'other.pdf']);
    expect(await names({ keyword: 'report' })).toEqual([]);
    // % _ \ 被转义为字面量
    expect(await names({ keyword: '100%' })).toEqual(['100%完成.txt']);
    expect(await names({ keyword: '%' })).toEqual(['100%完成.txt']);
    expect(await names({ keyword: '_' })).toEqual(['a_b.txt']);
    expect(await names({ keyword: '\\' })).toEqual(['back\\slash.txt']);

    expect(await names({ category: 'PDF' })).toEqual(['年度报告.PDF', 'other.pdf']);
    expect(await names({ category: 'WORD' })).toEqual(['季度报告.docx']);
    expect(await names({ category: 'PDF', keyword: '报告' })).toEqual(['年度报告.PDF']);
    expect(await names({ category: 'WORD', keyword: '年度' })).toEqual([]);
    expect(await names({ keyword: '不存在的关键字' })).toEqual([]);

    const empty = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .query({ keyword: '不存在的关键字' })
      .set('Cookie', cookie);
    expect(empty.body).toEqual({ items: [], nextCursor: null, hasMore: false });

    // 快照上传人信息
    const pdf = await request(ctx.app.getHttpServer())
      .get('/api/files')
      .query({ category: 'PDF' })
      .set('Cookie', cookie);
    const items = (pdf.body as { items: Array<Record<string, unknown>> }).items;
    const target = items.find((item) => item.originalName === '年度报告.PDF');
    expect(target).toMatchObject({
      id: files[0]?.id.toString(),
      uploaderId: user.id.toString(),
      uploaderUsername: user.username,
      size: 10,
    });
  });

  it('文件详情：返回元数据；非法/不存在 ID 404；未登录 401', async () => {
    const { cookie } = await setupUser();
    const file = await seedFile({
      originalName: '详情文件.pdf',
      uploadedAt: new Date('2026-12-01T00:00:00.000Z'),
      category: FileCategory.PDF,
      extension: 'pdf',
      size: 12345,
      uploaderId: null,
      uploaderUsername: '已删除管理员',
    });

    const detail = await request(ctx.app.getHttpServer())
      .get(`/api/files/${file.id.toString()}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toEqual({
      id: file.id.toString(),
      originalName: '详情文件.pdf',
      extension: 'pdf',
      category: 'PDF',
      mimeType: 'application/octet-stream',
      size: 12345,
      storageType: 'LOCAL',
      uploaderId: null,
      uploaderUsername: '已删除管理员',
      uploadedAt: file.uploadedAt.toISOString(),
      createdAt: file.createdAt.toISOString(),
    });

    expect(
      (await request(ctx.app.getHttpServer()).get('/api/files/not-a-number').set('Cookie', cookie))
        .status,
    ).toBe(404);
    expect(
      (await request(ctx.app.getHttpServer()).get('/api/files/999999').set('Cookie', cookie))
        .status,
    ).toBe(404);

    expect((await request(ctx.app.getHttpServer()).get('/api/files')).status).toBe(401);
    expect(
      (await request(ctx.app.getHttpServer()).get(`/api/files/${file.id.toString()}`)).status,
    ).toBe(401);
  });
});
