import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { parseBigIntId } from '../common/bigint';
import { unauthenticated } from '../common/errors/app.exception';
import { AuthSessionService, SESSION_COOKIE_NAME } from './auth-session.service';
import { AuthService } from './auth.service';
import { AuthenticatedUser, PublicUser } from './auth.types';
import { ChangePasswordDto } from './change-password.dto';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { LoginDto } from './login.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authSessions: AuthSessionService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const result = await this.authService.login(dto);
    this.authSessions.setSessionCookie(res, result.session.token, result.session.expiresAt);
    return result.user;
  }

  /**
   * 退出登录：幂等（无 Cookie/会话已失效也返回成功），删除当前会话并清除 Cookie。
   */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const cookies = (req as Request & { cookies?: unknown }).cookies;
    const token =
      typeof cookies === 'object' && cookies !== null
        ? (cookies as Record<string, unknown>)[SESSION_COOKIE_NAME]
        : undefined;
    if (typeof token === 'string' && token.length > 0 && token.length <= 512) {
      await this.authSessions.deleteSessionByToken(token);
    }
    this.authSessions.clearSessionCookie(res);
  }

  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): PublicUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    };
  }

  @Put('password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<{ success: boolean }> {
    const userId = parseBigIntId(user.id);
    const sessionId = parseBigIntId(user.sessionId);
    if (!userId || !sessionId) {
      throw unauthenticated('请先登录或登录已过期');
    }
    await this.authService.changePassword(userId, sessionId, dto);
    return { success: true };
  }
}
