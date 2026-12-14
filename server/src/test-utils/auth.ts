import { UserRole, UserStatus } from '@prisma/client';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { hashPassword } from '../auth/password';
import { SESSION_COOKIE_NAME } from '../auth/auth-session.service';
import { PrismaService } from '../prisma/prisma.service';

export function extractSessionCookie(setCookie: string[] | undefined): string {
  const raw = (setCookie ?? []).find((item) => item.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!raw) {
    throw new Error('响应缺少会话 Cookie');
  }
  return raw.split(';')[0] ?? '';
}

export async function createTestUser(
  prisma: PrismaService,
  options: {
    username: string;
    password?: string;
    role?: UserRole;
    status?: UserStatus;
    displayName?: string | null;
  },
): Promise<{ id: bigint; username: string; password: string }> {
  const password = options.password ?? 'TestPass1';
  const user = await prisma.user.create({
    data: {
      username: options.username,
      displayName: options.displayName ?? null,
      passwordHash: await hashPassword(password),
      role: options.role ?? UserRole.SUB_ADMIN,
      status: options.status ?? UserStatus.ACTIVE,
    },
  });
  return { id: user.id, username: user.username, password };
}

export async function loginTestUser(
  app: NestExpressApplication,
  username: string,
  password: string,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ username, password });
  if (res.status !== 200) {
    throw new Error(`测试用户登录失败：${res.status} ${JSON.stringify(res.body)}`);
  }
  return extractSessionCookie(res.headers['set-cookie'] as unknown as string[]);
}
