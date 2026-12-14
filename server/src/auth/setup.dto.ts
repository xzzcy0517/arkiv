import { IsOptional } from 'class-validator';
import {
  IsValidDisplayName,
  IsValidPassword,
  IsValidUsername,
  Trim,
  TrimToNull,
} from './validators';

export class SetupInitDto {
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
