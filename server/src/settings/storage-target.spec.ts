import type { NestExpressApplication } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import request from 'supertest';
import { SESSION_COOKIE_NAME } from '../auth/auth-session.service';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { STORAGE_MODE_SETTING_KEY } from './system-settings.service';

interface StorageTargetBody {
  mode: string;
}

describe('GET /api/storage/target（当前上传目标只读接口）', () => {
  let ctx: TestAppContext;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let superId: bigint;
  let superCookie: string;
  let subCookie: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);

    const superAdmin = await createTestUser(ctx.prisma, {
      username: 'super_admin',
      password: 'SuperPass1',
      role: UserRole.SUPER_ADMIN,
      displayName: '超级管理员',
    });
    superId = superAdmin.id;
    await createTestUser(ctx.prisma, {
      username: 'sub_admin',
      password: 'SubPass1',
      role: UserRole.SUB_ADMIN,
      displayName: '子管理员',
    });

    superCookie = await loginTestUser(app, 'super_admin', 'SuperPass1');
    subCookie = await loginTestUser(app, 'sub_admin', 'SubPass1');
  });

  it('未登录或无效会话返回 401，不返回 mode 字段', async () => {
    const anonymous = await request(server).get('/api/storage/target');
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers['cache-control']).toBe('no-store');
    expect(anonymous.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });
    expect(anonymous.body).not.toHaveProperty('mode');

    const invalidCookie = await request(server)
      .get('/api/storage/target')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-session-token`);
    expect(invalidCookie.status).toBe(401);
    expect(invalidCookie.headers['cache-control']).toBe('no-store');
    expect(invalidCookie.body).toEqual({
      code: 'UNAUTHENTICATED',
      message: '请先登录或登录已过期',
    });
    expect(invalidCookie.body).not.toHaveProperty('mode');
  });

  it('超级管理员与子管理员均可读取当前模式，响应仅包含 mode 字段', async () => {
    const superRes = await request(server).get('/api/storage/target').set('Cookie', superCookie);
    expect(superRes.status).toBe(200);
    expect(superRes.headers['cache-control']).toBe('no-store');
    expect(superRes.headers['content-type']).toMatch(/^application\/json/);
    expect(superRes.body).toEqual({ mode: 'LOCAL' });
    expect(Object.keys(superRes.body as StorageTargetBody)).toEqual(['mode']);

    const subRes = await request(server).get('/api/storage/target').set('Cookie', subCookie);
    expect(subRes.status).toBe(200);
    expect(subRes.headers['cache-control']).toBe('no-store');
    expect(subRes.body).toEqual({ mode: 'LOCAL' });
    expect(Object.keys(subRes.body as StorageTargetBody)).toEqual(['mode']);

    // 只读接口不创建/修改 system_settings 记录，也不返回任何配置细节
    expect(await ctx.prisma.systemSetting.count()).toBe(0);
  });

  it('切换存储模式后立即返回新值（无缓存直读最新设置）', async () => {
    const initial = await request(server).get('/api/storage/target').set('Cookie', superCookie);
    expect(initial.body).toEqual({ mode: 'LOCAL' });

    // 直接更新数据库为 OSS（模拟已切换到 OSS）；无需触发 OSS 网络校验，证明接口读取最新值
    await ctx.prisma.systemSetting.upsert({
      where: { key: STORAGE_MODE_SETTING_KEY },
      create: {
        key: STORAGE_MODE_SETTING_KEY,
        value: 'OSS',
        updatedBy: superId,
      },
      update: {
        value: 'OSS',
        updatedBy: superId,
      },
    });

    const ossSuper = await request(server).get('/api/storage/target').set('Cookie', superCookie);
    expect(ossSuper.status).toBe(200);
    expect(ossSuper.headers['cache-control']).toBe('no-store');
    expect(ossSuper.body).toEqual({ mode: 'OSS' });
    expect(Object.keys(ossSuper.body as StorageTargetBody)).toEqual(['mode']);

    const ossSub = await request(server).get('/api/storage/target').set('Cookie', subCookie);
    expect(ossSub.status).toBe(200);
    expect(ossSub.body).toEqual({ mode: 'OSS' });
    expect(Object.keys(ossSub.body as StorageTargetBody)).toEqual(['mode']);

    // 通过超级管理员切换接口切回 LOCAL（切 LOCAL 不依赖 OSS 配置），随后只读接口立即返回 LOCAL
    const switchBack = await request(server)
      .put('/api/settings/storage')
      .set('Cookie', superCookie)
      .send({ mode: 'LOCAL' });
    expect(switchBack.status).toBe(200);
    expect(switchBack.body).toMatchObject({ mode: 'LOCAL', ready: true });

    const localSuper = await request(server).get('/api/storage/target').set('Cookie', superCookie);
    expect(localSuper.status).toBe(200);
    expect(localSuper.body).toEqual({ mode: 'LOCAL' });

    const localSub = await request(server).get('/api/storage/target').set('Cookie', subCookie);
    expect(localSub.status).toBe(200);
    expect(localSub.body).toEqual({ mode: 'LOCAL' });
  });

  it('数据库中的 mode 值非法时保守返回 LOCAL，且不泄露原始值', async () => {
    const invalidMarker = 'invalid-storage-mode-secret-marker';
    await ctx.prisma.systemSetting.create({
      data: {
        key: STORAGE_MODE_SETTING_KEY,
        value: invalidMarker,
        updatedBy: superId,
      },
    });

    const res = await request(server).get('/api/storage/target').set('Cookie', superCookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ mode: 'LOCAL' });
    expect(Object.keys(res.body as StorageTargetBody)).toEqual(['mode']);
    expect(JSON.stringify(res.body)).not.toContain(invalidMarker);
  });
});
