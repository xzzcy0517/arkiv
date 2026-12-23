import { Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { IsValidFileName } from '../files/file-validators';
import { IsValidFileCrc64 } from './uploads-crc64';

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

  /**
   * 整文件 CRC64-ECMA 十进制字符串。
   * 可选：旧前端本地请求不传仍兼容；OSS 会话必填（由 service 按存储类型校验）。
   */
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsValidFileCrc64()
  fileCrc64?: string;
}
