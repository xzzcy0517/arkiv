import { inspect } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import {
  OssConfigStatusService,
  StorageConfigStatus,
} from '../../settings/oss-config-status.service';
import { StorageError, StorageService } from '../../storage/storage.types';
import type { UploadsService } from '../../uploads/uploads.service';
import {
  describeOssConfigProblems,
  REQUIRED_TABLES,
  StartupCheckError,
  StartupCheckService,
} from './startup-check.service';

type StatusOptions = {
  mode: StorageConfigStatus['mode'];
  ready: boolean;
  complete?: boolean;
  valid?: boolean;
  missingVariables?: StorageConfigStatus['oss']['missingVariables'];
  issues?: StorageConfigStatus['oss']['issues'];
};

function createStatus(options: StatusOptions): StorageConfigStatus {
  return {
    mode: options.mode,
    ready: options.ready,
    oss: {
      complete: options.complete ?? true,
      valid: options.valid ?? true,
      missingVariables: options.missingVariables ?? [],
      issues: options.issues ?? [],
      snapshot: {} as StorageConfigStatus['oss']['snapshot'],
    },
  };
}

const LOCAL_READY_STATUS = createStatus({ mode: 'LOCAL', ready: true });
const OSS_READY_STATUS = createStatus({ mode: 'OSS', ready: true });

interface CreateServiceOptions {
  query?: jest.Mock;
  storageInit?: jest.Mock;
  status?: StorageConfigStatus | Error;
  uploadsService?: {
    scheduleStaleMergingRecovery?: jest.Mock;
    recoverStaleMergingSessions?: jest.Mock;
  };
}

function createService(options: CreateServiceOptions = {}): {
  service: StartupCheckService;
  query: jest.Mock;
  storageInit: jest.Mock;
  getStatus: jest.Mock;
  logger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock; setContext: jest.Mock };
  scheduleStaleMergingRecovery: jest.Mock;
  recoverStaleMergingSessions: jest.Mock;
} {
  const query =
    options.query ??
    jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce(REQUIRED_TABLES.map((table) => ({ tableName: table })));
  const storageInit = options.storageInit ?? jest.fn().mockResolvedValue(undefined);
  const getStatus = jest.fn();
  if (options.status instanceof Error) {
    getStatus.mockRejectedValue(options.status);
  } else {
    getStatus.mockResolvedValue(options.status ?? LOCAL_READY_STATUS);
  }

  const prisma = {
    $queryRaw: query,
    $executeRaw: jest.fn(),
  } as unknown as PrismaService;
  const storage = {
    init: storageInit,
  } as unknown as StorageService;
  const ossConfigStatus = { getStatus } as unknown as OssConfigStatusService;
  const logger = {
    setContext: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  const scheduleStaleMergingRecovery =
    options.uploadsService?.scheduleStaleMergingRecovery ?? jest.fn();
  const recoverStaleMergingSessions =
    options.uploadsService?.recoverStaleMergingSessions ?? jest.fn();
  const uploadsService = options.uploadsService
    ? {
        ...options.uploadsService,
        scheduleStaleMergingRecovery,
        recoverStaleMergingSessions,
      }
    : undefined;
  const service = new StartupCheckService(
    prisma,
    storage,
    ossConfigStatus,
    logger as unknown as PinoLogger,
    uploadsService as unknown as UploadsService | undefined,
  );
  return {
    service,
    query,
    storageInit,
    getStatus,
    logger,
    scheduleStaleMergingRecovery,
    recoverStaleMergingSessions,
  };
}

function logCallsText(logger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock }): string {
  return inspect([logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls], {
    depth: 12,
    maxArrayLength: 200,
    breakLength: Infinity,
  });
}

