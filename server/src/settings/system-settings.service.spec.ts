import { randomUUID } from 'node:crypto';
import { UserRole } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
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

  it('并发更新保持单行且 value 与 updated_by 对应同一次写入', async () => {
    const ossAdmin = await createUser(ctx.prisma, 'settings_admin_oss');
    const localAdmin = await createUser(ctx.prisma, 'settings_admin_local');

    const updates: Array<Promise<StorageModeSetting>> = [];
    for (let index = 0; index < 20; index += 1) {
      updates.push(
        index % 2 === 0
          ? service.updateStorageMode('OSS', ossAdmin.id)
          : service.updateStorageMode('LOCAL', localAdmin.id),
      );
    }
    const results = await Promise.all(updates);
    expect(results).toHaveLength(20);

    const rows = await ctx.prisma.systemSetting.findMany();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(isStorageMode(row.value)).toBe(true);
    if (row.value === 'OSS') {
      expect(row.updatedBy).toBe(ossAdmin.id);
    } else {
      expect(row.updatedBy).toBe(localAdmin.id);
    }
    expect(await service.getStorageModeSetting()).toEqual({
      mode: row.value,
      configured: true,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    });
  });
});
