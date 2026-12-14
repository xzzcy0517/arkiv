import { Injectable } from '@nestjs/common';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { AuthSessionService, CreatedSession } from './auth-session.service';
import { PublicUser, toPublicUser } from './auth.types';
import { hashPassword } from './password';
import { SetupInitDto } from './setup.dto';

function setupAlreadyDone(): AppException {
  return new AppException(ErrorCode.SETUP_ALREADY_DONE, '系统已完成初始化，不能重复执行', 409);
}

@Injectable()
export class SetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authSessions: AuthSessionService,
  ) {}

  async getStatus(): Promise<{ initialized: boolean }> {
    const count = await this.prisma.user.count({ where: { role: 'SUPER_ADMIN' } });
    return { initialized: count > 0 };
  }

  /**
   * 首次初始化：通过数据库锁表固定行 FOR UPDATE 串行化并发请求，
   * 确保并发调用时仅一个请求能创建超级管理员，其余返回 409 SETUP_ALREADY_DONE。
   */
  async init(dto: SetupInitDto): Promise<{ user: PublicUser } & CreatedSession> {
    // 确保锁表固定行存在（幂等；单条自动提交语句，不持有事务锁）
    await this.prisma.$executeRaw`INSERT IGNORE INTO setup_state (id) VALUES (1)`;
    const existingCount = await this.prisma.user.count({ where: { role: 'SUPER_ADMIN' } });
    if (existingCount > 0) {
      throw setupAlreadyDone();
    }

    // 密码哈希在事务外计算，避免占用数据库锁
    const passwordHash = await hashPassword(dto.password);

    const user = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM setup_state WHERE id = 1 FOR UPDATE`;

        const count = await tx.user.count({ where: { role: 'SUPER_ADMIN' } });
        if (count > 0) {
          throw setupAlreadyDone();
        }

        return tx.user.create({
          data: {
            username: dto.username,
            displayName: dto.displayName ?? null,
            passwordHash,
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
          },
        });
      },
      { timeout: 10_000, maxWait: 5_000 },
    );

    const session = await this.authSessions.createSession(user.id);
    return { user: toPublicUser(user), ...session };
  }
}
