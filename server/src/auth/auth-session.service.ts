import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Response } from 'express';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';

export const SESSION_COOKIE_NAME = 'arkiv_session';
const TOKEN_BYTES = 32;

/** 会话令牌在数据库只存 SHA-256 哈希。 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  sessionId: bigint;
}

@Injectable()
export class AuthSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  /** 创建登录会话：生成 32 字节随机令牌（base64url），数据库仅保存 SHA-256 哈希。 */
  async createSession(userId: bigint): Promise<CreatedSession> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + this.config.authSessionTtlDays * 24 * 60 * 60 * 1000);
    const session = await this.prisma.authSession.create({
      data: { userId, tokenHash, expiresAt },
    });
    return { token, expiresAt, sessionId: session.id };
  }

  /** 写入 httpOnly Cookie；maxAge 与会话 expires_at 保持一致。 */
  setSessionCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      path: '/',
      maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
    });
  }

  /** 清除登录 Cookie。 */
  clearSessionCookie(res: Response): void {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      path: '/',
    });
  }
}
