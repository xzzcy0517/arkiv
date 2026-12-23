import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../errors/app.exception';
import { ErrorCode, isInternalOnlyErrorCode } from '../errors/error-codes';
import {
  redactSensitiveText,
  redactSensitiveUrl,
  redactSensitiveValue,
  redactStack,
} from '../logging/redact';
import { RequestWithId } from '../middleware/request-id.middleware';

interface ErrorBody {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

function mapHttpException(exception: HttpException): { status: number; body: ErrorBody } {
  const status = exception.getStatus();

  if (status === 400) {
    return { status, body: { code: ErrorCode.BAD_REQUEST, message: '请求参数错误' } };
  }
  if (status === 401) {
    return { status, body: { code: ErrorCode.UNAUTHENTICATED, message: '请先登录' } };
  }
  if (status === 403) {
    return { status, body: { code: ErrorCode.FORBIDDEN, message: '没有权限执行此操作' } };
  }
  if (status === 404) {
    return { status, body: { code: ErrorCode.NOT_FOUND, message: '接口或资源不存在' } };
  }
  if (status === 405) {
    return { status, body: { code: ErrorCode.METHOD_NOT_ALLOWED, message: '请求方法不允许' } };
  }
  if (status === 409) {
    return { status, body: { code: ErrorCode.CONFLICT, message: '资源冲突' } };
  }
  if (status === 413) {
    return { status, body: { code: ErrorCode.PAYLOAD_TOO_LARGE, message: '请求体过大' } };
  }
  if (status === 503) {
    return { status, body: { code: ErrorCode.SERVICE_UNAVAILABLE, message: '服务暂不可用' } };
  }
  if (status >= 500) {
    return {
      status,
      body: { code: ErrorCode.INTERNAL_ERROR, message: '服务器内部错误，请稍后重试' },
    };
  }
  return { status, body: { code: ErrorCode.BAD_REQUEST, message: '请求处理失败' } };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(AllExceptionsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<RequestWithId>();
    const res = ctx.getResponse<Response>();

    if (res.headersSent) {
      // 流式响应已开始，无法再改写 JSON，直接断开连接避免泄露半截数据
      res.destroy();
      return;
    }

    const requestId = req.id ?? (res.getHeader('x-request-id') as string | undefined) ?? '-';
    let status: number;
    let body: ErrorBody;

    if (exception instanceof AppException) {
      if (isInternalOnlyErrorCode(exception.code)) {
        // 内部错误码（如 OSS_DELETE_FAILED）仅用于服务端记录/日志，不向调用方暴露
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        body = { code: ErrorCode.INTERNAL_ERROR, message: '服务器内部错误，请稍后重试' };
      } else {
        status = exception.getStatus();
        body = {
          code: exception.code,
          message: redactSensitiveText(exception.message),
          ...(exception.details !== undefined
            ? { details: redactSensitiveValue(exception.details) }
            : {}),
        };
      }
    } else if (exception instanceof HttpException) {
      ({ status, body } = mapHttpException(exception));
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      body = { code: ErrorCode.INTERNAL_ERROR, message: '服务器内部错误，请稍后重试' };
    }

    if (status >= 500) {
      const logContext = {
        requestId,
        method: req.method,
        path: redactSensitiveUrl(req.originalUrl),
        userId: req.user?.id,
        statusCode: status,
        ...(exception instanceof AppException ? { errorCode: exception.code } : {}),
      };
      if (exception instanceof Error) {
        this.logger.error(
          {
            ...logContext,
            err: {
              name: exception.name,
              message: redactSensitiveText(exception.message),
              stack: redactStack(exception.stack),
            },
          },
          '请求处理异常',
        );
      } else {
        this.logger.error(
          { ...logContext, err: redactSensitiveText(String(exception)) },
          '请求处理异常',
        );
      }
    }

    res.status(status).json(body);
  }
}