describe('StartupCheckService', () => {
  it('数据库、本地存储与存储配置均正常时通过', async () => {
    const { service, query, storageInit, getStatus, logger } = createService();
    await expect(service.assertReady()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
    expect(storageInit).toHaveBeenCalledTimes(1);
    expect(getStatus).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ storageMode: 'LOCAL', outcome: 'storage_config_ready' }),
      expect.any(String),
    );
  });

  it('数据库不可用时给出明确提示且不泄露连接信息', async () => {
    const query = jest.fn().mockRejectedValue(new Error('P1001 mysql://arkiv:secret@localhost'));
    const { service, getStatus } = createService({ query });
    let error: unknown;
    try {
      await service.assertReady();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(StartupCheckError);
    expect((error as Error).message).toContain('数据库连接失败');
    expect((error as Error).message).not.toContain('secret');
    expect(getStatus).not.toHaveBeenCalled();
  });

  it('缺少业务表时提示先执行迁移', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValueOnce([{ tableName: 'users' }, { tableName: 'files' }]);
    const { service, getStatus } = createService({ query });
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
    expect(getStatus).not.toHaveBeenCalled();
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
    const { service } = createService({ query });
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
      const ossConfigStatus = {
        getStatus: jest.fn().mockResolvedValue(LOCAL_READY_STATUS),
      } as unknown as OssConfigStatusService;
      const logger = {
        setContext: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      } as unknown as PinoLogger;
      const service = new StartupCheckService(
        prisma as unknown as PrismaService,
        storage,
        ossConfigStatus,
        logger,
      );
      await expect(service.assertReady()).resolves.toBeUndefined();
    } finally {
      await prisma.$disconnect();
    }
  });

  it('数据目录不可写时输出可读错误', async () => {
    const storageInit = jest
      .fn()
      .mockRejectedValue(new StorageError('IO_ERROR', '数据目录不可写，请检查 DATA_DIR 权限'));
    const { service, getStatus } = createService({ storageInit });
    await expect(service.assertReady()).rejects.toThrow('数据目录不可写，请检查 DATA_DIR 权限');
    expect(getStatus).not.toHaveBeenCalled();
  });

  it('存储模式为 OSS 且配置缺失时输出醒目 error 日志但继续启动，不静默降级', async () => {
    const status = createStatus({
      mode: 'OSS',
      ready: false,
      complete: false,
      valid: true,
      missingVariables: ['OSS_BUCKET', 'OSS_ACCESS_KEY_SECRET', 'OSS_ROLE_ARN'],
    });
    const { service, logger, getStatus } = createService({ status });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(getStatus).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    const [fields, message] = logger.error.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toMatchObject({
      storageMode: 'OSS',
      outcome: 'oss_config_not_ready',
      missingVariables: ['OSS_BUCKET', 'OSS_ACCESS_KEY_SECRET', 'OSS_ROLE_ARN'],
      issues: [],
    });
    expect(message).toContain('当前存储模式为 OSS');
    expect(message).toContain('应用将继续启动');
    expect(message).toContain('OSS_BUCKET');
    expect(message).toContain('OSS_ACCESS_KEY_SECRET');
    expect(message).toContain('OSS_ROLE_ARN');
  });

  it('存储模式为 OSS 且配置非法时 error 日志只含变量名与规则，不含配置值', async () => {
    const sensitiveValue = 'secret-should-never-be-logged';
    const status = createStatus({
      mode: 'OSS',
      ready: false,
      complete: false,
      valid: false,
      missingVariables: ['OSS_ENDPOINT'],
      issues: [
        { variable: 'OSS_ACCESS_KEY_ID', rule: '不能包含空白或控制字符' },
        { variable: 'OSS_CUSTOM_DOMAIN', rule: '必须是合法的 HTTPS 地址且不带结尾 /' },
      ],
    });
    const { service, logger } = createService({ status });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    const text = logCallsText(logger);
    expect(text).toContain('OSS_ENDPOINT');
    expect(text).toContain('OSS_ACCESS_KEY_ID');
    expect(text).toContain('不能包含空白或控制字符');
    expect(text).toContain('OSS_CUSTOM_DOMAIN');
    expect(text).toContain('必须是合法的 HTTPS 地址且不带结尾 /');
    expect(text).not.toContain(sensitiveValue);
    expect(text).not.toContain('AccessKeySecret');
    expect(describeOssConfigProblems(status.oss)).toBe(
      '缺失变量：OSS_ENDPOINT；非法项：OSS_ACCESS_KEY_ID（不能包含空白或控制字符）；OSS_CUSTOM_DOMAIN（必须是合法的 HTTPS 地址且不带结尾 /）',
    );
  });

  it('存储模式为 LOCAL 且缺少 OSS 配置时启动成功，仅提示不阻塞且不输出 error', async () => {
    const status = createStatus({
      mode: 'LOCAL',
      ready: true,
      complete: false,
      valid: true,
      missingVariables: [
        'OSS_REGION',
        'OSS_BUCKET',
        'OSS_ENDPOINT',
        'OSS_CUSTOM_DOMAIN',
        'OSS_ACCESS_KEY_ID',
        'OSS_ACCESS_KEY_SECRET',
        'OSS_ROLE_ARN',
      ],
    });
    const { service, logger, storageInit } = createService({ status });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(storageInit).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        storageMode: 'LOCAL',
        outcome: 'oss_config_not_ready_in_local_mode',
        missingVariables: [
          'OSS_REGION',
          'OSS_BUCKET',
          'OSS_ENDPOINT',
          'OSS_CUSTOM_DOMAIN',
          'OSS_ACCESS_KEY_ID',
          'OSS_ACCESS_KEY_SECRET',
          'OSS_ROLE_ARN',
        ],
      }),
      expect.stringContaining('仅提示，不影响启动'),
    );
  });

  it('存储模式为 OSS 且配置完整时通过并记录就绪日志', async () => {
    const { service, logger } = createService({ status: OSS_READY_STATUS });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ storageMode: 'OSS', outcome: 'storage_config_ready' }),
      expect.stringContaining('OSS 配置完整且合法'),
    );
  });

  it('启动自检仅后台调度合并会话恢复，不等待也不直接调用恢复执行', async () => {
    const { service, scheduleStaleMergingRecovery, recoverStaleMergingSessions } = createService({
      uploadsService: {},
    });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(scheduleStaleMergingRecovery).toHaveBeenCalledTimes(1);
    expect(scheduleStaleMergingRecovery).toHaveBeenCalledWith('startup_check');
    expect(recoverStaleMergingSessions).not.toHaveBeenCalled();
  });

  it('后台调度恢复抛错时启动自检仍通过并记录脱敏错误日志', async () => {
    const schedule = jest.fn(() => {
      throw new Error('schedule failed AccessKeySecret=startup-secret-marker');
    });
    const { service, logger } = createService({
      uploadsService: { scheduleStaleMergingRecovery: schedule },
    });

    await expect(service.assertReady()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logCallsText(logger)).not.toContain('startup-secret-marker');
  });

  it('读取存储模式失败时抛出脱敏的 StartupCheckError', async () => {
    const { service, logger } = createService({
      status: new Error('P1001 mysql://arkiv:secret@localhost/arkiv'),
    });

    let error: unknown;
    try {
      await service.assertReady();
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(StartupCheckError);
    expect((error as Error).message).toContain('读取当前存储模式失败');
    expect((error as Error).message).not.toContain('secret');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logCallsText(logger)).not.toContain('secret');
  });
});
