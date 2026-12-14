import { createHash } from 'node:crypto';
import request from 'supertest';
import { verifyPassword } from './password';
import { hashPassword } from './password';
import { SESSION_COOKIE_NAME } from './auth-session.service';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { resetTestDatabase } from '../test-utils/database';

function extractCookie(setCookie: string[] | undefined): string {
  const cookie = (setCookie ?? []).find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!cookie) throw new Error('缺少会话 Cookie');
  return cookie;
}

function cookieHeader(setCookie: string[] | undefined): string {
  const raw = extractCookie(setCookie);
  return raw.split(';')[0] ?? '';
}

function tokenFromCookieHeader(cookie: string): string {
  const value = cookie.split('=').slice(1).join('=');
  return decodeURIComponent(value);
}

describe('认证接口：登录 / 退出 / 当前用户 / 修改密码', () => {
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

  async function seedUser(options?: {
    username?: string;
    password?: string;
    role?: 'SUPER_ADMIN' | 'SUB_ADMIN';
    status?: 'ACTIVE' | 'DISABLED';
    displayName?: string | null;
  }) {
    return ctx.prisma.user.create({
      data: {
        username: options?.username ?? 'admin',
        displayName: options?.displayName ?? '管理员',
        passwordHash: await hashPassword(options?.password ?? 'OldPass1'),
        role: options?.role ?? 'SUPER_ADMIN',
        status: options?.status ?? 'ACTIVE',
      },
    });
  }

  it('登录失败统一返回 401 INVALID_CREDENTIALS（不存在/密码错/停用）', async () => {
    await seedUser({ username: 'active_user' });
    await seedUser({ username: 'disabled_user', status: 'DISABLED' });

    const notExist = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'whatever1' });
    const wrongPassword = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'active_user', password: 'wrong-pass' });
    const disabled = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'disabled_user', password: 'OldPass1' });

    for (const res of [notExist, wrongPassword, disabled]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        code: 'INVALID_CREDENTIALS',
        message: '用户名或密码错误',
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('登录成功：大小写不敏感与用户名 trim、设置 Cookie、返回用户信息', async () => {
    const user = await seedUser({ username: 'AdminUser', password: ' Pass123 ' });
    const res = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: '  adminuser  ', password: ' Pass123 ' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: user.id.toString(),
      username: 'AdminUser',
      displayName: '管理员',
      role: 'SUPER_ADMIN',
    });
    expect(JSON.stringify(res.body)).not.toContain('Pass123');

    const rawCookie = extractCookie(res.headers['set-cookie'] as unknown as string[]);
    expect(rawCookie).toMatch(/HttpOnly/);
    expect(rawCookie).toMatch(/SameSite=Lax/);
    expect(rawCookie).toMatch(/Path=\//);
    expect(rawCookie).toMatch(/Max-Age=60\d{4}/);
    const token = tokenFromCookieHeader(
      cookieHeader(res.headers['set-cookie'] as unknown as string[]),
    );
    const sessions = await ctx.prisma.authSession.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));

    const me = await request(ctx.app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookieHeader(res.headers['set-cookie'] as unknown as string[]));
    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      id: user.id.toString(),
      username: 'AdminUser',
      displayName: '管理员',
      role: 'SUPER_ADMIN',
    });
    expect(Object.keys(me.body as object).sort()).toEqual([
      'displayName',
      'id',
      'role',
      'username',
    ]);
  });

  it('未登录访问 /api/auth/me 返回 401', async () => {
    const res = await request(ctx.app.getHttpServer()).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('退出登录：删除会话、清除 Cookie、重复退出幂等', async () => {
    await seedUser();
    const login = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'OldPass1' });
    const cookie = cookieHeader(login.headers['set-cookie'] as unknown as string[]);

    const logout = await request(ctx.app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', cookie);
    expect(logout.status).toBe(204);
    const cleared = extractCookie(logout.headers['set-cookie'] as unknown as string[]);
    expect(cleared).toMatch(/^arkiv_session=;/);
    expect(cleared).toMatch(/Expires=/);
    expect(await ctx.prisma.authSession.count()).toBe(0);

    const meAfter = await request(ctx.app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookie);
    expect(meAfter.status).toBe(401);

    const logoutAgain = await request(ctx.app.getHttpServer()).post('/api/auth/logout');
    expect(logoutAgain.status).toBe(204);
    const logoutInvalid = await request(ctx.app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-token`);
    expect(logoutInvalid.status).toBe(204);
  });

  it('修改密码：校验原密码、保留当前会话、其他端失效、新旧密码可登录性', async () => {
    await seedUser({ username: 'admin', password: 'OldPass1' });
    const login1 = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'OldPass1' });
    const login2 = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'OldPass1' });
    const cookie1 = cookieHeader(login1.headers['set-cookie'] as unknown as string[]);
    const cookie2 = cookieHeader(login2.headers['set-cookie'] as unknown as string[]);
    expect(await ctx.prisma.authSession.count()).toBe(2);

    const wrongOld = await request(ctx.app.getHttpServer())
      .put('/api/auth/password')
      .set('Cookie', cookie1)
      .send({ oldPassword: 'WrongOld1', newPassword: 'NewPass2' });
    expect(wrongOld.status).toBe(400);
    expect(wrongOld.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: '原密码不正确',
    });
    const wrongBody = wrongOld.body as { details?: Array<{ field: string }> };
    expect(wrongBody.details?.[0]?.field).toBe('oldPassword');
    expect(await ctx.prisma.authSession.count()).toBe(2);

    const invalidNew = await request(ctx.app.getHttpServer())
      .put('/api/auth/password')
      .set('Cookie', cookie1)
      .send({ oldPassword: 'OldPass1', newPassword: '123' });
    expect(invalidNew.status).toBe(400);
    expect(invalidNew.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    const invalidBody = invalidNew.body as { details?: Array<{ field: string; message: string }> };
    expect(invalidBody.details?.find((item) => item.field === 'newPassword')?.message).toContain(
      '6-128',
    );

    const success = await request(ctx.app.getHttpServer())
      .put('/api/auth/password')
      .set('Cookie', cookie1)
      .send({ oldPassword: 'OldPass1', newPassword: ' NewPass2 ' });
    expect(success.status).toBe(200);
    expect(success.body).toEqual({ success: true });
    expect(JSON.stringify(success.body)).not.toContain('NewPass2');
    expect(JSON.stringify(success.body)).not.toContain('OldPass1');

    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    await expect(verifyPassword(' NewPass2 ', user.passwordHash)).resolves.toBe(true);
    await expect(verifyPassword('NewPass2', user.passwordHash)).resolves.toBe(false);

    const me1 = await request(ctx.app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie1);
    expect(me1.status).toBe(200);
    const me2 = await request(ctx.app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie2);
    expect(me2.status).toBe(401);
    expect(await ctx.prisma.authSession.count()).toBe(1);

    const oldLogin = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'OldPass1' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: ' NewPass2 ' });
    expect(newLogin.status).toBe(200);
    expect(await ctx.prisma.authSession.count()).toBe(2);
  });

  it('登录参数缺失返回中文校验错误', async () => {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: '   ', password: '' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    const body = res.body as { details?: Array<{ field: string; message: string }> };
    expect(body.details?.some((item) => item.field === 'username')).toBe(true);
    expect(body.details?.some((item) => item.field === 'password')).toBe(true);
    expect(body.details?.every((item) => /[\u4e00-\u9fff]/.test(item.message))).toBe(true);
  });
});
