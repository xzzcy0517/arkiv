import { randomUUID } from 'node:crypto';
import { Prisma, UserRole } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { resetTestDatabase } from '../test-utils/database';
import {
  DEFAULT_STORAGE_MODE,
  isStorageMode,
  STORAGE_MODE_SETTING_KEY,
  STORAGE_MODES,
  StorageModeSetting,
  SystemSettingsService,
  type StorageMode,
} from './system-settings.service';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function createUser(
  prisma: TestAppContext['prisma'],
  username: string,
  role: UserRole = UserRole.SUPER_ADMIN,
): Promise<{ id: bigint; username: string }> {
  const user = await prisma.user.create({
    data: { username, passwordHash: 'test-hash', role },
  });
  return { id: user.id, username: user.username };
}

describe('SystemSettingsService（storage.mode）', () => {
  let ctx: TestAppContext;
  let service: SystemSettingsService;
  let warnSpy: jest.SpyInstance;

  beforeAll(async () => {
    ctx = await createTestApp();
    service = ctx.app.get(SystemSettingsService);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('未配置时默认返回 LOCAL 且不产生设置记录', async () => {
    expect(DEFAULT_STORAGE_MODE).toBe('LOCAL');
    expect(STORAGE_MODES).toEqual(['LOCAL', 'OSS']);
    expect(isStorageMode('LOCAL')).toBe(true);
    expect(isStorageMode('OSS')).toBe(true);
    expect(isStorageMode('oss')).toBe(false);
    expect(isStorageMode(' OSS')).toBe(false);
    expect(isStorageMode('')).toBe(false);
    expect(isStorageMode(null)).toBe(false);
    expect(isStorageMode(undefined)).toBe(false);

    expect(await service.getStorageMode()).toBe('LOCAL');
    expect(await service.getStorageModeSetting()).toEqual({
      mode: 'LOCAL',
      configured: false,
      updatedBy: null,
      updatedAt: null,
    });
    expect(await ctx.prisma.systemSetting.count()).toBe(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('更新为 OSS 后读取为 OSS，正确写入 updated_by / updated_at，并支持再次切换', async () => {
    const adminA = await createUser(ctx.prisma, 'settings_admin_a');
    const adminB = await createUser(ctx.prisma, 'settings_admin_b');

    const before = Date.now();
    const first = await service.updateStorageMode('OSS', adminA.id);
    const after = Date.now();

    expect(first.mode).toBe('OSS');
    expect(first.configured).toBe(true);
    expect(first.updatedBy).toBe(adminA.id);
    expect(first.updatedAt).toBeInstanceOf(Date);
    const firstUpdatedAt = first.updatedAt?.getTime() ?? 0;
    expect(firstUpdatedAt).toBeGreaterThanOrEqual(before);
    expect(firstUpdatedAt).toBeLessThanOrEqual(after + 1);

    expect(await service.getStorageMode()).toBe('OSS');
    expect(await service.getStorageModeSetting()).toEqual({
      mode: 'OSS',
      configured: true,
      updatedBy: adminA.id,
      updatedAt: first.updatedAt,
    });

    const row = await ctx.prisma.systemSetting.findUniqueOrThrow({
      where: { key: STORAGE_MODE_SETTING_KEY },
    });
    expect(row.key).toBe(STORAGE_MODE_SETTING_KEY);
    expect(row.value).toBe('OSS');
    expect(row.updatedBy).toBe(adminA.id);
    expect(row.updatedAt.getTime()).toBe(firstUpdatedAt);

    await sleep(10);
    const second = await service.updateStorageMode('LOCAL', adminB.id);
    expect(second.mode).toBe('LOCAL');
    expect(second.configured).toBe(true);
    expect(second.updatedBy).toBe(adminB.id);
    expect(second.updatedAt?.getTime() ?? 0).toBeGreaterThan(firstUpdatedAt);
    expect(await service.getStorageMode()).toBe('LOCAL');
    expect((await service.getStorageModeSetting()).updatedBy).toBe(adminB.id);

    await sleep(10);
    const third = await service.updateStorageMode('LOCAL', adminA.id);
    expect(third.mode).toBe('LOCAL');
    expect(third.updatedBy).toBe(adminA.id);
    expect(third.updatedAt?.getTime() ?? 0).toBeGreaterThan(second.updatedAt?.getTime() ?? 0);
    expect(await ctx.prisma.systemSetting.count()).toBe(1);
  });

  it('仅允许 LOCAL|OSS 与有效更新人，非法入参返回中文校验错误且不落库、不泄露输入', async () => {
    const admin = await createUser(ctx.prisma, 'settings_admin_validate');
    const secretLike = 'OSS_ACCESS_KEY_SECRET=super-secret-marker-123';
    const invalidModes = ['oss', 'OSS ', ' OSS', 'LOCAL\n', '', 'UNKNOWN', secretLike];

    for (const invalidMode of invalidModes) {
      const error = await service
        .updateStorageMode(invalidMode as StorageMode, admin.id)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      expect((error as AppException).getStatus()).toBe(400);
      expect((error as AppException).details).toEqual([
        { field: 'mode', message: '存储模式仅支持 LOCAL 或 OSS' },
      ]);
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain('super-secret-marker-123');
      expect(serialized).not.toContain('OSS_ACCESS_KEY_SECRET');
    }

    for (const invalidUserId of [0n, -1n]) {
      const error = await service
        .updateStorageMode('OSS', invalidUserId)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      expect((error as AppException).getStatus()).toBe(400);
      expect((error as AppException).details).toEqual([
        { field: 'updatedBy', message: '更新人 ID 必须为正整数' },
      ]);
    }

    expect(await ctx.prisma.systemSetting.count()).toBe(0);
    expect(await service.getStorageMode()).toBe('LOCAL');
  });

  it('不写入任何 OSS 密钥或凭证，仅保存存储模式与更新信息', async () => {
    const admin = await createUser(ctx.prisma, 'settings_admin_columns');
    const secretMarker = 'super-secret-marker-no-store';

    await service.updateStorageMode('OSS', admin.id);

    const rows = await ctx.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT * FROM system_settings
    `;
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['key', 'updated_at', 'updated_by', 'value']);
    expect(rows[0]).toMatchObject({
      key: STORAGE_MODE_SETTING_KEY,
      value: 'OSS',
      updated_by: admin.id,
    });
    const storedValues = Object.values(rows[0] ?? {})
      .map((value) => String(value))
      .join(' ');
    expect(storedValues).not.toContain(secretMarker);

    const snapshot = await ctx.prisma.systemSetting.findUniqueOrThrow({
      where: { key: STORAGE_MODE_SETTING_KEY },
    });
    const error = await service
      .updateStorageMode(`OSS_ACCESS_KEY_SECRET=${secretMarker}` as StorageMode, admin.id)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    expect(JSON.stringify(error)).not.toContain(secretMarker);

    const after = await ctx.prisma.systemSetting.findUniqueOrThrow({
      where: { key: STORAGE_MODE_SETTING_KEY },
    });
    expect(after).toEqual(snapshot);
  });

  it('数据库直接写入非法值时回退 LOCAL 并记录脱敏告警，不泄露原始值', async () => {
    const secretLike = 'OSS_ACCESS_KEY_SECRET=db-leak-marker-456';
    const storedAt = new Date('2026-01-02T03:04:05.678Z');
    await ctx.prisma.systemSetting.create({
      data: {
        key: STORAGE_MODE_SETTING_KEY,
        value: secretLike,
        updatedAt: storedAt,
      },
    });

    const setting = await service.getStorageModeSetting();
    expect(setting.mode).toBe('LOCAL');
    expect(setting.configured).toBe(false);
    expect(setting.updatedBy).toBeNull();
    expect(setting.updatedAt?.toISOString()).toBe(storedAt.toISOString());

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const firstCall = warnSpy.mock.calls[0] as [Record<string, unknown>, string] | undefined;
    expect(firstCall?.[0]).toMatchObject({
      settingKey: STORAGE_MODE_SETTING_KEY,
      fallbackMode: 'LOCAL',
      outcome: 'invalid_value_fallback_local',
    });
    expect(firstCall?.[1]).toContain('storage.mode');
    expect(firstCall?.[1]).toContain('LOCAL');

    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain('db-leak-marker-456');
    expect(logged).not.toContain('OSS_ACCESS_KEY_SECRET');

    expect(await service.getStorageMode()).toBe('LOCAL');
    expect(warnSpy).toHaveBeenCalledTimes(2);

    // 读取只做保守回退，不自动改写数据库中的异常值
    const row = await ctx.prisma.systemSetting.findUniqueOrThrow({
      where: { key: STORAGE_MODE_SETTING_KEY },
    });
    expect(row.value).toBe(secretLike);

    // 合法更新可覆盖异常值并恢复 configured
    const admin = await createUser(ctx.prisma, 'settings_admin_fix');
    const updated = await service.updateStorageMode('OSS', admin.id);
    expect(updated.configured).toBe(true);
    expect(await service.getStorageMode()).toBe('OSS');
    expect(await ctx.prisma.systemSetting.count()).toBe(1);
  });

  it('updated_by 对应用户不存在时拒绝写入且不留下设置记录', async () => {
    const error = await service
      .updateStorageMode('OSS', 987654321n)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    expect((error as AppException).getStatus()).toBe(401);
    expect(await ctx.prisma.systemSetting.count()).toBe(0);
    expect(await service.getStorageMode()).toBe('LOCAL');
  });

  it('修改人被删除后 updated_by 按外键置空，模式与更新时间保持', async () => {
    const admin = await createUser(ctx.prisma, 'settings_admin_removed');
    const created = await service.updateStorageMode('OSS', admin.id);
    const updatedAt = created.updatedAt;
    expect(updatedAt).toBeInstanceOf(Date);

    await ctx.prisma.user.delete({ where: { id: admin.id } });

    const setting = await service.getStorageModeSetting();
    expect(setting.mode).toBe('OSS');
    expect(setting.configured).toBe(true);
    expect(setting.updatedBy).toBeNull();
    expect(setting.updatedAt?.getTime()).toBe(updatedAt?.getTime());
    expect(await service.getStorageMode()).toBe('OSS');
  });

  it('切换模式不修改已有 files 与 upload_sessions 的 storage_type', async () => {
    const uploader = await createUser(ctx.prisma, 'settings_uploader', UserRole.SUB_ADMIN);
    const admin = await createUser(ctx.prisma, 'settings_admin_switch');

    const baseFile = {
      extension: 'pdf',
      category: 'PDF' as const,
      mimeType: 'application/pdf',
      size: 128n,
      uploaderId: uploader.id,
      uploaderUsername: uploader.username,
    };
    await ctx.prisma.file.create({
      data: {
        ...baseFile,
        originalName: 'local-file.pdf',
        storageKey: 'files/local-existing-key',
        storageType: 'LOCAL',
      },
    });
    await ctx.prisma.file.create({
      data: {
        ...baseFile,
        originalName: 'oss-file.pdf',
        storageKey: 'dev/files/existing/session/object.pdf',
        storageType: 'OSS',
      },
    });

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const baseSession = {
      userId: uploader.id,
      totalSize: 128n,
      chunkSize: 5 * 1024 * 1024,
      totalChunks: 1,
      fileHash: 'a'.repeat(64),
      expiresAt,
    };
    await ctx.prisma.uploadSession.create({
      data: {
        ...baseSession,
        id: randomUUID(),
        fingerprint: 'b'.repeat(64),
        originalName: 'local-session.pdf',
        storageType: 'LOCAL',
      },
    });
    await ctx.prisma.uploadSession.create({
      data: {
        ...baseSession,
        id: randomUUID(),
        fingerprint: 'c'.repeat(64),
        originalName: 'oss-session.pdf',
        storageType: 'OSS',
        ossUploadId: 'oss-upload-id-1',
        ossObjectKey: 'dev/files/existing/session/oss-session.pdf',
        ossBucket: 'arkiv-test-bucket',
        fileCrc64: '123456789',
      },
    });

    const snapshot = async () => ({
      files: await ctx.prisma.file.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, storageType: true, storageKey: true },
      }),
      sessions: await ctx.prisma.uploadSession.findMany({
        orderBy: { id: 'asc' },
        select: {
          id: true,
          storageType: true,
          ossUploadId: true,
          ossObjectKey: true,
          ossBucket: true,
        },
      }),
    });
    const beforeSwitch = await snapshot();
    expect(beforeSwitch.files.map((file) => file.storageType)).toEqual(['LOCAL', 'OSS']);
    expect(beforeSwitch.sessions.map((session) => session.storageType).sort()).toEqual([
      'LOCAL',
      'OSS',
    ]);

    await service.updateStorageMode('OSS', admin.id);
    expect(await snapshot()).toEqual(beforeSwitch);

    await service.updateStorageMode('LOCAL', admin.id);
    expect(await snapshot()).toEqual(beforeSwitch);
  });

  it('更新为 OSS 后重启新应用实例仍保持', async () => {
    const admin = await createUser(ctx.prisma, 'settings_admin_restart');
    const saved = await service.updateStorageMode('OSS', admin.id);

    let restarted: TestAppContext | undefined;
    try {
      restarted = await createTestApp();
      const restartedService = restarted.app.get(SystemSettingsService);
      const setting = await restartedService.getStorageModeSetting();
      expect(setting.mode).toBe('OSS');
      expect(setting.configured).toBe(true);
      expect(setting.updatedBy).toBe(admin.id);
      expect(setting.updatedAt?.getTime()).toBe(saved.updatedAt?.getTime());
      expect(await restartedService.getStorageMode()).toBe('OSS');
    } finally {
      await restarted?.app.close();
    }
  });

  it('读取不做进程内缓存：多实例与切换后立即读取最新模式', async () => {
    let second: TestAppContext | undefined;
    try {
      second = await createTestApp();
      const secondService = second.app.get(SystemSettingsService);
      expect(await service.getStorageMode()).toBe('LOCAL');
      expect(await secondService.getStorageMode()).toBe('LOCAL');

      const admin = await createUser(ctx.prisma, 'settings_admin_multi');
      await service.updateStorageMode('OSS', admin.id);
      expect(await service.getStorageMode()).toBe('OSS');
      expect(await secondService.getStorageMode()).toBe('OSS');

      // 模拟其他实例直接写库：下一次读取立即可见，无需失效缓存或重启
      await ctx.prisma.systemSetting.update({
        where: { key: STORAGE_MODE_SETTING_KEY },
        data: { value: 'LOCAL' },
      });
      expect(await service.getStorageMode()).toBe('LOCAL');
      expect(await secondService.getStorageMode()).toBe('LOCAL');
    } finally {
      await second?.app.close();
    }
  });

  it('并发更新保持单行、结果自洽且最终状态与某次写入一致', async () => {
    const ossAdmin = await createUser(ctx.prisma, 'settings_admin_oss');
    const localAdmin = await createUser(ctx.prisma, 'settings_admin_local');
    const targets = [
      { mode: 'OSS' as const, updatedBy: ossAdmin.id },
      { mode: 'LOCAL' as const, updatedBy: localAdmin.id },
    ];

    // 多轮并发，覆盖首次插入竞争与已有行并发更新两种路径
    for (let round = 0; round < 3; round += 1) {
      const startedAt = Date.now();
      const updates: Array<Promise<StorageModeSetting>> = [];
      for (let index = 0; index < 24; index += 1) {
        const target = targets[(index + round) % targets.length];
        updates.push(service.updateStorageMode(target.mode, target.updatedBy));
      }
      const results = await Promise.all(updates);
      const finishedAt = Date.now();

      expect(results).toHaveLength(24);
      for (const result of results) {
        expect(result.configured).toBe(true);
        expect(isStorageMode(result.mode)).toBe(true);
        const expectedTarget = targets.find((target) => target.mode === result.mode);
        expect(expectedTarget).toBeDefined();
        expect(result.updatedBy).toBe(expectedTarget?.updatedBy);
        expect(result.updatedAt).toBeInstanceOf(Date);
        const updatedAtMs = result.updatedAt?.getTime() ?? 0;
        expect(updatedAtMs).toBeGreaterThanOrEqual(startedAt);
        expect(updatedAtMs).toBeLessThanOrEqual(finishedAt + 1);
      }

      const rows = await ctx.prisma.systemSetting.findMany();
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(isStorageMode(row.value)).toBe(true);
      const winningTarget = targets.find((target) => target.mode === row.value);
      expect(winningTarget).toBeDefined();
      expect(row.updatedBy).toBe(winningTarget?.updatedBy);
      // 最终行必须精确对应某一次写入，value / updated_by / updated_at 不能交叉错配
      expect(
        results.some(
          (result) =>
            result.mode === row.value &&
            result.updatedBy === row.updatedBy &&
            result.updatedAt?.getTime() === row.updatedAt.getTime(),
        ),
      ).toBe(true);

      expect(await service.getStorageModeSetting()).toEqual({
        mode: row.value,
        configured: true,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
      });
      expect(await service.getStorageMode()).toBe(row.value);
    }
  });

  it('并发读取与更新期间始终观察到完整一致的设置状态，最终一致', async () => {
    const ossAdmin = await createUser(ctx.prisma, 'settings_admin_oss_read');
    const localAdmin = await createUser(ctx.prisma, 'settings_admin_local_read');

    const operations: Array<Promise<StorageModeSetting>> = [];
    for (let index = 0; index < 30; index += 1) {
      if (index % 3 === 0) {
        operations.push(service.getStorageModeSetting());
      } else {
        const useOss = index % 2 === 0;
        operations.push(
          service.updateStorageMode(useOss ? 'OSS' : 'LOCAL', useOss ? ossAdmin.id : localAdmin.id),
        );
      }
    }
    const results = await Promise.all(operations);
    expect(results).toHaveLength(30);

    for (const result of results) {
      if (!result.configured) {
        // 首次写入提交前可能读取到未配置状态
        expect(result).toEqual({
          mode: 'LOCAL',
          configured: false,
          updatedBy: null,
          updatedAt: null,
        });
        continue;
      }
      expect(isStorageMode(result.mode)).toBe(true);
      expect(result.updatedBy).toBe(result.mode === 'OSS' ? ossAdmin.id : localAdmin.id);
      expect(result.updatedAt).toBeInstanceOf(Date);
    }

    const row = await ctx.prisma.systemSetting.findUniqueOrThrow({
      where: { key: STORAGE_MODE_SETTING_KEY },
    });
    expect(isStorageMode(row.value)).toBe(true);
    expect(row.updatedBy).toBe(row.value === 'OSS' ? ossAdmin.id : localAdmin.id);
    expect(await service.getStorageModeSetting()).toEqual({
      mode: row.value,
      configured: true,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    });
  });
});

describe('SystemSettingsService（并发写入容错）', () => {
  function createPrismaError(
    code: string,
    meta?: Record<string, unknown>,
  ): Prisma.PrismaClientKnownRequestError {
    return new Prisma.PrismaClientKnownRequestError(`模拟 Prisma 错误 ${code}`, {
      code,
      clientVersion: 'test',
      meta,
    });
  }

  function createServiceWithStub(options: {
    transaction: jest.Mock;
    executeRaw?: jest.Mock;
    findUniqueOrThrow?: jest.Mock;
  }): {
    service: SystemSettingsService;
    transaction: jest.Mock;
    executeRaw: jest.Mock;
    findUniqueOrThrow: jest.Mock;
    logger: { info: jest.Mock; warn: jest.Mock };
  } {
    const executeRaw = options.executeRaw ?? jest.fn().mockResolvedValue(1);
    const findUniqueOrThrow = options.findUniqueOrThrow ?? jest.fn().mockResolvedValue(null);
    const logger = {
      setContext: jest.fn(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };
    const prisma = {
      $transaction: options.transaction,
      $executeRaw: executeRaw,
      systemSetting: { findUniqueOrThrow },
    };
    return {
      service: new SystemSettingsService(
        prisma as unknown as PrismaService,
        logger as unknown as PinoLogger,
      ),
      transaction: options.transaction,
      executeRaw,
      findUniqueOrThrow,
      logger,
    };
  }

  it('使用参数化原子 SQL 写入，并在同一事务内读取本次写入结果', async () => {
    const updatedAt = new Date('2026-12-24T00:00:00.000Z');
    const row = { value: 'OSS', updatedBy: 7n, updatedAt };
    const transaction = jest.fn().mockResolvedValue([1, row]);
    const { service, executeRaw, findUniqueOrThrow, logger } = createServiceWithStub({
      transaction,
    });

    const result = await service.updateStorageMode('OSS', 7n);

    expect(result).toEqual({ mode: 'OSS', configured: true, updatedBy: 7n, updatedAt });
    expect(transaction).toHaveBeenCalledTimes(1);
    const transactionArgs = (transaction.mock.calls as unknown[][])[0];
    expect(transactionArgs?.[0]).toHaveLength(2);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = executeRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join('?');
    expect(sql).toContain('INSERT INTO system_settings');
    expect(sql).toContain('ON DUPLICATE KEY UPDATE');
    expect(values).toEqual([
      STORAGE_MODE_SETTING_KEY,
      'OSS',
      7n,
      expect.any(Date),
      'OSS',
      7n,
      expect.any(Date),
    ]);
    expect(values[3]).toBe(values[6]);
    // 动态值全部通过模板参数绑定，不拼接到 SQL 文本中
    expect(strings.join('')).not.toContain('OSS');
    expect(strings.join('')).not.toContain(STORAGE_MODE_SETTING_KEY);
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { key: STORAGE_MODE_SETTING_KEY },
      select: { value: true, updatedBy: true, updatedAt: true },
    });
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('写入时 updated_by 外键冲突仍转换为登录失效异常', async () => {
    const transaction = jest.fn().mockRejectedValue(
      createPrismaError('P2010', {
        code: '1452',
        message: 'Cannot add or update a child row: a foreign key constraint fails',
      }),
    );
    const { service, logger } = createServiceWithStub({ transaction });

    const error = await service
      .updateStorageMode('OSS', 987654321n)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    expect((error as AppException).getStatus()).toBe(401);
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('其他数据库错误原样抛出，不误判为登录失效', async () => {
    const rawError = createPrismaError('P2010', { code: '1062', message: 'Duplicate entry' });
    const transaction = jest.fn().mockRejectedValue(rawError);
    const { service, logger } = createServiceWithStub({ transaction });

    await expect(service.updateStorageMode('OSS', 7n)).rejects.toBe(rawError);
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('非 Prisma 已知错误原样抛出', async () => {
    const failure = new Error('数据库连接中断');
    const transaction = jest.fn().mockRejectedValue(failure);
    const { service, logger } = createServiceWithStub({ transaction });

    await expect(service.updateStorageMode('OSS', 7n)).rejects.toBe(failure);
    expect(logger.info).not.toHaveBeenCalled();
  });
});
