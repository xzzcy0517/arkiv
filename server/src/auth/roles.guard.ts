import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { forbidden, unauthenticated } from '../common/errors/app.exception';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import { ROLES_KEY } from './decorators/roles.decorator';

/** 全局角色守卫：校验 @Roles() 要求的角色，无权限返回 403 FORBIDDEN。 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithId>();
    if (!request.user) {
      throw unauthenticated('请先登录');
    }
    if (!requiredRoles.includes(request.user.role as UserRole)) {
      throw forbidden('没有权限执行此操作');
    }
    return true;
  }
}
