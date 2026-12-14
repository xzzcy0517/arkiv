import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsValidPassword } from './validators';

export class ChangePasswordDto {
  @IsString({ message: '原密码必须为字符串' })
  @IsNotEmpty({ message: '原密码不能为空' })
  @MaxLength(512, { message: '原密码过长' })
  oldPassword!: string;

  @IsValidPassword()
  newPassword!: string;
}
