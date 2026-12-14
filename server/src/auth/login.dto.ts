import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from './validators';

export class LoginDto {
  @Trim()
  @IsString({ message: '用户名必须为字符串' })
  @IsNotEmpty({ message: '用户名不能为空' })
  @MaxLength(128, { message: '用户名过长' })
  username!: string;

  @IsString({ message: '密码必须为字符串' })
  @IsNotEmpty({ message: '密码不能为空' })
  @MaxLength(512, { message: '密码过长' })
  password!: string;
}
