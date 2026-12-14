import { ValidationArguments, ValidationOptions, registerDecorator } from 'class-validator';
import { validateOriginalFileName } from './file-utils';

/** 校验原始文件名（空名/控制字符/路径分隔符/长度），错误信息为中文。 */
export function IsValidFileName(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isValidFileName',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return validateOriginalFileName(value) === null;
        },
        defaultMessage(args: ValidationArguments): string {
          return validateOriginalFileName(args.value) ?? '文件名不合法';
        },
      },
    });
  };
}
