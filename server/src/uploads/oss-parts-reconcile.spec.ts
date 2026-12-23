import { createHash, randomUUID } from 'node:crypto';
import { UploadSession } from '@prisma/client';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { calculateTotalChunks } from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { AliyunOssClient } from '../storage/oss/aliyun-oss.client';
import {
  OSS_CLIENT,
  type OssClient,
  type OssListPartsInput,
  type OssListPartsResult,
  type OssUploadPart,
} from '../storage/oss/oss-client.types';
import type { OssHttpTransport, OssTransportRequest } from '../storage/oss/oss-http.transport';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient, type OssFakeFailure } from '../test-utils/oss-fake.client';
import { buildOssChunkStorageKey, OssPartsReconcileService } from './oss-parts-reconcile.service';

const BUCKET = 'arkiv-reconcile-test-bucket';
const HOUR_MS = 60 * 60 * 1000;

function md5(input: string): string {
  return createHash('md5').update(input).digest('hex');
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function makeObjectKey(): string {
  return `dev/files/${randomUUID()}/${randomUUID()}.pdf`;
}

function listPartsXml(
  objectKey: string,
  uploadId: string,
  parts: Array<{ partNumber: number; etag: string; size: number }>,
  options: { isTruncated: boolean; nextMarker?: number },
): string {
  const partBlocks = parts
    .map(
      (part) =>
        `<Part><PartNumber>${part.partNumber}</PartNumber><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>${part.etag}</ETag><Size>${part.size}</Size></Part>`,
    )
    .join('');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ListPartsResult>',
    `<Bucket>${BUCKET}</Bucket><Key>${objectKey}</Key><UploadId>${uploadId}</UploadId>`,
    '<PartNumberMarker>0</PartNumberMarker><MaxParts>1000</MaxParts>',
    `<IsTruncated>${options.isTruncated}</IsTruncated>`,
    options.nextMarker !== undefined
      ? `<NextPartNumberMarker>${options.nextMarker}</NextPartNumberMarker>`
      : '',
    partBlocks,
    '</ListPartsResult>',
  ].join('');
}

function buildTwoPageParts(seedPrefix: string): {
  pageOne: OssUploadPart[];
  pageTwo: OssUploadPart[];
} {
  const pageOne = Array.from({ length: 1000 }, (_, index) => ({
    partNumber: index + 1,
    etag: `"${md5(`${seedPrefix}-${index}`)}"`,
    size: 4,
  }));
  const pageTwo = [1001, 1002].map((partNumber, offset) => ({
    partNumber,
    etag: `"${md5(`${seedPrefix}-${1000 + offset}`)}"`,
    size: 4,
  }));
  return { pageOne, pageTwo };
}

