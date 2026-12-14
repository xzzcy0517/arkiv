import { randomBytes } from 'node:crypto';
import { Controller, Get, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { UserStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { PrismaService } from '../prisma/prisma.service';
import { resetTestDatabase } from '../test-utils/database';
import { AuthSessionService, hashSessionToken, SESSION_COOKIE_NAME } from './auth-session.service';
import { Roles } from './decorators/roles.decorator';

@Controller('debug')
class DebugController {
  @Get('protected')
  protectedRoute(@Req() req: RequestWithId): { user: RequestWithId['user'] } {
    return { user: req.user };
  }

  @Get('super')
  @Roles('SUPER_ADMIN')
  superOnly(): { ok: boolean } {
    return { ok: true };
  }

  @Get('sub')
  @Roles('SUB_ADMIN')
  subOnly(): { ok: boolean } {
    return { ok: true };
  }
}

describe('登录会话与鉴权守卫', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let authSessions: AuthSessionService;

  const createUser = async (
    username: string,
    role: 'SUPER_ADMIN' | 'SUB_ADMIN',
    status: UserStatus = 'ACTIVE',
  ) =>
    prisma.user.create({
      data: { username, passwordHash: 'hash', role, status },
    });

  const createToken = async (userId: bigint, expiresAt?: Date): Promise<string> => {
    const token = randomBytes(32).toString('base64url');
    await prisma.authSession.create({
      data: {
        userId,
        tokenHash: hashSessionToken(token),
        expiresAt: expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return token;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [DebugController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
    prisma = app.get(PrismaService);
    authSessions = app.get(AuthSessionService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  it('未登录或无效 Cookie 访问受保护接口返回 401 UNAUTHENTICATED', async () => {
    const anonymous = await request(app.getHttpServer()).get('/api/debug/protected');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({ code: 'UNAUTHENTICATED', message: '请先登录' });

    const invalid = await request(app.getHttpServer())
      .get('/api/debug/protected')
      .set('Cookie', `${SESSION_COOKIE_NAME}=not-a-valid-token`);
    expect(invalid.status).toBe(401);
    expect(invalid.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('公开接口无需登录即可访问', async () => {
    expect((await request(app.getHttpServer()).get('/api/health')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/config/public')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/setup/status')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api')).status).toBe(200);
  });

  it('有效会话挂载 req.user 且不返回密码哈希', async () => {
    const user = await createUser('super_admin', 'SUPER_ADMIN');
    const token = await createToken(user.id);
    const res = await request(app.getHttpServer())
      .get('/api/debug/protected')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
    expect(res.status).toBe(200);
    const body = res.body as { user: Record<string, unknown> };
    expect(body.user).toMatchObject({
      id: user.id.toString(),
      username: 'super_admin',
      displayName: null,
      role: 'SUPER_ADMIN',
    });
    expect(typeof body.user.sessionId).toBe('string');
    expect(JSON.stringify(body)).not.toContain('hash');
  });

  it('过期会话返回 401 并清理过期记录', async () => {
    const user = await createUser('expired_user', 'SUB_ADMIN');
    const token = await createToken(user.id, new Date(Date.now() - 1000));
    const res = await request(app.getHttpServer())
      .get('/api/debug/protected')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
    expect(res.status).toBe(401);
    expect(await prisma.authSession.count()).toBe(0);
  });

  it('停用或删除用户后旧 Cookie 立即失效', async () => {
    const user = await createUser('disabled_user', 'SUB_ADMIN');
    const token = await createToken(user.id);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
    const disabled = await request(app.getHttpServer())
      .get('/api/debug/protected')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
    expect(disabled.status).toBe(401);

    await prisma.user.update({ where: { id: user.id }, data: { status: 'ACTIVE' } });
    await prisma.user.delete({ where: { id: user.id } });
    const deleted = await request(app.getHttpServer())
      .get('/api/debug/protected')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
    expect(deleted.status).toBe(401);
    expect(await prisma.authSession.count()).toBe(0);
  });

  it('角色守卫：子管理员访问超管接口返回 403，超管接口放行', async () => {
    const superAdmin = await createUser('super_role', 'SUPER_ADMIN');
    const subAdmin = await createUser('sub_role', 'SUB_ADMIN');
    const superToken = await createToken(superAdmin.id);
    const subToken = await createToken(subAdmin.id);

    const superOk = await request(app.getHttpServer())
      .get('/api/debug/super')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${superToken}`);
    expect(superOk.status).toBe(200);

    const subForbidden = await request(app.getHttpServer())
      .get('/api/debug/super')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${subToken}`);
    expect(subForbidden.status).toBe(403);
    expect(subForbidden.body).toEqual({
      code: 'FORBIDDEN',
      message: '没有权限执行此操作',
    });

    const subOk = await request(app.getHttpServer())
      .get('/api/debug/sub')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${subToken}`);
    expect(subOk.status).toBe(200);

    const superForbidden = await request(app.getHttpServer())
      .get('/api/debug/sub')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${superToken}`);
    expect(superForbidden.status).toBe(403);
  });

  it('会话失效辅助方法：保留当前会话与删除全部会话', async () => {
    const user = await createUser('multi_session', 'SUB_ADMIN');
    const token1 = await createToken(user.id);
    const token2 = await createToken(user.id);
    const token3 = await createToken(user.id);
    const sessions = await prisma.authSession.findMany({ where: { userId: user.id } });
    const sessionOfToken1 = sessions.find((item) => item.tokenHash === hashSessionToken(token1));
    if (!sessionOfToken1) throw new Error('未找到会话');
    await authSessions.deleteOtherSessions(user.id, sessionOfToken1.id);
    const remaining = await prisma.authSession.findMany({ where: { userId: user.id } });
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.tokenHash).toBe(hashSessionToken(token1));
    expect(remaining[0]?.tokenHash).not.toBe(hashSessionToken(token2));
    expect(remaining[0]?.tokenHash).not.toBe(hashSessionToken(token3));

    await authSessions.deleteAllSessions(user.id);
    expect(await prisma.authSession.count({ where: { userId: user.id } })).toBe(0);
  });
});
