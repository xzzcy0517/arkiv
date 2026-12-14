import { Injectable } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { AppException, unauthenticated } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { AuthSessionService, CreatedSession } from './auth-session.service';
import { PublicUser, toPublicUser } from './auth.types';
import { ChangePasswordDto } from './change-password.dto';
import { LoginDto } from './login.dto';
import { hashPassword, verifyPassword, verifyPasswordOrDummy } from './password';
import { normalizeUsername } from './user-rules';

function invalidCredentials(): AppException {
  return new AppException(ErrorCode.INVALID_CREDENTIALS, '用户名或密码错误', 401);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authSessions: AuthSessionService,
  ) {}

  /**
   * 用户名 + 密码登录。
   * 用户不存在/被停用/密码错误统一返回 401 INVALID_CREDENTIALS；
   * 用户不存在时仍执行一次占位哈希校验，缓解时序枚举。
   */
  async login(dto: LoginDto): Promise<{ user: PublicUser; session: CreatedSession }> {
    const username = normalizeUsername(dto.username);
    const user = await this.prisma.user.findUnique({ where: { username } });

    if (!user) {
      await verifyPasswordOrDummy(dto.password, null);
      throw invalidCredentials();
    }

    const passwordValid = await verifyPasswordOrDummy(dto.password, user.passwordHash);
    if (!passwordValid || user.status !== UserStatus.ACTIVE) {
      throw invalidCredentials();
    }

    // 顺手清理该用户已过期的会话
    await this.prisma.authSession.deleteMany({
      where: { userId: user.id, expiresAt: { lte: new Date() } },
    });

    const session = await this.authSessions.createSession(user.id);
    return { user: toPublicUser(user), session };
  }

  /** 修改本人密码：校验原密码、更新哈希、删除当前会话之外的其他会话。 */
  async changePassword(
    userId: bigint,
    currentSessionId: bigint,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw unauthenticated('请先登录或登录已过期');
    }

    const oldPasswordValid = await verifyPassword(dto.oldPassword, user.passwordHash);
    if (!oldPasswordValid) {
      throw new AppException(ErrorCode.VALIDATION_ERROR, '原密码不正确', 400, [
        { field: 'oldPassword', message: '原密码不正确' },
      ]);
    }

    const newPasswordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      }),
      this.prisma.authSession.deleteMany({
        where: { userId: user.id, id: { not: currentSessionId } },
      }),
    ]);
  }
}
