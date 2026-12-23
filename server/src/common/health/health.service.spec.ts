import { inspect } from 'node:util';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import {
  OssConfigStatusService,
  StorageConfigStatus,
} from '../../settings/oss-config-status.service';
import { StorageService } from '../../storage/storage.types';
import { HealthService } from './health.service';

function createStatus(mode: 'LOCAL' | 'OSS', ready: boolean): StorageConfigStatus {
  return {
    mode,
    ready,
    oss: {
      complete: ready,
      valid: true,
      missingVariables: [],
      issues: [],
      snapshot: {} as StorageConfigStatus['oss']['snapshot'],
    },
  };
}

interface CreateServiceOptions {
  prisma?: PrismaService;
  storage?: StorageService;
  status?: StorageConfigStatus | Error;
}

function createService(options: CreateServiceOptions = {}): {
  service: HealthService;
  errorLog: jest.Mock;
  getStatus: jest.Mock;
} {
  const prisma =
    options.prisma ??
    ({
      $queryRaw: jest.fn().mockResolvedValue([{ 1: 1 }]),
    } as unknown as PrismaService);
  const storage =
    options.storage ??
    ({
      checkWritable: jest.fn().mockResolvedValue(undefined),
    } as unknown as StorageService);
  const getStatus = jest.fn();
  if (options.status instanceof Error) {
    getStatus.mockRejectedValue(options.status);
  } else {
    getStatus.mockResolvedValue(options.status ?? createStatus('LOCAL', true));
  }
  const ossConfigStatus = { getStatus } as unknown as OssConfigStatusService;
  const errorLog = jest.fn();
  const logger = {
    setContext: jest.fn(),
    error: errorLog,
  } as unknown as PinoLogger;
  return {
    service: new HealthService(prisma, storage, ossConfigStatus, logger),
    errorLog,
    getStatus,
  };
}

describe('HealthService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('数据库、目录与存储配置正常时返回 ok，并包含非敏感存储模式与就绪状态', async () => {
    const { service } = createService();
    const result = await service.check();
    expect(result.ok).toBe(true);
    expect(result.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'LOCAL', ready: true },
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
    const { service, errorLog } = createService({
      prisma,
      storage,
      status: createStatus('LOCAL', true),
    });
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'error', storage: 'error' },
      storage: { mode: 'LOCAL', ready: true },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(errorLog).toHaveBeenCalled();
  });

  it('存储模式为 OSS 且配置就绪时健康检查为 ok', async () => {
    const { service } = createService({ status: createStatus('OSS', true) });
    const result = await service.check();
    expect(result.ok).toBe(true);
    expect(result.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'OSS', ready: true },
    });
  });

  it('存储模式为 OSS 但配置未就绪时健康状态异常且保持既有检查结构', async () => {
    const { service, errorLog } = createService({ status: createStatus('OSS', false) });
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'OSS', ready: false },
    });
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('读取存储模式异常时不崩溃、不泄露细节且返回非敏感 503 结构', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('mysql://root:secret@localhost/db')),
    } as unknown as PrismaService;
    const { service, errorLog } = createService({
      prisma,
      status: new Error('connect ECONNREFUSED mysql://root:secret@localhost'),
    });
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'error', storage: 'ok' },
      storage: { mode: 'LOCAL', ready: false },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    const logged = inspect(errorLog.mock.calls, { depth: 10, breakLength: Infinity });
    expect(logged).toContain('读取存储模式失败');
    expect(logged).not.toContain('secret');
  });

  it('读取存储模式异常但数据库与目录正常时仍判定健康异常', async () => {
    const { service, errorLog } = createService({
      status: new Error('database unavailable'),
    });
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'LOCAL', ready: false },
    });
    expect(errorLog).toHaveBeenCalled();
  });
});
