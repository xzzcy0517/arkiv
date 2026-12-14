import { Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';
import { IsValidFileName } from '../files/file-validators';

export class InitUploadDto {
  @IsString({ message: '文件名必须为字符串' })
  @IsValidFileName()
  fileName!: string;

  @Type(() => Number)
  @IsInt({ message: '文件大小必须为整数' })
  @Min(0, { message: '文件大小不能为负数' })
  @Max(Number.MAX_SAFE_INTEGER, { message: '文件大小超出范围' })
  totalSize!: number;

  @IsString({ message: '文件指纹必须为字符串' })
  @Matches(/^[0-9a-fA-F]{64}$/, { message: '文件指纹必须为 64 位十六进制字符串' })
  fingerprint!: string;

  @IsString({ message: '文件哈希必须为字符串' })
  @Matches(/^[0-9a-fA-F]{64}$/, { message: '文件哈希必须为 64 位十六进制字符串' })
  fileHash!: string;
}
