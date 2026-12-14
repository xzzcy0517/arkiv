import { UserRole } from '@prisma/client';
import { bigIntToId } from '../common/bigint';

/** 对外返回的用户信息（不包含密码哈希等敏感字段）。 */
export interface PublicUser {
  id: string;
  username: string;
  displayName: string | null;
  role: UserRole;
}

/** 挂在请求上的已认证用户信息（含当前会话 ID）。 */
export interface AuthenticatedUser extends PublicUser {
  sessionId: string;
}

export function toPublicUser(user: {
  id: bigint;
  username: string;
  displayName: string | null;
  role: UserRole;
}): PublicUser {
  return {
    id: bigIntToId(user.id),
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  };
}
