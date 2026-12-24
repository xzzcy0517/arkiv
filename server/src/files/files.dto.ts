import { FileCategory, StorageType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const FILE_SIGNED_URL_PURPOSES = ['preview', 'download'] as const;
export type FileSignedUrlPurpose = (typeof FILE_SIGNED_URL_PURPOSES)[number];

export class FileSignedUrlQueryDto {
  @IsIn(FILE_SIGNED_URL_PURPOSES, {
    message: 'purpose 参数仅支持 preview 或 download',
  })
  purpose!: FileSignedUrlPurpose;
}

export class ListFilesQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '搜索关键字必须为字符串' })
  @MaxLength(255, { message: '搜索关键字长度不能超过 255 个字符' })
  keyword?: string;

  @IsOptional()
  @IsEnum(FileCategory, { message: '文件类型筛选值不合法' })
  category?: FileCategory;

  @IsOptional()
  @IsEnum(StorageType, { message: '存储类型筛选值不合法' })
  storageType?: StorageType;

  @IsOptional()
  @IsString({ message: '游标必须为字符串' })
  @MaxLength(512, { message: '游标不合法' })
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '每页条数必须为整数' })
  @Min(1, { message: '每页条数不能小于 1' })
  @Max(100, { message: '每页条数不能超过 100' })
  pageSize?: number;
}
