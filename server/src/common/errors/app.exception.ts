import { HttpException } from '@nestjs/common';
import { ErrorCode } from './error-codes';

/** 业务异常：由全局异常过滤器统一输出 `{ code, message, details? }`。 */
export class AppException extends HttpException {
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(code: ErrorCode, message: string, status: number, details?: unknown) {
    super({ code, message, ...(details !== undefined ? { details } : {}) }, status);
    this.code = code;
    this.details = details;
  }
}

export function unauthenticated(message = '请先登录'): AppException {
  return new AppException(ErrorCode.UNAUTHENTICATED, message, 401);
}

export function forbidden(message = '没有权限执行此操作'): AppException {
  return new AppException(ErrorCode.FORBIDDEN, message, 403);
}

export function notFound(message = '资源不存在'): AppException {
  return new AppException(ErrorCode.NOT_FOUND, message, 404);
}

export function badRequest(message = '请求参数错误', details?: unknown): AppException {
  return new AppException(ErrorCode.BAD_REQUEST, message, 400, details);
}

export function validationError(message = '请求参数校验失败', details?: unknown): AppException {
  return new AppException(ErrorCode.VALIDATION_ERROR, message, 400, details);
}

export function conflict(message = '资源冲突', details?: unknown): AppException {
  return new AppException(ErrorCode.CONFLICT, message, 409, details);
}
