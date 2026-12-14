import { Transform } from 'class-transformer';
import { ValidationArguments, ValidationOptions, registerDecorator } from 'class-validator';
import { validatePasswordRules } from './password';
import { validateDisplayNameRules, validateUsernameRules } from './user-rules';

export function IsValidPassword(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isValidPassword',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return validatePasswordRules(value) === null;
        },
        defaultMessage(args: ValidationArguments): string {
          return validatePasswordRules(args.value) ?? '密码格式不正确';
        },
      },
    });
  };
}

export function IsValidUsername(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isValidUsername',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return validateUsernameRules(value) === null;
        },
        defaultMessage(args: ValidationArguments): string {
          return validateUsernameRules(args.value) ?? '用户名格式不正确';
        },
      },
    });
  };
}

export function IsValidDisplayName(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isValidDisplayName',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return validateDisplayNameRules(value) === null;
        },
        defaultMessage(args: ValidationArguments): string {
          return validateDisplayNameRules(args.value) ?? '显示名称格式不正确';
        },
      },
    });
  };
}

/** 去除字符串首尾空白（非字符串保持原值交由后续校验报错）。 */
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

/** 显示名称：去首尾空白，空串转为 null。 */
export function TrimToNull(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') {
      return value;
    }
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });
}
