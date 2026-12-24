import { StorageType } from '@prisma/client';
import { ValidationArguments, ValidationOptions, registerDecorator } from 'class-validator';
import { validationError } from '../common/errors/app.exception';

/** 无符号 64 位整数上限（2^64 - 1），与 OSS x-oss-hash-crc64ecma 十进制表达一致。 */
export const FILE_CRC64_MAX = 18446744073709551615n;
export const FILE_CRC64_MAX_DECIMAL = '18446744073709551615';

/** 与 upload_sessions.file_crc64 VARCHAR(20) 对齐。 */
export const FILE_CRC64_MAX_LENGTH = 20;

/** 仅允许 ASCII 十进制数字，拒绝符号、空白、小数点、科学计数法与前缀。 */
const UNSIGNED_DIGITS_PATTERN = /^[0-9]+$/;

export const FILE_CRC64_FORMAT_MESSAGE = '文件 CRC64 必须为无符号 64 位十进制字符串';
export const FILE_CRC64_REQUIRED_MESSAGE = 'OSS 上传会话必须提供文件 CRC64';

/**
 * 校验整文件 CRC64-ECMA 十进制字符串：
 * - 必须为字符串，长度 1–20 位；
 * - 仅允许 ASCII 数字 0-9（拒绝负号、正号、空白、小数点、科学计数法、十六进制等）；
 * - 无前导零（"0" 本身合法，"00"/"01" 非法）；
 * - 数值不超过 18446744073709551615（无符号 64 位最大值）。
 * 合法返回 null，非法返回明确的中文错误信息。
 */
export function validateFileCrc64(value: unknown): string | null {
  if (typeof value !== 'string') {
    return FILE_CRC64_FORMAT_MESSAGE;
  }
  if (value.length === 0) {
    return '文件 CRC64 不能为空';
  }
  if (/\s/.test(value)) {
    return '文件 CRC64 不能包含空白字符';
  }
  if (value.startsWith('-')) {
    return `${FILE_CRC64_FORMAT_MESSAGE}，不能为负数`;
  }
  if (!UNSIGNED_DIGITS_PATTERN.test(value)) {
    return FILE_CRC64_FORMAT_MESSAGE;
  }
  if (value.length > FILE_CRC64_MAX_LENGTH) {
    return `文件 CRC64 长度不能超过 ${FILE_CRC64_MAX_LENGTH} 位`;
  }
  if (value.length > 1 && value.startsWith('0')) {
    return '文件 CRC64 不能包含前导零（"0" 除外）';
  }
  if (BigInt(value) > FILE_CRC64_MAX) {
    return `文件 CRC64 超出无符号 64 位整数范围（最大 ${FILE_CRC64_MAX_DECIMAL}）`;
  }
  return null;
}

/** 判断值是否为合法的整文件 CRC64-ECMA 十进制字符串。 */
export function isValidFileCrc64(value: unknown): value is string {
  return validateFileCrc64(value) === null;
}

/**
 * 解析上传会话应记录的 fileCrc64：
 * - LOCAL：允许缺省（返回 null），传入时仍须格式合法，可记录备用；
 * - OSS：必填且格式合法（为后续 OSS 会话创建流程预留统一校验入口）。
 * 校验失败抛出 VALIDATION_ERROR（details.field = fileCrc64），调用方应在写库前调用。
 */
export function resolveFileCrc64ForStorageType(
  storageType: StorageType,
  fileCrc64: unknown,
): string | null {
  if (fileCrc64 === undefined) {
    if (storageType === StorageType.OSS) {
      throw validationError('请求参数校验失败', [
        { field: 'fileCrc64', message: FILE_CRC64_REQUIRED_MESSAGE },
      ]);
    }
    return null;
  }
  const message = validateFileCrc64(fileCrc64);
  if (message !== null) {
    throw validationError('请求参数校验失败', [{ field: 'fileCrc64', message }]);
  }
  return fileCrc64 as string;
}

/** DTO 字段校验：fileCrc64 传入时必须为合法的无符号 64 位十进制字符串。 */
export function IsValidFileCrc64(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isValidFileCrc64',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return isValidFileCrc64(value);
        },
        defaultMessage(args: ValidationArguments): string {
          return validateFileCrc64(args.value) ?? FILE_CRC64_FORMAT_MESSAGE;
        },
      },
    });
  };
}
