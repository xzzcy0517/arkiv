import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.types';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const errorLog = jest.fn();
  const logger = {
    setContext: jest.fn(),
    error: errorLog,
  } as unknown as PinoLogger;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('数据库与存储正常时返回 ok', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ 1: 1 }]),
    } as unknown as PrismaService;
    const storage = {
      checkWritable: jest.fn().mockResolvedValue(undefined),
    } as unknown as StorageService;
    const service = new HealthService(prisma, storage, logger);
    const result = await service.check();
    expect(result.ok).toBe(true);
    expect(result.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
    });
    expect(new Date(result.body.timestamp).toISOString()).toBe(result.body.timestamp);
  });

  it('数据库异常且目录不可写时返回 error 且不泄露细节', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('mysql://root:secret@localhost/db')),
    } as unknown as PrismaService;
    const storage = {
      checkWritable: jest.fn().mockRejectedValue(new Error('EACCES: /secret/path')),
    } as unknown as StorageService;
    const service = new HealthService(prisma, storage, logger);
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'error', storage: 'error' },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(errorLog).toHaveBeenCalled();
  });
});
