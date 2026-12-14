import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Response } from 'express';
import { UserRole } from '@prisma/client';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';

export const SESSION_COOKIE_NAME = 'arkiv_session';
const TOKEN_BYTES = 32;

/** 会话令牌在数据库只存 SHA-256 哈希。 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface ResolvedSession {
  sessionId: bigint;
  user: {
    id: bigint;
    username: string;
    displayName: string | null;
    role: UserRole;
  };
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

  /**
   * 解析会话令牌：校验哈希、过期时间与用户状态。
   * 过期会话顺手删除；用户不存在/被停用/会话不存在均返回 null。
   */
  async resolveSession(token: string): Promise<ResolvedSession | null> {
    const tokenHash = hashSessionToken(token);
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!session) {
      return null;
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.authSession.deleteMany({ where: { id: session.id } }).catch(() => 0);
      return null;
    }
    if (session.user.status !== 'ACTIVE') {
      return null;
    }
    return {
      sessionId: session.id,
      user: {
        id: session.user.id,
        username: session.user.username,
        displayName: session.user.displayName,
        role: session.user.role,
      },
    };
  }

  /** 根据令牌删除会话（退出登录），幂等。 */
  async deleteSessionByToken(token: string): Promise<void> {
    const tokenHash = hashSessionToken(token);
    await this.prisma.authSession.deleteMany({ where: { tokenHash } });
  }

  /** 根据会话 ID 删除会话。 */
  async deleteSessionById(sessionId: bigint): Promise<void> {
    await this.prisma.authSession.deleteMany({ where: { id: sessionId } });
  }

  /** 删除某用户除指定会话外的其他会话（修改密码时保留当前会话）。 */
  async deleteOtherSessions(userId: bigint, keepSessionId: bigint): Promise<void> {
    await this.prisma.authSession.deleteMany({
      where: { userId, id: { not: keepSessionId } },
    });
  }

  /** 删除某用户全部会话（停用/重置密码/删除账号/修改密码场景）。 */
  async deleteAllSessions(userId: bigint): Promise<void> {
    await this.prisma.authSession.deleteMany({ where: { userId } });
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
