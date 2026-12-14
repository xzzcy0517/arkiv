import { Response } from 'express';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthSessionService, SESSION_COOKIE_NAME } from './auth-session.service';

describe('登录 Cookie 安全属性', () => {
  const prisma = {
    authSession: { create: jest.fn() },
  } as unknown as PrismaService;

  function createService(cookieSecure: boolean): AuthSessionService {
    const config = {
      authSessionTtlDays: 7,
      cookieSecure,
    } as AppConfigService;
    return new AuthSessionService(prisma, config);
  }

  it('本地默认 Cookie：httpOnly、SameSite=Lax、Path=/、非 Secure', () => {
    const service = createService(false);
    const cookie = jest.fn();
    const res = { cookie } as unknown as Response;
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    service.setSessionCookie(res, 'token-value', expiresAt);
    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'token-value',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
        maxAge: expect.any(Number) as number,
      }),
    );
  });

  it('COOKIE_SECURE=true 时 Cookie 带 Secure；清除 Cookie 使用相同安全属性', () => {
    const service = createService(true);
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    const res = { cookie, clearCookie } as unknown as Response;
    service.setSessionCookie(res, 'token-value', new Date(Date.now() + 1000));
    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'token-value',
      expect.objectContaining({ secure: true, httpOnly: true, sameSite: 'lax', path: '/' }),
    );
    service.clearSessionCookie(res);
    expect(clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({ secure: true, httpOnly: true, sameSite: 'lax', path: '/' }),
    );
  });
});
