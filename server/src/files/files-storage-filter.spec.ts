import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, StorageType } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';

interface SeededFile {
  id: bigint;
  originalName: string;
  storageType: StorageType;
  uploadedAt: Date;
}

interface FileItemBody {
  id: string;
  originalName: string;
  storageType: StorageType;
}

interface FileListBody {
  items: FileItemBody[];
  nextCursor: string | null;
  hasMore: boolean;
}

describe('文件列表按存储类型筛选与查询行为', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;

  beforeAll(async () => {
    ossFake = new OssFakeClient();
    stsFake = new StsFakeClient();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OSS_CLIENT)
      .useValue(ossFake)
      .overrideProvider(STS_CLIENT)
      .useValue(stsFake)
      .compile();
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
    ossFake.reset();
    stsFake.reset();
  });

  async function setupUser(username = 'storage_filter_user'): Promise<string> {
    await createTestUser(prisma, { username });
    return loginTestUser(app, username, 'TestPass1');
  }

  async function seedFile(options: {
    originalName: string;
    uploadedAt: Date;
    storageType?: StorageType;
    category?: FileCategory;
    extension?: string;
    size?: number;
  }): Promise<SeededFile> {
    const storageType = options.storageType ?? StorageType.LOCAL;
    const extension = options.extension ?? 'txt';
    const storageKey =
      storageType === StorageType.OSS
        ? `dev/files/${randomUUID()}/${randomUUID()}.${extension}`
        : `files/ab/${randomUUID()}.${extension}`;
    const file = await prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType,
        storageKey,
        extension,
        category: options.category ?? FileCategory.OTHER,
        mimeType: 'application/octet-stream',
        size: BigInt(options.size ?? 10),
        uploaderUsername: 'seed_user',
        uploadedAt: options.uploadedAt,
        createdAt: options.uploadedAt,
      },
    });
    return {
      id: file.id,
      originalName: file.originalName,
      storageType: file.storageType,
      uploadedAt: file.uploadedAt,
    };
  }

  function orderIds(files: SeededFile[]): string[] {
    return [...files]
      .sort((a, b) => {
        const diff = b.uploadedAt.getTime() - a.uploadedAt.getTime();
        if (diff !== 0) return diff;
        return b.id > a.id ? 1 : b.id < a.id ? -1 : 0;
      })
      .map((file) => file.id.toString());
  }

  async function listFiles(
    cookie: string,
    query: Record<string, string | number> = {},
  ): Promise<FileListBody> {
    const res = await request(app.getHttpServer())
      .get('/api/files')
      .query(query)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    return res.body as FileListBody;
  }

  async function listNames(
    cookie: string,
    query: Record<string, string | number>,
  ): Promise<string[]> {
    const body = await listFiles(cookie, query);
    return body.items.map((item) => item.originalName);
  }

  it('按存储类型筛选：混合 LOCAL/OSS 数据仅返回对应类型，排序保持 uploaded_at DESC, id DESC', async () => {
    const cookie = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    const files = [
      await seedFile({
        originalName: '本地-最早.txt',
        storageType: StorageType.LOCAL,
        uploadedAt: new Date(base.getTime() + 1000),
      }),
      await seedFile({
        originalName: 'OSS-最早.txt',
        storageType: StorageType.OSS,
        uploadedAt: new Date(base.getTime() + 2000),
      }),
      await seedFile({
        originalName: '本地-同时间.txt',
        storageType: StorageType.LOCAL,
        uploadedAt: new Date(base.getTime() + 4000),
      }),
      await seedFile({
        originalName: 'OSS-同时间.txt',
        storageType: StorageType.OSS,
        uploadedAt: new Date(base.getTime() + 4000),
      }),
      await seedFile({
        originalName: '本地-最新.txt',
        storageType: StorageType.LOCAL,
        uploadedAt: new Date(base.getTime() + 7000),
      }),
      await seedFile({
        originalName: 'OSS-最新.txt',
        storageType: StorageType.OSS,
        uploadedAt: new Date(base.getTime() + 7000),
      }),
    ];

    const all = await listFiles(cookie);
    expect(all.items.map((item) => item.id)).toEqual(orderIds(files));
    const typeById = new Map(files.map((file) => [file.id.toString(), file.storageType]));
    for (const item of all.items) {
      expect(item.storageType).toBe(typeById.get(item.id));
    }

    for (const storageType of [StorageType.LOCAL, StorageType.OSS]) {
      const expected = orderIds(files.filter((file) => file.storageType === storageType));
      const filtered = await listFiles(cookie, { storageType });
      expect(filtered.hasMore).toBe(false);
      expect(filtered.nextCursor).toBeNull();
      expect(filtered.items.map((item) => item.id)).toEqual(expected);
      expect(filtered.items).toHaveLength(3);
      expect(filtered.items.every((item) => item.storageType === storageType)).toBe(true);
    }

    // 存储类型筛选与游标分页组合：下一页仍只包含同一存储类型
    const localFiles = files.filter((file) => file.storageType === StorageType.LOCAL);
    const expectedLocal = orderIds(localFiles);
    const page1 = await listFiles(cookie, { storageType: StorageType.LOCAL, pageSize: 2 });
    expect(page1.items.map((item) => item.id)).toEqual(expectedLocal.slice(0, 2));
    expect(page1.hasMore).toBe(true);
    expect(typeof page1.nextCursor).toBe('string');
    expect(page1.items.every((item) => item.storageType === StorageType.LOCAL)).toBe(true);
    const page2 = await listFiles(cookie, {
      storageType: StorageType.LOCAL,
      pageSize: 2,
      cursor: page1.nextCursor as string,
    });
    expect(page2.items.map((item) => item.id)).toEqual(expectedLocal.slice(2));
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items.every((item) => item.storageType === StorageType.LOCAL)).toBe(true);
  });

  it('与 keyword、category、cursor、pageSize 组合生效：游标跨同时间边界无重复无遗漏', async () => {
    const cookie = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    const at = (offset: number) => new Date(base.getTime() + offset);
    const files = [
      await seedFile({
        originalName: '季度报告-1.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(9000),
      }),
      await seedFile({
        originalName: '季度报告-2.docx',
        category: FileCategory.WORD,
        extension: 'docx',
        storageType: StorageType.LOCAL,
        uploadedAt: at(8000),
      }),
      await seedFile({
        originalName: '季度报告-3.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.LOCAL,
        uploadedAt: at(8000),
      }),
      await seedFile({
        originalName: '年度报告.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(7000),
      }),
      await seedFile({
        originalName: '季度报告-7.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(7000),
      }),
      await seedFile({
        originalName: '季度报告-4.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(6000),
      }),
      await seedFile({
        originalName: '100%报告.txt',
        category: FileCategory.OTHER,
        storageType: StorageType.LOCAL,
        uploadedAt: at(5000),
      }),
      await seedFile({
        originalName: '季度报告-5.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(4000),
      }),
      await seedFile({
        originalName: '普通文档.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.OSS,
        uploadedAt: at(3000),
      }),
      await seedFile({
        originalName: '季度报告-6.pdf',
        category: FileCategory.PDF,
        extension: 'pdf',
        storageType: StorageType.LOCAL,
        uploadedAt: at(2000),
      }),
    ];

    expect(await listNames(cookie, { keyword: '报告', storageType: StorageType.OSS })).toEqual([
      '季度报告-1.pdf',
      '季度报告-7.pdf',
      '年度报告.pdf',
      '季度报告-4.pdf',
      '季度报告-5.pdf',
    ]);
    expect(await listNames(cookie, { category: 'PDF', storageType: StorageType.LOCAL })).toEqual([
      '季度报告-3.pdf',
      '季度报告-6.pdf',
    ]);
    expect(
      await listNames(cookie, {
        keyword: '报告',
        category: 'PDF',
        storageType: StorageType.LOCAL,
      }),
    ).toEqual(['季度报告-3.pdf', '季度报告-6.pdf']);
    expect(
      await listNames(cookie, {
        keyword: '报告',
        category: 'PDF',
        storageType: StorageType.OSS,
        pageSize: 100,
      }),
    ).toEqual([
      '季度报告-1.pdf',
      '季度报告-7.pdf',
      '年度报告.pdf',
      '季度报告-4.pdf',
      '季度报告-5.pdf',
    ]);

    const empty = await listFiles(cookie, {
      keyword: '报告',
      category: 'WORD',
      storageType: StorageType.OSS,
    });
    expect(empty).toEqual({ items: [], nextCursor: null, hasMore: false });

    // 组合筛选 + pageSize=2 翻页；插入更新的匹配数据后游标仍稳定，不重复、不遗漏且筛选条件保持
    const baseQuery = {
      keyword: '报告',
      category: 'PDF',
      storageType: StorageType.OSS,
      pageSize: 2,
    };
    const page1 = await listFiles(cookie, baseQuery);
    expect(page1.items.map((item) => item.originalName)).toEqual([
      '季度报告-1.pdf',
      '季度报告-7.pdf',
    ]);
    expect(page1.hasMore).toBe(true);
    expect(typeof page1.nextCursor).toBe('string');
    expect(
      page1.items.every(
        (item) => item.storageType === StorageType.OSS && item.originalName.includes('报告'),
      ),
    ).toBe(true);

    const inserted = await seedFile({
      originalName: '新插入报告.pdf',
      category: FileCategory.PDF,
      extension: 'pdf',
      storageType: StorageType.OSS,
      uploadedAt: at(100_000),
    });
    expect(inserted.storageType).toBe(StorageType.OSS);

    const page2 = await listFiles(cookie, {
      ...baseQuery,
      cursor: page1.nextCursor as string,
    });
    expect(page2.items.map((item) => item.originalName)).toEqual([
      '年度报告.pdf',
      '季度报告-4.pdf',
    ]);
    expect(page2.hasMore).toBe(true);
    const page3 = await listFiles(cookie, {
      ...baseQuery,
      cursor: page2.nextCursor as string,
    });
    expect(page3.items.map((item) => item.originalName)).toEqual(['季度报告-5.pdf']);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextCursor).toBeNull();

    const expectedCombinedIds = orderIds(
      files.filter(
        (file) => file.storageType === StorageType.OSS && file.originalName.includes('报告'),
      ),
    );
    const collectedIds = [
      ...page1.items.map((item) => item.id),
      ...page2.items.map((item) => item.id),
      ...page3.items.map((item) => item.id),
    ];
    expect(collectedIds).toEqual(expectedCombinedIds);
    expect(new Set(collectedIds).size).toBe(collectedIds.length);
    expect(collectedIds).not.toContain(inserted.id.toString());
  });

  it('非法 storageType 返回 400 中文校验错误', async () => {
    const cookie = await setupUser();
    const invalidValues = ['UNKNOWN', 'local', 'oss', 'LOCAL,OSS', '', ' OSS', "LOCAL' OR '1'='1"];
    for (const storageType of invalidValues) {
      const res = await request(app.getHttpServer())
        .get('/api/files')
        .query({ storageType })
        .set('Cookie', cookie);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: '请求参数校验失败',
      });
      const details = (res.body as { details?: Array<{ field: string; message: string }> }).details;
      expect(details?.length).toBeGreaterThan(0);
      const issue = details?.find((item) => item.field === 'storageType');
      expect(issue?.message).toBe('存储类型筛选值不合法');
      expect(details?.every((item) => /[\u4e00-\u9fff]/.test(item.message))).toBe(true);
    }

    const repeated = await request(app.getHttpServer())
      .get('/api/files?storageType=LOCAL&storageType=OSS')
      .set('Cookie', cookie);
    expect(repeated.status).toBe(400);
    expect(repeated.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const valid = await listFiles(cookie, { storageType: StorageType.LOCAL });
    expect(valid.items).toEqual([]);
  });

  it('文件列表查询不触发任何 OSS/STS 调用', async () => {
    const cookie = await setupUser();
    const base = new Date('2026-12-01T00:00:00.000Z');
    const local = await seedFile({
      originalName: '本地报告.pdf',
      category: FileCategory.PDF,
      storageType: StorageType.LOCAL,
      uploadedAt: new Date(base.getTime() + 2000),
    });
    const oss = await seedFile({
      originalName: 'OSS报告.pdf',
      category: FileCategory.PDF,
      storageType: StorageType.OSS,
      uploadedAt: new Date(base.getTime() + 1000),
    });

    ossFake.resetCalls();
    stsFake.resetCalls();

    const all = await listFiles(cookie);
    expect(all.items.map((item) => item.id)).toEqual([local.id.toString(), oss.id.toString()]);
    for (const storageType of [StorageType.LOCAL, StorageType.OSS]) {
      const filtered = await listFiles(cookie, { storageType, keyword: '报告', category: 'PDF' });
      expect(filtered.items).toHaveLength(1);
      expect(filtered.items[0]?.storageType).toBe(storageType);
    }
    const paged = await listFiles(cookie, {
      storageType: StorageType.OSS,
      keyword: '报告',
      category: 'PDF',
      pageSize: 1,
    });
    expect(paged.items).toHaveLength(1);
    expect(paged.hasMore).toBe(false);

    expect(ossFake.calls).toEqual([]);
    expect(stsFake.calls).toEqual([]);
  });
});
