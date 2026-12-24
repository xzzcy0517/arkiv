import { randomUUID } from 'node:crypto';
import { PrismaClient, StorageType } from '@prisma/client';
import { resetTestDatabase } from '../test-utils/database';

interface ColumnRow {
  name: string;
  columnType: string;
  isNullable: string;
  columnDefault: string | null;
}

interface IndexRow {
  name: string;
  nonUnique: number | bigint;
  columnName: string;
  seq: number | bigint;
}

interface ForeignKeyRow {
  name: string;
  columnName: string;
  referencedTable: string;
  referencedColumn: string;
  deleteRule: string;
  updateRule: string;
}

interface TableIndex {
  name: string;
  unique: boolean;
  columns: string[];
}

const prisma = new PrismaClient();

async function getColumns(table: string): Promise<Map<string, ColumnRow>> {
  const rows = await prisma.$queryRaw<ColumnRow[]>`
    SELECT COLUMN_NAME AS name,
           COLUMN_TYPE AS columnType,
           IS_NULLABLE AS isNullable,
           COLUMN_DEFAULT AS columnDefault
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
  `;
  return new Map(rows.map((row) => [row.name, row]));
}

async function getIndexes(table: string): Promise<TableIndex[]> {
  const rows = await prisma.$queryRaw<IndexRow[]>`
    SELECT INDEX_NAME AS name,
           NON_UNIQUE AS nonUnique,
           COLUMN_NAME AS columnName,
           SEQ_IN_INDEX AS seq
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
    ORDER BY INDEX_NAME, SEQ_IN_INDEX
  `;
  const grouped = new Map<
    string,
    { unique: boolean; columns: Array<{ seq: number; name: string }> }
  >();
  for (const row of rows) {
    const entry = grouped.get(row.name) ?? { unique: Number(row.nonUnique) === 0, columns: [] };
    entry.columns.push({ seq: Number(row.seq), name: row.columnName });
    grouped.set(row.name, entry);
  }
  return [...grouped.entries()].map(([name, entry]) => ({
    name,
    unique: entry.unique,
    columns: entry.columns.sort((a, b) => a.seq - b.seq).map((column) => column.name),
  }));
}

function expectIndex(indexes: TableIndex[], columns: string[], unique = false): void {
  const match = indexes.find(
    (index) =>
      index.unique === unique &&
      index.columns.length === columns.length &&
      index.columns.every((column, position) => column === columns[position]),
  );
  expect(match).toBeDefined();
}

