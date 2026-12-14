import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RequestWithId } from '../../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../auth.types';

/** 获取当前已认证用户（由 SessionAuthGuard 挂载）。 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser | undefined => {
    const request = context.switchToHttp().getRequest<RequestWithId>();
    return request.user as AuthenticatedUser | undefined;
  },
);
