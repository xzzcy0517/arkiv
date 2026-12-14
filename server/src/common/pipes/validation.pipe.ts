import { ValidationPipe, ValidationError } from '@nestjs/common';
import { validationError } from '../errors/app.exception';

export interface ValidationIssue {
  field: string;
  message: string;
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  isDefined: '不能为空',
  isNotEmpty: '不能为空',
  isString: '必须为字符串',
  isNumber: '必须为数字',
  isInt: '必须为整数',
  isBoolean: '必须为布尔值',
  isArray: '必须为数组',
  isEnum: '取值不在允许范围内',
  isUuid: '必须为合法 UUID',
  isHash: '格式不正确',
  isDateString: '必须为 ISO 8601 日期字符串',
  maxLength: '长度超出限制',
  minLength: '长度不足',
  max: '数值超出范围',
  min: '数值小于下限',
  arrayMaxSize: '数组元素数量超出限制',
  arrayMinSize: '数组元素数量不足',
  matches: '格式不正确',
  isPositive: '必须为正数',
  isIn: '取值不在允许范围内',
  isObject: '必须为对象',
  whitelistValidation: '包含不支持的字段',
};

function translateError(error: ValidationError, parentPath: string): ValidationIssue[] {
  const field = parentPath ? `${parentPath}.${error.property}` : error.property;
  const issues: ValidationIssue[] = [];

  if (error.constraints) {
    for (const [key, rawMessage] of Object.entries(error.constraints)) {
      const suffix = CONSTRAINT_MESSAGES[key];
      // 自定义消息通常为中文，优先保留；否则按约束类型生成中文提示
      const isChinese = /[\u4e00-\u9fff]/.test(rawMessage);
      issues.push({
        field,
        message: isChinese ? rawMessage : suffix ? `${field} ${suffix}` : `${field}: ${rawMessage}`,
      });
    }
  }

  if (error.children && error.children.length > 0) {
    for (const child of error.children) {
      issues.push(...translateError(child, field));
    }
  }

  return issues;
}

/** 将 class-validator 校验错误展开为中文友好的字段错误数组。 */
export function extractValidationIssues(errors: ValidationError[]): ValidationIssue[] {
  return errors.flatMap((error) => translateError(error, ''));
}

/** 创建全局 ValidationPipe（白名单、拒绝未知字段、类型转换、中文错误）。 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    stopAtFirstError: false,
    exceptionFactory: (errors) =>
      validationError('请求参数校验失败', extractValidationIssues(errors)),
  });
}