describe('Prisma 数据模型与迁移（本地 / OSS 双存储）', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  it('导出 StorageType 枚举且包含 LOCAL / OSS', () => {
    expect(StorageType).toEqual({ LOCAL: 'LOCAL', OSS: 'OSS' });
  });

  it('新增 system_settings 与 storage_deletion_tasks 表，字段类型与默认值符合需求', async () => {
    const tables = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT TABLE_NAME AS name
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('system_settings', 'storage_deletion_tasks')
    `;
    expect(tables.map((table) => table.name).sort()).toEqual([
      'storage_deletion_tasks',
      'system_settings',
    ]);

    const settingsColumns = await getColumns('system_settings');
    expect(settingsColumns.get('key')).toMatchObject({
      columnType: 'varchar(64)',
      isNullable: 'NO',
    });
    expect(settingsColumns.get('value')).toMatchObject({
      columnType: 'varchar(255)',
      isNullable: 'NO',
    });
    expect(settingsColumns.get('updated_by')).toMatchObject({
      columnType: 'bigint unsigned',
      isNullable: 'YES',
    });
    expect(settingsColumns.get('updated_at')).toMatchObject({
      columnType: 'datetime(3)',
      isNullable: 'NO',
    });

    const taskColumns = await getColumns('storage_deletion_tasks');
    expect(taskColumns.get('id')).toMatchObject({
      columnType: 'bigint unsigned',
      isNullable: 'NO',
    });
    expect(taskColumns.get('storage_type')?.columnType.replace(/\s+/g, '').toLowerCase()).toBe(
      "enum('local','oss')",
    );
    expect(taskColumns.get('storage_type')?.isNullable).toBe('NO');
    expect(taskColumns.get('storage_key')).toMatchObject({
      columnType: 'varchar(512)',
      isNullable: 'NO',
    });
    expect(taskColumns.get('attempts')).toMatchObject({ columnType: 'int', isNullable: 'NO' });
    expect(taskColumns.get('attempts')?.columnDefault).toBe('0');
    expect(taskColumns.get('last_error')).toMatchObject({
      columnType: 'varchar(512)',
      isNullable: 'YES',
    });
    expect(taskColumns.get('next_retry_at')).toMatchObject({
      columnType: 'datetime(3)',
      isNullable: 'YES',
    });
    expect(taskColumns.get('created_at')).toMatchObject({
      columnType: 'datetime(3)',
      isNullable: 'NO',
    });
    expect(taskColumns.get('updated_at')).toMatchObject({
      columnType: 'datetime(3)',
      isNullable: 'NO',
    });
  });

  it('files / upload_sessions / upload_chunks 新增字段类型、可空性与默认值正确', async () => {
    const fileColumns = await getColumns('files');
    const fileStorageType = fileColumns.get('storage_type');
    expect(fileStorageType?.columnType.replace(/\s+/g, '').toLowerCase()).toBe(
      "enum('local','oss')",
    );
    expect(fileStorageType?.isNullable).toBe('NO');
    expect(fileStorageType?.columnDefault).toMatch(/LOCAL/i);

    const sessionColumns = await getColumns('upload_sessions');
    const sessionStorageType = sessionColumns.get('storage_type');
    expect(sessionStorageType?.columnType.replace(/\s+/g, '').toLowerCase()).toBe(
      "enum('local','oss')",
    );
    expect(sessionStorageType?.isNullable).toBe('NO');
    expect(sessionStorageType?.columnDefault).toMatch(/LOCAL/i);
    expect(sessionColumns.get('oss_upload_id')).toMatchObject({
      columnType: 'varchar(255)',
      isNullable: 'YES',
    });
    expect(sessionColumns.get('oss_object_key')).toMatchObject({
      columnType: 'varchar(512)',
      isNullable: 'YES',
    });
    expect(sessionColumns.get('oss_bucket')).toMatchObject({
      columnType: 'varchar(64)',
      isNullable: 'YES',
    });
    expect(sessionColumns.get('file_crc64')).toMatchObject({
      columnType: 'varchar(20)',
      isNullable: 'YES',
    });

    const chunkColumns = await getColumns('upload_chunks');
    expect(chunkColumns.get('etag')).toMatchObject({
      columnType: 'varchar(128)',
      isNullable: 'YES',
      columnDefault: null,
    });
  });

  it('新增索引与原有唯一约束 / 索引保持存在', async () => {
    const fileIndexes = await getIndexes('files');
    expectIndex(fileIndexes, ['storage_type', 'uploaded_at', 'id']);
    expectIndex(fileIndexes, ['storage_key'], true);
    expectIndex(fileIndexes, ['original_name'], true);

    const sessionIndexes = await getIndexes('upload_sessions');
    expectIndex(sessionIndexes, ['storage_type', 'status', 'expires_at']);
    expectIndex(sessionIndexes, ['user_id', 'fingerprint', 'status', 'expires_at']);
    expectIndex(sessionIndexes, ['status', 'expires_at']);

    const chunkIndexes = await getIndexes('upload_chunks');
    expectIndex(chunkIndexes, ['session_id', 'chunk_index'], true);

    const taskIndexes = await getIndexes('storage_deletion_tasks');
    expectIndex(taskIndexes, ['storage_type', 'storage_key'], true);
    expectIndex(taskIndexes, ['next_retry_at']);

    const settingIndexes = await getIndexes('system_settings');
    expectIndex(settingIndexes, ['key'], true);
  });

  it('system_settings.updated_by 外键指向 users.id 且删除用户时置空', async () => {
    const foreignKeys = await prisma.$queryRaw<ForeignKeyRow[]>`
      SELECT kcu.CONSTRAINT_NAME AS name,
             kcu.COLUMN_NAME AS columnName,
             kcu.REFERENCED_TABLE_NAME AS referencedTable,
             kcu.REFERENCED_COLUMN_NAME AS referencedColumn,
             rc.DELETE_RULE AS deleteRule,
             rc.UPDATE_RULE AS updateRule
      FROM information_schema.KEY_COLUMN_USAGE kcu
      JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
        ON rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
       AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
       AND rc.TABLE_NAME = kcu.TABLE_NAME
      WHERE kcu.TABLE_SCHEMA = DATABASE()
        AND kcu.TABLE_NAME = 'system_settings'
        AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
    `;
    expect(foreignKeys).toHaveLength(1);
    expect(foreignKeys[0]).toMatchObject({
      columnName: 'updated_by',
      referencedTable: 'users',
      referencedColumn: 'id',
      deleteRule: 'SET NULL',
    });

    const user = await prisma.user.create({
      data: { username: 'settings_admin', passwordHash: 'x', role: 'SUB_ADMIN' },
    });
    await prisma.systemSetting.create({
      data: { key: 'storage.mode', value: 'OSS', updatedBy: user.id },
    });
    await prisma.user.delete({ where: { id: user.id } });
    const setting = await prisma.systemSetting.findUniqueOrThrow({
      where: { key: 'storage.mode' },
    });
    expect(setting.value).toBe('OSS');
    expect(setting.updatedBy).toBeNull();
    expect(setting.updatedAt).toBeInstanceOf(Date);
  });

  it('现有 files / upload_sessions 记录插入时自动归属 LOCAL', async () => {
    const user = await prisma.user.create({
      data: { username: 'legacy_admin', passwordHash: 'x', role: 'SUB_ADMIN' },
    });

    await prisma.$executeRaw`
      INSERT INTO files (original_name, storage_key, extension, category, mime_type, size, uploader_username)
      VALUES (${'legacy-file.pdf'}, ${'files/legacy-key'}, ${'pdf'}, ${'PDF'}, ${'application/pdf'}, ${128}, ${'legacy_admin'})
    `;
    const file = await prisma.file.findUniqueOrThrow({
      where: { originalName: 'legacy-file.pdf' },
    });
    expect(file.storageType).toBe(StorageType.LOCAL);

    const sessionId = randomUUID();
    const now = new Date();
    await prisma.$executeRaw`
      INSERT INTO upload_sessions
        (id, user_id, fingerprint, original_name, total_size, chunk_size, total_chunks, file_hash, expires_at, updated_at)
      VALUES
        (${sessionId}, ${user.id}, ${'legacy-fingerprint'}, ${'legacy-session.bin'}, ${0}, ${1}, ${0}, ${'0'.repeat(64)}, ${now}, ${now})
    `;
    const session = await prisma.uploadSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.storageType).toBe(StorageType.LOCAL);
    expect(session.ossUploadId).toBeNull();
    expect(session.ossObjectKey).toBeNull();
    expect(session.ossBucket).toBeNull();
    expect(session.fileCrc64).toBeNull();
  });

  it('upload_chunks 保持 (session_id, chunk_index) 唯一且支持 OSS etag 与空存储键', async () => {
    const user = await prisma.user.create({
      data: { username: 'chunk_admin', passwordHash: 'x', role: 'SUB_ADMIN' },
    });
    const session = await prisma.uploadSession.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        fingerprint: 'f'.repeat(64),
        originalName: 'chunk-test.bin',
        totalSize: 100n,
        chunkSize: 100,
        totalChunks: 1,
        fileHash: 'a'.repeat(64),
        storageType: StorageType.OSS,
        ossUploadId: 'upload-id-1',
        ossObjectKey: 'dev/files/session/file.bin',
        ossBucket: 'arkiv-bucket',
        fileCrc64: '18446744073709551615',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const chunk = await prisma.uploadChunk.create({
      data: {
        sessionId: session.id,
        chunkIndex: 0,
        chunkSize: 100,
        checksum: 'b'.repeat(32),
        storageKey: '',
        etag: 'd41d8cd98f00b204e9800998ecf8427e',
      },
    });
    expect(chunk.etag).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(chunk.storageKey).toBe('');

    await expect(
      prisma.uploadChunk.create({
        data: {
          sessionId: session.id,
          chunkIndex: 0,
          chunkSize: 100,
          checksum: 'c'.repeat(32),
          storageKey: '',
          etag: 'other-etag',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('storage_deletion_tasks 默认值、(storage_type, storage_key) 唯一与重试字段可用', async () => {
    const task = await prisma.storageDeletionTask.create({
      data: { storageType: StorageType.OSS, storageKey: 'dev/files/session/object.bin' },
    });
    expect(task.attempts).toBe(0);
    expect(task.lastError).toBeNull();
    expect(task.nextRetryAt).toBeNull();
    expect(task.createdAt).toBeInstanceOf(Date);
    expect(task.updatedAt).toBeInstanceOf(Date);

    await expect(
      prisma.storageDeletionTask.create({
        data: { storageType: StorageType.OSS, storageKey: 'dev/files/session/object.bin' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    // 唯一约束为 (storage_type, storage_key) 组合，不同存储类型可分别入队
    const localTask = await prisma.storageDeletionTask.create({
      data: { storageType: StorageType.LOCAL, storageKey: 'dev/files/session/object.bin' },
    });
    expect(localTask.storageType).toBe(StorageType.LOCAL);

    const retryAt = new Date(Date.now() + 60_000);
    const retried = await prisma.storageDeletionTask.update({
      where: { id: task.id },
      data: { attempts: 2, lastError: 'OSS 临时错误', nextRetryAt: retryAt },
    });
    expect(retried.attempts).toBe(2);
    expect(retried.lastError).toBe('OSS 临时错误');
    expect(retried.nextRetryAt?.getTime()).toBe(retryAt.getTime());
  });
});
