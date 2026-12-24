import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createHost(path = '/api/test') {
  const req = { id: 'req-1', method: 'GET', originalUrl: path, headers: {}, user: undefined };
  const res = {
    headersSent: false,
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    destroy: jest.fn(),
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
  return { host, res };
}

describe('AllExceptionsFilter', () => {
  const errorLogger = jest.fn();
  const logger = { setContext: jest.fn(), error: errorLogger } as unknown as PinoLogger;

  beforeEach(() => errorLogger.mockReset());

  it('业务异常按统一结构输出', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(new AppException(ErrorCode.CONFLICT, '资源冲突', 409, { id: '1' }), host);
    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ code: 'CONFLICT', message: '资源冲突', details: { id: '1' } });
  });

  it('Nest 404 映射为中文 NOT_FOUND', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(new HttpException('Cannot GET /api/x', HttpStatus.NOT_FOUND), host);
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND', message: '接口或资源不存在' });
  });

  it('未预期异常返回通用文案并记录堆栈与 requestId', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(new Error('数据库密码 mysql://user:secret@localhost/db 泄露'), host);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: '服务器内部错误，请稍后重试',
    });
    expect(errorLogger).toHaveBeenCalledTimes(1);
    const [context, message] = errorLogger.mock.calls[0] as [Record<string, unknown>, string];
    expect(message).toBe('请求处理异常');
    expect(context.requestId).toBe('req-1');
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain('secret');
    expect(serialized).toContain('mysql://***');
    expect((context.err as { stack?: string }).stack).toBeTruthy();
  });

  it('响应已开始时不尝试写 JSON', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    res.headersSent = true;
    filter.catch(new Error('boom'), host);
    expect(res.destroy).toHaveBeenCalled();
  });

  it('内部错误码 OSS_DELETE_FAILED 不直接暴露给调用方', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(
      new AppException(
        ErrorCode.OSS_DELETE_FAILED,
        '删除失败 Authorization: OSS LTAI5tMockAccessKeyId123456:mockSig',
        409,
      ),
      host,
    );
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: '服务器内部错误，请稍后重试',
    });
    expect(JSON.stringify(res.body)).not.toContain('OSS_DELETE_FAILED');
    const serializedLog = JSON.stringify(errorLogger.mock.calls);
    expect(serializedLog).toContain('OSS_DELETE_FAILED');
    expect(serializedLog).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(serializedLog).not.toContain('mockSig');
  });

  it('未预期异常含 OSS 凭证/签名/Authorization 时响应与日志均脱敏', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost(
      '/api/upload?Signature=mockQuerySig&OSSAccessKeyId=LTAI5tMockAccessKeyId123456',
    );
    const rawError = new Error(
      [
        'OSS failed AccessKeyId=LTAI5tMockAccessKeyId123456',
        'AccessKeySecret=mockAccessKeySecretValue1234567890',
        'SecurityToken=CAISmockSecurityTokenValue',
        'url=https://oss.iwujiang.cc/arkiv/x?OSSAccessKeyId=LTAI5tMockAccessKeyId123456&Signature=mockSignatureValue',
        'Authorization: OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
        'Cookie: arkiv_session=mockCookieValue',
      ].join('\n'),
    );
    filter.catch(rawError, host);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: '服务器内部错误，请稍后重试',
    });
    const serializedLog = JSON.stringify(errorLogger.mock.calls);
    for (const secret of [
      'LTAI5tMockAccessKeyId123456',
      'mockAccessKeySecretValue1234567890',
      'CAISmockSecurityTokenValue',
      'mockSignatureValue',
      'mockAuthorizationSignature',
      'mockCookieValue',
      'mockQuerySig',
    ]) {
      expect(serializedLog).not.toContain(secret);
    }
    expect(serializedLog).toContain('/api/upload?Signature=[REDACTED]');
  });
});
