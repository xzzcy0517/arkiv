import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageError, StorageService } from '../../storage/storage.types';
import { REQUIRED_TABLES, StartupCheckError, StartupCheckService } from './startup-check.service';

function createService(options: {
  query?: jest.Mock;
  storageInit?: jest.Mock;
}): StartupCheckService {
  const query = options.query ?? jest.fn();
  // 第一次 query 返回 SELECT 1，第二次返回表列表
  const prisma = {
    $queryRaw: query,
    $executeRaw: jest.fn(),
  } as unknown as PrismaService;
  const storage = {
    init: options.storageInit ?? jest.fn().mockResolvedValue(undefined),
  } as unknown as StorageService;
  return new StartupCheckService(prisma, storage);
}

describe('StartupCheckService', () => {
  it('数据库与存储正常时通过', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce(REQUIRED_TABLES.map((table) => ({ tableName: table })));
    const storageInit = jest.fn().mockResolvedValue(undefined);
    const service = createService({ query, storageInit });
    await expect(service.assertReady()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
    expect(storageInit).toHaveBeenCalledTimes(1);
  });

  it('数据库不可用时给出明确提示且不泄露连接信息', async () => {
    const query = jest.fn().mockRejectedValue(new Error('P1001 mysql://arkiv:secret@localhost'));
    const service = createService({ query });
    let error: unknown;
    try {
      await service.assertReady();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(StartupCheckError);
    expect((error as Error).message).toContain('数据库连接失败');
    expect((error as Error).message).not.toContain('secret');
  });

  it('缺少业务表时提示先执行迁移', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce([{ tableName: 'users' }, { tableName: 'files' }]);
    const service = createService({ query });
    let error: unknown;
    try {
      await service.assertReady();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(StartupCheckError);
    expect((error as Error).message).toContain('npm run db:migrate');
    expect((error as Error).message).toContain('auth_sessions');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('必要表清单包含双存储新增表，旧库缺少时提示执行迁移', async () => {
    expect(REQUIRED_TABLES).toEqual(
      expect.arrayContaining(['system_settings', 'storage_deletion_tasks']),
    );
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce(
        REQUIRED_TABLES.filter(
          (table) => table !== 'system_settings' && table !== 'storage_deletion_tasks',
        ).map((table) => ({ tableName: table })),
      );
    const service = createService({ query });
    let error: unknown;
    try {
      await service.assertReady();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(StartupCheckError);
    expect((error as Error).message).toContain('缺少表');
    expect((error as Error).message).toContain('system_settings');
    expect((error as Error).message).toContain('storage_deletion_tasks');
    expect((error as Error).message).toContain('npm run db:migrate');
  });

  it('在已迁移的真实测试库上通过必要表检查', async () => {
    const prisma = new PrismaClient();
    await prisma.$connect();
    try {
      const storage = {
        init: jest.fn().mockResolvedValue(undefined),
      } as unknown as StorageService;
      const service = new StartupCheckService(prisma as unknown as PrismaService, storage);
      await expect(service.assertReady()).resolves.toBeUndefined();
    } finally {
      await prisma.$disconnect();
    }
  });

  it('数据目录不可写时输出可读错误', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce(REQUIRED_TABLES.map((table) => ({ tableName: table })));
    const storageInit = jest
      .fn()
      .mockRejectedValue(new StorageError('IO_ERROR', '数据目录不可写，请检查 DATA_DIR 权限'));
    const service = createService({ query, storageInit });
    await expect(service.assertReady()).rejects.toThrow('数据目录不可写，请检查 DATA_DIR 权限');
  });
});
