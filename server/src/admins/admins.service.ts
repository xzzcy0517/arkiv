import { Injectable } from '@nestjs/common';
import { Prisma, UserRole, UserStatus } from '@prisma/client';
import { bigIntToId } from '../common/bigint';
import { AppException, notFound } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { hashPassword } from '../auth/password';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAdminDto, UpdateAdminStatusDto } from './admins.dto';

export interface AdminUserItem {
  id: string;
  username: string;
  displayName: string | null;
  status: UserStatus;
  createdAt: string;
}

interface AdminUserRecord {
  id: bigint;
  username: string;
  displayName: string | null;
  status: UserStatus;
  createdAt: Date;
}

function toAdminUser(user: AdminUserRecord): AdminUserItem {
  return {
    id: bigIntToId(user.id),
    username: user.username,
    displayName: user.displayName,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<{ items: AdminUserItem[] }> {
    const users = await this.prisma.user.findMany({
      where: { role: UserRole.SUB_ADMIN },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        username: true,
        displayName: true,
        status: true,
        createdAt: true,
      },
    });
    return { items: users.map(toAdminUser) };
  }

  async create(dto: CreateAdminDto): Promise<AdminUserItem> {
    const passwordHash = await hashPassword(dto.password);
    try {
      const user = await this.prisma.user.create({
        data: {
          username: dto.username,
          displayName: dto.displayName ?? null,
          passwordHash,
          role: UserRole.SUB_ADMIN,
          status: UserStatus.ACTIVE,
        },
      });
      return toAdminUser(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppException(ErrorCode.CONFLICT, '用户名已存在', 409, [
          { field: 'username', message: '用户名已存在' },
        ]);
      }
      throw error;
    }
  }

  private async findSubAdmin(id: bigint): Promise<AdminUserRecord> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw notFound('管理员不存在');
    }
    if (user.role !== UserRole.SUB_ADMIN) {
      throw new AppException(ErrorCode.FORBIDDEN, '不能操作超级管理员账号', 403);
    }
    return user;
  }

  async updateStatus(id: bigint, dto: UpdateAdminStatusDto): Promise<AdminUserItem> {
    const target = await this.findSubAdmin(id);
    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: target.id },
        data: { status: dto.status },
      });
      if (dto.status === UserStatus.DISABLED) {
        await tx.authSession.deleteMany({ where: { userId: target.id } });
      }
      return user;
    });
    return toAdminUser(updated);
  }

  async resetPassword(id: bigint, password: string): Promise<void> {
    const target = await this.findSubAdmin(id);
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: target.id }, data: { passwordHash } }),
      this.prisma.authSession.deleteMany({ where: { userId: target.id } }),
    ]);
  }

  async remove(id: bigint): Promise<void> {
    const target = await this.findSubAdmin(id);
    await this.prisma.user.delete({ where: { id: target.id } });
  }
}