describe('OSS ListParts 对账服务', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let reconciler: OssPartsReconcileService;
  let ossFake: OssFakeClient;
  let userId: bigint;

  beforeAll(async () => {
    ossFake = new OssFakeClient({ bucket: BUCKET });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OSS_CLIENT)
      .useValue(ossFake)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
    prisma = app.get(PrismaService);
    reconciler = app.get(OssPartsReconcileService);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    ossFake.reset();
    const user = await prisma.user.create({
      data: {
        username: `reconcile_user_${randomUUID().slice(0, 8)}`,
        passwordHash: 'not-used-in-reconcile-tests',
        role: 'SUB_ADMIN',
      },
    });
    userId = user.id;
  });

  async function seedSession(
    totalSize: number,
    chunkSize: number,
    options: {
      uploadId?: string | null;
      objectKey?: string | null;
      createUpload?: boolean;
    } = {},
  ): Promise<{ session: UploadSession; uploadId: string | null; objectKey: string | null }> {
    const objectKey = options.objectKey === undefined ? makeObjectKey() : options.objectKey;
    const uploadId = options.uploadId === undefined ? `upload-${randomUUID()}` : options.uploadId;
    const createUpload = options.createUpload ?? Boolean(uploadId && objectKey);
    if (createUpload && uploadId && objectKey) {
      ossFake.seedMultipartUpload({ objectKey, uploadId, parts: [] });
    }
    const session = await prisma.uploadSession.create({
      data: {
        id: randomUUID(),
        userId,
        fingerprint: sha256(`fingerprint-${randomUUID()}`),
        originalName: '对账测试.pdf',
        totalSize: BigInt(totalSize),
        chunkSize,
        totalChunks: calculateTotalChunks(totalSize, chunkSize),
        fileHash: sha256(`file-${randomUUID()}`),
        storageType: 'OSS',
        ossUploadId: uploadId,
        ossObjectKey: objectKey,
        ossBucket: uploadId && objectKey ? BUCKET : null,
        fileCrc64: '123456789',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 7 * 24 * HOUR_MS),
      },
    });
    return { session, uploadId, objectKey };
  }

  function addPart(
    uploadId: string,
    chunkIndex: number,
    size: number,
    options: { etag?: string; etagSeed?: string } = {},
  ): void {
    const etag = options.etag ?? `"${md5(options.etagSeed ?? `part-${chunkIndex}`)}"`;
    ossFake.addUploadPart(uploadId, { partNumber: chunkIndex + 1, size, etag });
  }

  async function seedChunk(
    session: UploadSession,
    chunkIndex: number,
    options: {
      chunkSize: number;
      checksum?: string;
      etag?: string | null;
      storageKey?: string;
    },
  ) {
    return prisma.uploadChunk.create({
      data: {
        sessionId: session.id,
        chunkIndex,
        chunkSize: options.chunkSize,
        checksum: options.checksum ?? md5(`part-${chunkIndex}`),
        etag: options.etag === undefined ? md5(`part-${chunkIndex}`) : options.etag,
        storageKey: options.storageKey ?? buildOssChunkStorageKey(session.id, chunkIndex),
      },
    });
  }

  it('超过 1000 片：使用客户端分页结果取完全部分片并补写 DB，重复对账幂等', async () => {
    const totalChunks = 1002;
    const chunkSize = 4;
    const { session, uploadId } = await seedSession(totalChunks * chunkSize, chunkSize);
    for (let index = 0; index < totalChunks; index += 1) {
      addPart(uploadId as string, index, chunkSize);
    }

    const first = await reconciler.reconcile(session);
    expect(first).toMatchObject({
      status: 'ok',
      missingChunks: [],
      corruptedChunks: [],
      noSuchUpload: false,
      retryableError: false,
      unexpectedPartNumbers: [],
    });
    expect(first.uploadedChunks).toHaveLength(totalChunks);
    expect(first.uploadedChunks[0]).toBe(0);
    expect(first.uploadedChunks[totalChunks - 1]).toBe(totalChunks - 1);
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows).toHaveLength(totalChunks);
    expect(rows[0]).toMatchObject({
      chunkIndex: 0,
      chunkSize,
      checksum: md5('part-0'),
      etag: md5('part-0'),
      storageKey: buildOssChunkStorageKey(session.id, 0),
    });
    expect(rows[totalChunks - 1]).toMatchObject({
      chunkIndex: totalChunks - 1,
      chunkSize,
      checksum: md5(`part-${totalChunks - 1}`),
      etag: md5(`part-${totalChunks - 1}`),
    });

    const second = await reconciler.reconcile(session);
    expect(second).toEqual(first);
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(2);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(totalChunks);
  });

  it('0 字节不调用 ListParts；整倍数与末尾余数按预期大小校验，末片损坏会清理旧记录', async () => {
    const zero = await seedSession(0, 4, { uploadId: null, objectKey: null });
    const zeroResult = await reconciler.reconcile(zero.session);
    expect(zeroResult).toEqual({
      status: 'ok',
      uploadedChunks: [],
      missingChunks: [],
      corruptedChunks: [],
      noSuchUpload: false,
      retryableError: false,
      unexpectedPartNumbers: [],
      verifiedParts: [],
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.uploadChunk.count()).toBe(0);

    const exact = await seedSession(8, 4);
    addPart(exact.uploadId as string, 0, 4);
    addPart(exact.uploadId as string, 1, 4);
    expect(await reconciler.reconcile(exact.session)).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 1],
      missingChunks: [],
      corruptedChunks: [],
    });

    const tail = await seedSession(10, 4);
    addPart(tail.uploadId as string, 0, 4);
    addPart(tail.uploadId as string, 1, 4);
    addPart(tail.uploadId as string, 2, 2);
    expect(await reconciler.reconcile(tail.session)).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 1, 2],
      missingChunks: [],
      corruptedChunks: [],
    });

    // 末尾分片预期 2 字节，实际 3 字节：损坏并排除，删除失效 DB 记录；重复对账结果一致。
    ossFake.addUploadPart(tail.uploadId as string, {
      partNumber: 3,
      size: 3,
      etag: `"${md5('part-2')}"`,
    });
    const corrupted = await reconciler.reconcile(tail.session);
    expect(corrupted).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 1],
      missingChunks: [2],
      corruptedChunks: [2],
      noSuchUpload: false,
      retryableError: false,
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: tail.session.id } })).toBe(2);
    const repeated = await reconciler.reconcile(tail.session);
    expect(repeated).toEqual(corrupted);
    expect(await prisma.uploadChunk.count({ where: { sessionId: tail.session.id } })).toBe(2);
  });

  it('DB 缺失补写规范化后的 size/checksum/etag；DB 已有 etag 为空时补齐并规范化', async () => {
    const { session, uploadId } = await seedSession(12, 4);
    addPart(uploadId as string, 0, 4, {
      etag: `"${md5('part-0').toUpperCase()}"`,
    });
    addPart(uploadId as string, 1, 4, { etag: md5('part-1') });
    addPart(uploadId as string, 2, 4);
    await seedChunk(session, 1, {
      chunkSize: 4,
      checksum: md5('part-1'),
      etag: null,
      storageKey: 'legacy/storage/key',
    });

    const result = await reconciler.reconcile(session);
    expect(result).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 1, 2],
      missingChunks: [],
      corruptedChunks: [],
      unexpectedPartNumbers: [],
    });

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      chunkSize: 4,
      checksum: md5('part-0'),
      etag: md5('part-0'),
      storageKey: buildOssChunkStorageKey(session.id, 0),
    });
    expect(rows[1]).toMatchObject({
      chunkSize: 4,
      checksum: md5('part-1'),
      etag: md5('part-1'),
      // 已有记录的 storage_key 保持不动，仅补齐/规范化 checksum 与 etag。
      storageKey: 'legacy/storage/key',
    });
    expect(rows[2]).toMatchObject({
      chunkSize: 4,
      checksum: md5('part-2'),
      etag: md5('part-2'),
    });

    const repeated = await reconciler.reconcile(session);
    expect(repeated).toEqual(result);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(3);
  });

  it('OSS 缺失分片返回缺失并清理 DB 旧记录；越界分片编号单独暴露', async () => {
    const { session, uploadId } = await seedSession(16, 4);
    addPart(uploadId as string, 1, 4);
    addPart(uploadId as string, 4, 4);
    await seedChunk(session, 0, { chunkSize: 4 });
    await seedChunk(session, 3, { chunkSize: 4 });

    const result = await reconciler.reconcile(session);
    expect(result).toMatchObject({
      status: 'ok',
      uploadedChunks: [1],
      missingChunks: [0, 2, 3],
      corruptedChunks: [],
      unexpectedPartNumbers: [5],
      noSuchUpload: false,
      retryableError: false,
    });

    const rows = await prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
      orderBy: { chunkIndex: 'asc' },
    });
    expect(rows.map((row) => row.chunkIndex)).toEqual([1]);

    const repeated = await reconciler.reconcile(session);
    expect(repeated).toEqual(result);
    expect(
      await prisma.uploadChunk.findMany({
        where: { sessionId: session.id },
        orderBy: { chunkIndex: 'asc' },
        select: { chunkIndex: true },
      }),
    ).toEqual([{ chunkIndex: 1 }]);
  });

  it('大小/ETag/checksum 不一致判定损坏并清除失效 DB 记录，补传上报后可修复并最终稳定', async () => {
    const { session, uploadId } = await seedSession(24, 4);
    // chunk 0：OSS 大写带引号 ETag 与 DB 小写 ETag 规范化后一致 → 已完成
    addPart(uploadId as string, 0, 4, {
      etag: `"${md5('part-0').toUpperCase()}"`,
    });
    await seedChunk(session, 0, {
      chunkSize: 4,
      checksum: md5('part-0'),
      etag: md5('part-0'),
    });
    // chunk 1：OSS 分片大小不符（3 != 4），DB 旧记录清理
    addPart(uploadId as string, 1, 3);
    await seedChunk(session, 1, { chunkSize: 4 });
    // chunk 2：OSS 合法但 DB checksum 不一致 → 损坏，清除冲突记录以便重新上报
    addPart(uploadId as string, 2, 4);
    await seedChunk(session, 2, {
      chunkSize: 4,
      checksum: md5('wrong-checksum'),
      etag: md5('part-2'),
    });
    // chunk 3：OSS 合法但 DB ETag 不一致 → 损坏，清除冲突记录
    addPart(uploadId as string, 3, 4);
    await seedChunk(session, 3, {
      chunkSize: 4,
      checksum: md5('part-3'),
      etag: md5('wrong-etag'),
    });
    // chunk 4：OSS ETag 非法（非 32 位 MD5），DB 旧记录清理
    addPart(uploadId as string, 4, 4, { etag: '"not-a-valid-md5-etag"' });
    await seedChunk(session, 4, { chunkSize: 4 });
    // chunk 5：OSS 合法但 DB 记录大小不一致 → 损坏，清除冲突记录
    addPart(uploadId as string, 5, 4);
    await seedChunk(session, 5, {
      chunkSize: 3,
      checksum: md5('part-5'),
      etag: md5('part-5'),
    });

    const result = await reconciler.reconcile(session);
    expect(result).toMatchObject({
      status: 'ok',
      uploadedChunks: [0],
      missingChunks: [1, 2, 3, 4, 5],
      corruptedChunks: [1, 2, 3, 4, 5],
      unexpectedPartNumbers: [],
      noSuchUpload: false,
      retryableError: false,
    });

    // 所有冲突/失效 DB 记录均被清除，仅保留匹配的 chunk 0。
    expect(
      await prisma.uploadChunk.findMany({
        where: { sessionId: session.id },
        orderBy: { chunkIndex: 'asc' },
        select: { chunkIndex: true },
      }),
    ).toEqual([{ chunkIndex: 0 }]);

    // 模拟 3.9 补传上报：chunk 2 重新上传并上报，记录已清除可无冲突插入。
    const newEtag = md5('reupload-2');
    ossFake.addUploadPart(uploadId as string, {
      partNumber: 3,
      size: 4,
      etag: `"${newEtag}"`,
    });
    await prisma.uploadChunk.create({
      data: {
        sessionId: session.id,
        chunkIndex: 2,
        chunkSize: 4,
        checksum: newEtag,
        etag: newEtag,
        storageKey: buildOssChunkStorageKey(session.id, 2),
      },
    });

    // 再次对账：chunk 2 已修复；chunk 3/5 的 OSS 分片合法且 DB 已清除 → 按 OSS 事实补写；
    // chunk 1/4 的 OSS 分片仍损坏，持续返回缺失/损坏；后续查询结果稳定。
    const second = await reconciler.reconcile(session);
    expect(second).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 2, 3, 5],
      missingChunks: [1, 4],
      corruptedChunks: [1, 4],
      unexpectedPartNumbers: [],
      noSuchUpload: false,
      retryableError: false,
    });
    const third = await reconciler.reconcile(session);
    expect(third).toEqual(second);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(4);
  });

  it('网络/超时/5xx 归类为可重试错误，AccessDenied 不可重试；均不修改 DB 且不返回缺失列表', async () => {
    const { session, uploadId } = await seedSession(8, 4);
    addPart(uploadId as string, 0, 4);
    const seeded = await seedChunk(session, 0, {
      chunkSize: 4,
      checksum: md5('part-0'),
      etag: md5('part-0'),
      storageKey: 'custom/key',
    });
    const snapshot = await prisma.uploadChunk.findUniqueOrThrow({ where: { id: seeded.id } });

    const scenarios: Array<{ name: string; failure: OssFakeFailure; retryable: boolean }> = [
      {
        name: 'timeout',
        failure: { kind: 'timeout', message: 'Request timed out' },
        retryable: true,
      },
      {
        name: 'network',
        failure: { kind: 'network', code: 'ECONNRESET' },
        retryable: true,
      },
      {
        name: 'oss-503',
        failure: { kind: 'oss-error', code: 'ServiceUnavailable' },
        retryable: true,
      },
      {
        name: 'oss-403',
        failure: { kind: 'oss-error', code: 'AccessDenied', retryable: false },
        retryable: false,
      },
    ];

    for (const scenario of scenarios) {
      ossFake.clearFailures();
      ossFake.failNext('listParts', scenario.failure);
      const result = await reconciler.reconcile(session);
      expect(result.status).toBe('error');
      expect(result.noSuchUpload).toBe(false);
      expect(result.retryableError).toBe(scenario.retryable);
      expect(result.uploadedChunks).toEqual([]);
      expect(result.missingChunks).toEqual([]);
      expect(result.corruptedChunks).toEqual([]);
      expect(result.unexpectedPartNumbers).toEqual([]);
      expect(result.error?.retryable).toBe(scenario.retryable);
      if (scenario.name === 'oss-403') {
        expect(result.error?.ossCode).toBe('AccessDenied');
      }
      expect(await prisma.uploadChunk.findUniqueOrThrow({ where: { id: seeded.id } })).toEqual(
        snapshot,
      );
      expect(await prisma.uploadChunk.count()).toBe(1);
    }
  });

  it('NoSuchUpload 单独分类，不修改数据库分片记录', async () => {
    const { session } = await seedSession(8, 4, { createUpload: false });
    const seeded = await seedChunk(session, 0, {
      chunkSize: 4,
      checksum: md5('part-0'),
      etag: md5('part-0'),
    });

    const result = await reconciler.reconcile(session);
    expect(result).toMatchObject({
      status: 'no_such_upload',
      noSuchUpload: true,
      retryableError: false,
      uploadedChunks: [],
      missingChunks: [],
      corruptedChunks: [],
      unexpectedPartNumbers: [],
      error: {
        code: 'OSS_UPLOAD_FAILED',
        ossCode: 'NoSuchUpload',
        retryable: false,
      },
    });
    expect(await prisma.uploadChunk.findUniqueOrThrow({ where: { id: seeded.id } })).toEqual(
      seeded,
    );
    expect(await prisma.uploadChunk.count()).toBe(1);
  });

  it('会话缺少 uploadId/objectKey 时返回不可重试错误，不调用 OSS 也不改 DB', async () => {
    const { session } = await seedSession(8, 4, { uploadId: null, objectKey: null });
    const seeded = await seedChunk(session, 0, { chunkSize: 4 });

    const result = await reconciler.reconcile(session);
    expect(result).toMatchObject({
      status: 'error',
      noSuchUpload: false,
      retryableError: false,
      uploadedChunks: [],
      missingChunks: [],
      corruptedChunks: [],
      error: { code: 'OSS_UPLOAD_FAILED', retryable: false },
    });
    expect(ossFake.calls).toHaveLength(0);
    expect(await prisma.uploadChunk.findUniqueOrThrow({ where: { id: seeded.id } })).toEqual(
      seeded,
    );
  });

  it('对账期间会话被取消/完成或 uploadId、objectKey 变化时不写 DB，返回 session_changed', async () => {
    const scenarios: Array<{
      name: string;
      mutate: (session: UploadSession) => Promise<unknown>;
    }> = [
      {
        name: 'canceled',
        mutate: (session) =>
          prisma.uploadSession.update({
            where: { id: session.id },
            data: { status: 'CANCELED' },
          }),
      },
      {
        name: 'completed',
        mutate: (session) =>
          prisma.uploadSession.update({
            where: { id: session.id },
            data: { status: 'COMPLETED' },
          }),
      },
      {
        name: 'uploadId-changed',
        mutate: (session) =>
          prisma.uploadSession.update({
            where: { id: session.id },
            data: { ossUploadId: `changed-${randomUUID()}` },
          }),
      },
      {
        name: 'objectKey-changed',
        mutate: (session) =>
          prisma.uploadSession.update({
            where: { id: session.id },
            data: { ossObjectKey: makeObjectKey() },
          }),
      },
    ];

    for (const scenario of scenarios) {
      const { session, uploadId } = await seedSession(8, 4);
      addPart(uploadId as string, 0, 4);
      addPart(uploadId as string, 1, 4);
      const seeded = await seedChunk(session, 0, {
        chunkSize: 4,
        checksum: md5('part-0'),
        // 正常对账会补齐 etag；用于断言中止时未发生任何数据库写入。
        etag: null,
      });
      const snapshot = await prisma.uploadChunk.findUniqueOrThrow({
        where: { id: seeded.id },
      });

      const originalListParts = ossFake.listParts.bind(ossFake);
      let signalStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        signalStarted = resolve;
      });
      let releaseListParts!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseListParts = resolve;
      });
      const spy = jest.spyOn(ossFake, 'listParts').mockImplementation(async (input) => {
        signalStarted();
        await gate;
        return originalListParts(input);
      });

      const pending = reconciler.reconcile(session);
      await started;
      await scenario.mutate(session);
      releaseListParts();
      const result = await pending;
      spy.mockRestore();

      expect(result).toMatchObject({
        status: 'session_changed',
        noSuchUpload: false,
        retryableError: false,
        uploadedChunks: [],
        missingChunks: [],
        corruptedChunks: [],
        unexpectedPartNumbers: [],
        error: { code: 'CONFLICT', retryable: false },
      });
      expect(await prisma.uploadChunk.findUniqueOrThrow({ where: { id: seeded.id } })).toEqual(
        snapshot,
      );
      expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(1);
    }
  });

  it('默认仅 ACTIVE 允许对账；显式允许 MERGING 时可写回（供完成合并前核对复用）', async () => {
    const { session, uploadId } = await seedSession(8, 4);
    addPart(uploadId as string, 0, 4);
    addPart(uploadId as string, 1, 4);
    await prisma.uploadSession.update({
      where: { id: session.id },
      data: { status: 'MERGING' },
    });

    const rejected = await reconciler.reconcile(session);
    expect(rejected).toMatchObject({
      status: 'session_changed',
      error: { code: 'CONFLICT', retryable: false },
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(0);

    const allowed = await reconciler.reconcile(session, { allowedStatuses: ['MERGING'] });
    expect(allowed).toMatchObject({
      status: 'ok',
      uploadedChunks: [0, 1],
      missingChunks: [],
      corruptedChunks: [],
    });
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(2);
  });

  it('ListParts 分页：连续两页（1000 + 2，单页 <=1000）通过 Marker 翻页聚合后完成对账', async () => {
    const { pageOne, pageTwo } = buildTwoPageParts('paged');
    const seeded = await seedSession(1002 * 4, 4, { createUpload: false });
    const objectKey = seeded.objectKey as string;
    const uploadId = seeded.uploadId as string;
    const requests: OssTransportRequest[] = [];
    const transport: OssHttpTransport = {
      request(request) {
        requests.push(request);
        const marker = request.url.searchParams.get('part-number-marker');
        if (marker === null) {
          expect(request.url.searchParams.get('max-parts')).toBe('1000');
          return Promise.resolve({
            statusCode: 200,
            headers: { 'x-oss-request-id': 'paged-req-1' },
            body: Buffer.from(
              listPartsXml(objectKey, uploadId, pageOne, { isTruncated: true, nextMarker: 1000 }),
            ),
          });
        }
        expect(marker).toBe('1000');
        return Promise.resolve({
          statusCode: 200,
          headers: { 'x-oss-request-id': 'paged-req-2' },
          body: Buffer.from(listPartsXml(objectKey, uploadId, pageTwo, { isTruncated: false })),
        });
      },
      openStream() {
        return Promise.reject(new Error('unexpected openStream'));
      },
    };
    const client = new AliyunOssClient({
      bucket: BUCKET,
      endpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
      accessKeyId: 'LTAI5tPagedTestKeyId',
      accessKeySecret: 'paged-test-secret-marker',
      transport,
      sleep: () => Promise.resolve(),
      random: () => 0,
    });
    const pagedReconciler = new OssPartsReconcileService(prisma, client);

    const result = await pagedReconciler.reconcile(seeded.session);
    expect(result).toMatchObject({
      status: 'ok',
      missingChunks: [],
      corruptedChunks: [],
      unexpectedPartNumbers: [],
      noSuchUpload: false,
      retryableError: false,
    });
    expect(result.uploadedChunks).toHaveLength(1002);
    expect(result.uploadedChunks[0]).toBe(0);
    expect(result.uploadedChunks[1001]).toBe(1001);
    expect(requests).toHaveLength(2);
    expect(requests[0].url.searchParams.get('part-number-marker')).toBeNull();
    expect(requests[1].url.searchParams.get('part-number-marker')).toBe('1000');
    expect(requests.every((request) => request.url.searchParams.get('max-parts') === '1000')).toBe(
      true,
    );
    expect(await prisma.uploadChunk.count({ where: { sessionId: seeded.session.id } })).toBe(1002);
  });

  it('通过 mock OssClient.listParts 模拟连续两页（每页 <=1000）校验 Marker 与聚合结果', async () => {
    const { pageOne, pageTwo } = buildTwoPageParts('mock-paged');
    const pages = [pageOne, pageTwo];
    const observedMarkers: Array<number | undefined> = [];
    const listPartsMock = jest.fn((input: OssListPartsInput): Promise<OssListPartsResult> => {
      const aggregated: OssUploadPart[] = [];
      let marker: number | undefined;
      for (const page of pages) {
        expect(page.length).toBeLessThanOrEqual(1000);
        observedMarkers.push(marker);
        aggregated.push(...page);
        marker = page[page.length - 1]?.partNumber;
      }
      return Promise.resolve({
        bucket: BUCKET,
        objectKey: input.objectKey,
        uploadId: input.uploadId,
        parts: aggregated,
      });
    });
    const mockClient = { listParts: listPartsMock } as unknown as OssClient;
    const mockReconciler = new OssPartsReconcileService(prisma, mockClient);
    const { session } = await seedSession(1002 * 4, 4, { createUpload: false });

    const result = await mockReconciler.reconcile(session);
    expect(listPartsMock).toHaveBeenCalledTimes(1);
    expect(observedMarkers).toEqual([undefined, 1000]);
    expect(result.status).toBe('ok');
    expect(result.uploadedChunks).toHaveLength(1002);
    expect(result.missingChunks).toEqual([]);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(1002);
  });

  it('支持 10000 片上限并拒绝超过上限的分片数', async () => {
    const totalChunks = 10000;
    const { session, uploadId } = await seedSession(totalChunks, 1);
    for (let index = 0; index < totalChunks; index += 1) {
      addPart(uploadId as string, index, 1, { etagSeed: `max-${index}` });
    }

    const result = await reconciler.reconcile(session);
    expect(result.status).toBe('ok');
    expect(result.uploadedChunks).toHaveLength(totalChunks);
    expect(result.uploadedChunks[0]).toBe(0);
    expect(result.uploadedChunks[totalChunks - 1]).toBe(totalChunks - 1);
    expect(result.missingChunks).toEqual([]);
    expect(result.corruptedChunks).toEqual([]);
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(totalChunks);

    const over = await seedSession(totalChunks + 1, 1);
    await expect(reconciler.reconcile(over.session)).rejects.toThrow(RangeError);
    expect(ossFake.calls.filter((call) => call.operation === 'listParts')).toHaveLength(1);
  });

  it('并发重复对账幂等且不产生唯一约束冲突', async () => {
    const { session, uploadId } = await seedSession(12, 4);
    for (let index = 0; index < 3; index += 1) {
      addPart(uploadId as string, index, 4);
    }

    const results = await Promise.all([
      reconciler.reconcile(session),
      reconciler.reconcile(session),
      reconciler.reconcile(session),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({
        status: 'ok',
        uploadedChunks: [0, 1, 2],
        missingChunks: [],
        corruptedChunks: [],
      });
    }
    expect(await prisma.uploadChunk.count({ where: { sessionId: session.id } })).toBe(3);
  });
});
