import { UserStatus } from '@prisma/client';
import { IsIn, IsOptional } from 'class-validator';
import {
  IsValidDisplayName,
  IsValidPassword,
  IsValidUsername,
  Trim,
  TrimToNull,
} from '../auth/validators';

export class CreateAdminDto {
  @Trim()
  @IsValidUsername()
  username!: string;

  @IsValidPassword()
  password!: string;

  @IsOptional()
  @TrimToNull()
  @IsValidDisplayName()
  displayName?: string | null;
}

export class UpdateAdminStatusDto {
  @IsIn([UserStatus.ACTIVE, UserStatus.DISABLED], {
    message: '状态必须为 ACTIVE 或 DISABLED',
  })
  status!: UserStatus;
}

export class ResetAdminPasswordDto {
  @IsValidPassword()
  password!: string;
}
