import request from 'supertest';
import { hashPassword } from '../auth/password';
import { SESSION_COOKIE_NAME } from '../auth/auth-session.service';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { resetTestDatabase } from '../test-utils/database';

function cookieFrom(setCookie: string[] | undefined): string {
  const raw = (setCookie ?? []).find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) throw new Error('缺少会话 Cookie');
  return raw.split(';')[0] ?? '';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('子管理员账号管理接口', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
  });

  async function seedSuperAdmin(): Promise<{ id: bigint; cookie: string }> {
    const superAdmin = await ctx.prisma.user.create({
      data: {
        username: 'super_admin',
        displayName: '超级管理员',
        passwordHash: await hashPassword('SuperPass1'),
        role: 'SUPER_ADMIN',
      },
    });
    const login = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'super_admin', password: 'SuperPass1' });
    expect(login.status).toBe(200);
    return {
      id: superAdmin.id,
      cookie: cookieFrom(login.headers['set-cookie'] as unknown as string[]),
    };
  }

  async function loginAs(username: string, password: string): Promise<string> {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username, password });
    if (res.status !== 200) throw new Error(`登录失败：${res.status}`);
    return cookieFrom(res.headers['set-cookie'] as unknown as string[]);
  }

  async function createSubAdmin(
    superCookie: string,
    payload: { username: string; password?: string; displayName?: string },
  ): Promise<{ id: string; username: string }> {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/admins')
      .set('Cookie', superCookie)
      .send({ password: 'SubPass1', ...payload });
    if (res.status !== 201) throw new Error(`创建子管理员失败：${res.status}`);
    return res.body as { id: string; username: string };
  }

  it('未登录 401；子管理员访问全部管理接口 403', async () => {
    const superAdmin = await seedSuperAdmin();
    const sub = await createSubAdmin(superAdmin.cookie, { username: 'sub_auth' });
    const subCookie = await loginAs('sub_auth', 'SubPass1');

    const server = ctx.app.getHttpServer();
    const subId = sub.id;
    const cases = [
      {
        label: 'list',
        anon: request(server).get('/api/admins'),
        auth: request(server).get('/api/admins').set('Cookie', subCookie),
      },
      {
        label: 'create',
        anon: request(server).post('/api/admins').send({ username: 'x_sub', password: '123456' }),
        auth: request(server)
          .post('/api/admins')
          .set('Cookie', subCookie)
          .send({ username: 'x_sub', password: '123456' }),
      },
      {
        label: 'status',
        anon: request(server).patch(`/api/admins/${subId}/status`).send({ status: 'DISABLED' }),
        auth: request(server)
          .patch(`/api/admins/${subId}/status`)
          .set('Cookie', subCookie)
          .send({ status: 'DISABLED' }),
      },
      {
        label: 'reset',
        anon: request(server)
          .post(`/api/admins/${subId}/reset-password`)
          .send({ password: 'NewPass1' }),
        auth: request(server)
          .post(`/api/admins/${subId}/reset-password`)
          .set('Cookie', subCookie)
          .send({ password: 'NewPass1' }),
      },
      {
        label: 'delete',
        anon: request(server).delete(`/api/admins/${subId}`),
        auth: request(server).delete(`/api/admins/${subId}`).set('Cookie', subCookie),
      },
    ];

    for (const item of cases) {
      const anonymous = await item.anon;
      expect(anonymous.status).toBe(401);
      const forbidden = await item.auth;
      expect(forbidden.status).toBe(403);
      expect(forbidden.body).toEqual({
        code: 'FORBIDDEN',
        message: '没有权限执行此操作',
      });
    }
  });

  it('创建与列表：仅列子管理员、倒序、不返回密码哈希、重名 409（不区分大小写）', async () => {
    const superAdmin = await seedSuperAdmin();
    const empty = await request(ctx.app.getHttpServer())
      .get('/api/admins')
      .set('Cookie', superAdmin.cookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [] });

    const created = await request(ctx.app.getHttpServer())
      .post('/api/admins')
      .set('Cookie', superAdmin.cookie)
      .send({ username: '  Sub_One  ', password: 'SubPass1', displayName: ' 一号 ' });
    expect(created.status).toBe(201);
    const item = created.body as Record<string, unknown>;
    expect(item).toMatchObject({
      username: 'Sub_One',
      displayName: '一号',
      status: 'ACTIVE',
    });
    expect(typeof item.id).toBe('string');
    expect(typeof item.createdAt).toBe('string');
    expect(item.createdAt as string).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Object.keys(item).sort()).toEqual([
      'createdAt',
      'displayName',
      'id',
      'status',
      'username',
    ]);
    expect(JSON.stringify(created.body)).not.toContain('SubPass1');

    const dbUser = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'Sub_One' } });
    expect(dbUser.role).toBe('SUB_ADMIN');
    expect(dbUser.passwordHash.startsWith('$argon2id$')).toBe(true);
    await expect(loginAs('Sub_One', 'SubPass1')).resolves.toBeTruthy();

    await sleep(10);
    await createSubAdmin(superAdmin.cookie, { username: 'sub_two' });

    const duplicate = await request(ctx.app.getHttpServer())
      .post('/api/admins')
      .set('Cookie', superAdmin.cookie)
      .send({ username: 'sub_ONE', password: 'SubPass1' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({ code: 'CONFLICT', message: '用户名已存在' });
    expect(await ctx.prisma.user.count({ where: { role: 'SUB_ADMIN' } })).toBe(2);

    const list = await request(ctx.app.getHttpServer())
      .get('/api/admins')
      .set('Cookie', superAdmin.cookie);
    expect(list.status).toBe(200);
    const items = (list.body as { items: Array<Record<string, unknown>> }).items;
    expect(items.map((entry) => entry.username)).toEqual(['sub_two', 'Sub_One']);
    for (const entry of items) {
      expect(entry).not.toHaveProperty('passwordHash');
      expect(entry).not.toHaveProperty('role');
    }

    const invalid = await request(ctx.app.getHttpServer())
      .post('/api/admins')
      .set('Cookie', superAdmin.cookie)
      .send({ username: 'ab', password: '123', extra: true });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('启用/停用：停用后旧会话立即失效且无法登录，重新启用后可登录', async () => {
    const superAdmin = await seedSuperAdmin();
    const sub = await createSubAdmin(superAdmin.cookie, { username: 'toggle_user' });
    const subCookie = await loginAs('toggle_user', 'SubPass1');
    expect(await ctx.prisma.authSession.count({ where: { userId: BigInt(sub.id) } })).toBe(1);

    const disable = await request(ctx.app.getHttpServer())
      .patch(`/api/admins/${sub.id}/status`)
      .set('Cookie', superAdmin.cookie)
      .send({ status: 'DISABLED' });
    expect(disable.status).toBe(200);
    expect(disable.body).toMatchObject({ id: sub.id, status: 'DISABLED' });

    expect(
      (await request(ctx.app.getHttpServer()).get('/api/auth/me').set('Cookie', subCookie)).status,
    ).toBe(401);
    expect(await ctx.prisma.authSession.count({ where: { userId: BigInt(sub.id) } })).toBe(0);
    const disabledLogin = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'toggle_user', password: 'SubPass1' });
    expect(disabledLogin.status).toBe(401);
    expect(disabledLogin.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });

    const enable = await request(ctx.app.getHttpServer())
      .patch(`/api/admins/${sub.id}/status`)
      .set('Cookie', superAdmin.cookie)
      .send({ status: 'ACTIVE' });
    expect(enable.status).toBe(200);
    expect(enable.body).toMatchObject({ id: sub.id, status: 'ACTIVE' });
    await expect(loginAs('toggle_user', 'SubPass1')).resolves.toBeTruthy();

    const invalidStatus = await request(ctx.app.getHttpServer())
      .patch(`/api/admins/${sub.id}/status`)
      .set('Cookie', superAdmin.cookie)
      .send({ status: 'UNKNOWN' });
    expect(invalidStatus.status).toBe(400);
    expect(invalidStatus.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('不可操作超级管理员；不存在的 ID 返回 404', async () => {
    const superAdmin = await seedSuperAdmin();
    const sub = await createSubAdmin(superAdmin.cookie, { username: 'normal_sub' });

    const patchSuper = await request(ctx.app.getHttpServer())
      .patch(`/api/admins/${superAdmin.id.toString()}/status`)
      .set('Cookie', superAdmin.cookie)
      .send({ status: 'DISABLED' });
    expect(patchSuper.status).toBe(403);
    expect(patchSuper.body).toMatchObject({ code: 'FORBIDDEN' });

    const resetSuper = await request(ctx.app.getHttpServer())
      .post(`/api/admins/${superAdmin.id.toString()}/reset-password`)
      .set('Cookie', superAdmin.cookie)
      .send({ password: 'NewPass1' });
    expect(resetSuper.status).toBe(403);

    const deleteSuper = await request(ctx.app.getHttpServer())
      .delete(`/api/admins/${superAdmin.id.toString()}`)
      .set('Cookie', superAdmin.cookie);
    expect(deleteSuper.status).toBe(403);

    const missing = '999999';
    expect(
      (
        await request(ctx.app.getHttpServer())
          .patch(`/api/admins/${missing}/status`)
          .set('Cookie', superAdmin.cookie)
          .send({ status: 'DISABLED' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .post(`/api/admins/${missing}/reset-password`)
          .set('Cookie', superAdmin.cookie)
          .send({ password: 'NewPass1' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .delete(`/api/admins/${missing}`)
          .set('Cookie', superAdmin.cookie)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .delete('/api/admins/abc')
          .set('Cookie', superAdmin.cookie)
      ).status,
    ).toBe(404);

    // 确认超管账号仍可登录且未被停用
    await expect(
      request(ctx.app.getHttpServer())
        .post('/api/auth/login')
        .send({ username: 'super_admin', password: 'SuperPass1' }),
    ).resolves.toMatchObject({ status: 200 });
    expect(sub.id).toBeTruthy();
  });

  it('重置密码：旧会话失效、旧密码不可登录、新密码可登录', async () => {
    const superAdmin = await seedSuperAdmin();
    const sub = await createSubAdmin(superAdmin.cookie, { username: 'reset_user' });
    const oldCookie = await loginAs('reset_user', 'SubPass1');

    const invalid = await request(ctx.app.getHttpServer())
      .post(`/api/admins/${sub.id}/reset-password`)
      .set('Cookie', superAdmin.cookie)
      .send({ password: '123' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const reset = await request(ctx.app.getHttpServer())
      .post(`/api/admins/${sub.id}/reset-password`)
      .set('Cookie', superAdmin.cookie)
      .send({ password: 'NewSubPass2' });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ success: true });

    expect(
      (await request(ctx.app.getHttpServer()).get('/api/auth/me').set('Cookie', oldCookie)).status,
    ).toBe(401);
    expect(
      (
        await request(ctx.app.getHttpServer())
          .post('/api/auth/login')
          .send({ username: 'reset_user', password: 'SubPass1' })
      ).status,
    ).toBe(401);
    await expect(loginAs('reset_user', 'NewSubPass2')).resolves.toBeTruthy();
  });

  it('删除子管理员：会话清除，历史文件保留上传人用户名快照且 uploader_id 置空', async () => {
    const superAdmin = await seedSuperAdmin();
    const sub = await createSubAdmin(superAdmin.cookie, { username: 'will_delete' });
    await loginAs('will_delete', 'SubPass1');
    const file = await ctx.prisma.file.create({
      data: {
        originalName: '历史文件.pdf',
        storageKey: `files/ab/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}.pdf`,
        extension: 'pdf',
        category: 'PDF',
        mimeType: 'application/pdf',
        size: 123n,
        uploaderId: BigInt(sub.id),
        uploaderUsername: 'will_delete',
      },
    });

    const removed = await request(ctx.app.getHttpServer())
      .delete(`/api/admins/${sub.id}`)
      .set('Cookie', superAdmin.cookie);
    expect(removed.status).toBe(204);
    expect(await ctx.prisma.user.findUnique({ where: { id: BigInt(sub.id) } })).toBeNull();
    expect(await ctx.prisma.authSession.count({ where: { userId: BigInt(sub.id) } })).toBe(0);

    const remainingFile = await ctx.prisma.file.findUniqueOrThrow({ where: { id: file.id } });
    expect(remainingFile.uploaderId).toBeNull();
    expect(remainingFile.uploaderUsername).toBe('will_delete');
    expect(remainingFile.originalName).toBe('历史文件.pdf');

    const missing = await request(ctx.app.getHttpServer())
      .delete(`/api/admins/${sub.id}`)
      .set('Cookie', superAdmin.cookie);
    expect(missing.status).toBe(404);
  });
});
