import { createHash } from 'node:crypto';
import request from 'supertest';
import { verifyPassword } from './password';
import { SESSION_COOKIE_NAME } from './auth-session.service';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { resetTestDatabase } from '../test-utils/database';

describe('首次初始化接口', () => {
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

  it('未初始化时 status 返回 false，且仅有子管理员时仍为 false', async () => {
    const before = await request(ctx.app.getHttpServer()).get('/api/setup/status');
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ initialized: false });

    await ctx.prisma.user.create({
      data: { username: 'sub_admin', passwordHash: 'x', role: 'SUB_ADMIN' },
    });
    const after = await request(ctx.app.getHttpServer()).get('/api/setup/status');
    expect(after.body).toEqual({ initialized: false });
  });

  it('首次初始化成功：创建超管、写入会话 Cookie、返回用户且不泄露密码', async () => {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/setup/init')
      .send({ username: '  Admin  ', password: '  Admin@123  ', displayName: ' 超级管理员 ' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      username: 'Admin',
      displayName: '超级管理员',
      role: 'SUPER_ADMIN',
    });
    const responseBody = res.body as Record<string, unknown>;
    expect(typeof responseBody.id).toBe('string');
    expect(Object.keys(responseBody).sort()).toEqual(['displayName', 'id', 'role', 'username']);
    expect(JSON.stringify(res.body)).not.toContain('Admin@123');

    const setCookie = res.headers['set-cookie'] as unknown as string[];
    const cookie = setCookie.find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
    expect(cookie).toBeDefined();
    if (!cookie) throw new Error('缺少 Set-Cookie');
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=60\d{4}/);
    expect(cookie).not.toMatch(/Secure/);

    const rawCookie = cookie ?? '';
    const token = decodeURIComponent(rawCookie.split(';')[0].split('=')[1]);
    expect(token.length).toBeGreaterThanOrEqual(40);

    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'Admin' } });
    expect(user.role).toBe('SUPER_ADMIN');
    expect(user.status).toBe('ACTIVE');
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.passwordHash).not.toContain('Admin@123');
    // 密码不被 trim：保留首尾空格的原文可通过校验，去空格版本不通过
    await expect(verifyPassword('  Admin@123  ', user.passwordHash)).resolves.toBe(true);
    await expect(verifyPassword('Admin@123', user.passwordHash)).resolves.toBe(false);

    const sessions = await ctx.prisma.authSession.findMany();
    expect(sessions).toHaveLength(1);
    const session = sessions[0];
    if (!session) throw new Error('未创建登录会话');
    expect(session.userId).toBe(user.id);
    expect(session.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    const days = (session.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    const status = await request(ctx.app.getHttpServer()).get('/api/setup/status');
    expect(status.body).toEqual({ initialized: true });
  });

  it('重复初始化返回 409 SETUP_ALREADY_DONE', async () => {
    const first = await request(ctx.app.getHttpServer())
      .post('/api/setup/init')
      .send({ username: 'admin', password: '123456' });
    expect(first.status).toBe(201);

    const second = await request(ctx.app.getHttpServer())
      .post('/api/setup/init')
      .send({ username: 'admin2', password: '123456' });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'SETUP_ALREADY_DONE' });
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('并发初始化只成功一个，其余返回 409', async () => {
    const requests = Array.from({ length: 5 }, (_, index) =>
      request(ctx.app.getHttpServer())
        .post('/api/setup/init')
        .send({ username: `admin_${index}`, password: '123456' }),
    );
    const responses = await Promise.all(requests);
    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    for (const response of responses.filter((item) => item.status === 409)) {
      expect(response.body).toMatchObject({ code: 'SETUP_ALREADY_DONE' });
    }
    expect(await ctx.prisma.user.count({ where: { role: 'SUPER_ADMIN' } })).toBe(1);
    expect(await ctx.prisma.authSession.count()).toBe(1);
  });

  it('非法参数返回中文校验错误并拒绝未知字段', async () => {
    const res = await request(ctx.app.getHttpServer())
      .post('/api/setup/init')
      .send({ username: 'ab', password: '123', displayName: 'x'.repeat(51), extra: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', message: '请求参数校验失败' });
    const body = res.body as { details?: Array<{ field: string; message: string }> };
    const details = body.details ?? [];
    expect(details.find((item) => item.field === 'username')?.message).toContain('3-32');
    expect(details.find((item) => item.field === 'password')?.message).toContain('6-128');
    expect(details.find((item) => item.field === 'displayName')?.message).toContain('50');
    expect(details.some((item) => item.field === 'extra')).toBe(true);
    expect(await ctx.prisma.user.count()).toBe(0);
  });
});
