import { StorageType } from '@prisma/client';
import { IsIn } from 'class-validator';

/** 更新系统存储模式请求体：仅允许 LOCAL 或 OSS，忽略/拒绝其他字段与非法值。 */
export class UpdateStorageModeDto {
  @IsIn([StorageType.LOCAL, StorageType.OSS], { message: '存储模式仅支持 LOCAL 或 OSS' })
  mode!: StorageType;
}
