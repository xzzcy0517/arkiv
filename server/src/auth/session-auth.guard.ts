import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { unauthenticated } from '../common/errors/app.exception';
import { bigIntToId } from '../common/bigint';
import { SESSION_COOKIE_NAME, AuthSessionService } from './auth-session.service';
import { toPublicUser } from './auth.types';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';

/**
 * 全局会话守卫：默认所有接口必须登录，@Public() 标记的接口跳过。
 * 读取 httpOnly Cookie -> 查库校验会话哈希、过期时间与用户启用状态。
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authSessions: AuthSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithId>();
    const cookies = (request as { cookies?: unknown }).cookies;
    const token =
      typeof cookies === 'object' && cookies !== null
        ? (cookies as Record<string, unknown>)[SESSION_COOKIE_NAME]
        : undefined;
    if (typeof token !== 'string' || token.length === 0 || token.length > 512) {
      throw unauthenticated('请先登录');
    }

    const resolved = await this.authSessions.resolveSession(token);
    if (!resolved) {
      throw unauthenticated('请先登录或登录已过期');
    }

    request.user = {
      ...toPublicUser(resolved.user),
      sessionId: bigIntToId(resolved.sessionId),
    };
    return true;
  }
}
