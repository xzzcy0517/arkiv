import { ArgumentsHost } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AllExceptionsFilter } from '../filters/all-exceptions.filter';
import { AppException } from './app.exception';
import { ErrorCode, INTERNAL_ONLY_ERROR_CODES } from './error-codes';
import {
  createOssDeleteFailureRecord,
  ossCompleteFailed,
  ossObjectNotFound,
  ossPartInvalid,
  ossPartLimitExceeded,
  ossSignFailed,
  ossStsFailed,
  ossUploadFailed,
  STORAGE_ERROR_DEFINITIONS,
  storageNotConfigured,
  storageTypeMismatch,
  type StorageErrorCode,
} from './storage-errors';

function createHost(path = '/api/test') {
  const req = { id: 'req-1', method: 'POST', originalUrl: path, headers: {}, user: undefined };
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

const SECRETS = [
  'LTAI5tMockAccessKeyId123456',
  'mockAccessKeySecretValue1234567890',
  'CAISmockSecurityTokenValue',
  'mockSignatureValue',
  'mockAuthorizationSignature',
  'mockCookieValue',
];

function createSensitiveError(): Error & { code: string; requestId: string } {
  return Object.assign(
    new Error(
      [
        'OSS request failed',
        'AccessKeyId=LTAI5tMockAccessKeyId123456',
        'AccessKeySecret=mockAccessKeySecretValue1234567890',
        'SecurityToken=CAISmockSecurityTokenValue',
        'url=https://oss.iwujiang.cc/arkiv/files/a.pdf?OSSAccessKeyId=LTAI5tMockAccessKeyId123456&Signature=mockSignatureValue&security-token=CAISmockSecurityTokenValue',
        'Authorization: OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
        'Cookie: arkiv_session=mockCookieValue',
      ].join('\n'),
    ),
    { code: 'AccessDenied', requestId: 'req-oss-001' },
  );
}

const CASES: Array<{ code: StorageErrorCode; status: number; create: () => AppException }> = [
  { code: ErrorCode.STORAGE_NOT_CONFIGURED, status: 503, create: () => storageNotConfigured() },
  { code: ErrorCode.STORAGE_TYPE_MISMATCH, status: 409, create: () => storageTypeMismatch() },
  {
    code: ErrorCode.OSS_STS_FAILED,
    status: 502,
    create: () => ossStsFailed(createSensitiveError()),
  },
  {
    code: ErrorCode.OSS_UPLOAD_FAILED,
    status: 502,
    create: () => ossUploadFailed(createSensitiveError()),
  },
  {
    code: ErrorCode.OSS_COMPLETE_FAILED,
    status: 502,
    create: () => ossCompleteFailed(createSensitiveError()),
  },
  {
    code: ErrorCode.OSS_OBJECT_NOT_FOUND,
    status: 404,
    create: () => ossObjectNotFound(createSensitiveError()),
  },
  {
    code: ErrorCode.OSS_SIGN_FAILED,
    status: 500,
    create: () => ossSignFailed(createSensitiveError()),
  },
  {
    code: ErrorCode.OSS_PART_LIMIT_EXCEEDED,
    status: 400,
    create: () => ossPartLimitExceeded(),
  },
  { code: ErrorCode.OSS_PART_INVALID, status: 400, create: () => ossPartInvalid() },
];

describe('存储错误码与 OSS 错误映射', () => {
  const errorLogger = jest.fn();
  const logger = { setContext: jest.fn(), error: errorLogger } as unknown as PinoLogger;

  beforeEach(() => errorLogger.mockReset());

  it('错误码目录覆盖全部对外新增错误码且不包含内部 OSS_DELETE_FAILED', () => {
    expect(Object.keys(STORAGE_ERROR_DEFINITIONS).sort()).toEqual(
      CASES.map((item) => item.code).sort(),
    );
    for (const item of CASES) {
      expect(STORAGE_ERROR_DEFINITIONS[item.code].status).toBe(item.status);
    }
    expect(STORAGE_ERROR_DEFINITIONS).not.toHaveProperty(ErrorCode.OSS_DELETE_FAILED);
    expect(INTERNAL_ONLY_ERROR_CODES).toContain(ErrorCode.OSS_DELETE_FAILED);
  });

  describe.each(CASES)('$code', ({ code, status, create }) => {
    it(`返回 HTTP ${status} 与中文统一错误体`, () => {
      const filter = new AllExceptionsFilter(logger);
      const { host, res } = createHost();
      filter.catch(create(), host);

      expect(res.statusCode).toBe(status);
      const body = res.body as { code: string; message: string; details?: unknown };
      expect(body.code).toBe(code);
      expect(body.message).toMatch(/[\u4e00-\u9fff]/);
      expect(body.message.length).toBeGreaterThan(0);
      expect(Object.keys(body).every((key) => ['code', 'message', 'details'].includes(key))).toBe(
        true,
      );
      expect(JSON.stringify(body)).not.toContain('LTAI5tMockAccessKeyId123456');
    });
  });

  it('OSS 底层错误含密钥/签名/Authorization 时响应与日志均脱敏并保留安全定位信息', () => {
    const filter = new AllExceptionsFilter(logger);
    const factories = [
      ossStsFailed,
      ossUploadFailed,
      ossCompleteFailed,
      ossObjectNotFound,
      ossSignFailed,
    ];

    for (const factory of factories) {
      errorLogger.mockReset();
      const { host, res } = createHost();
      filter.catch(factory(createSensitiveError()), host);

      const body = res.body as { code: string; message: string; details?: Record<string, unknown> };
      expect(body.details).toEqual({ ossCode: 'AccessDenied', requestId: 'req-oss-001' });
      expect(body.message).toMatch(/[\u4e00-\u9fff]/);
      expect(body.message).toContain('错误码：AccessDenied');
      expect(body.message).toContain('RequestId：req-oss-001');

      const serializedBody = JSON.stringify(body);
      for (const secret of SECRETS) {
        expect(serializedBody).not.toContain(secret);
      }

      if (res.statusCode >= 500) {
        expect(errorLogger).toHaveBeenCalledTimes(1);
        const serializedLog = JSON.stringify(errorLogger.mock.calls);
        for (const secret of SECRETS) {
          expect(serializedLog).not.toContain(secret);
        }
        expect(serializedLog).toContain('AccessDenied');
        expect(serializedLog).toContain('req-oss-001');
      }
    }
  });

  it('自定义 message 与 details 合并安全 OSS 信息并脱敏', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(
      ossUploadFailed(createSensitiveError(), {
        message: '上传到 OSS 失败',
        details: {
          bucket: 'arkiv-files-prod',
          rawUrl: 'https://oss.iwujiang.cc/arkiv/a?Signature=mockSignatureValue',
          token: 'CAISmockSecurityTokenValue',
          nested: {
            authorization: 'OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
          },
        },
      }),
      host,
    );

    const body = res.body as { message: string; details?: Record<string, unknown> };
    expect(body.message).toContain('上传到 OSS 失败');
    expect(body.message).toContain('错误码：AccessDenied');
    expect(body.details).toMatchObject({
      bucket: 'arkiv-files-prod',
      ossCode: 'AccessDenied',
      requestId: 'req-oss-001',
      token: '[REDACTED]',
      nested: { authorization: '[REDACTED]' },
    });
    const serialized = JSON.stringify(body);
    for (const secret of SECRETS) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).toContain('Signature=[REDACTED]');
  });

  it('底层错误不含安全 OSS 元信息时不输出 details，仅返回默认中文提示', () => {
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(ossUploadFailed(new Error('connection reset')), host);

    const body = res.body as { code: string; message: string; details?: unknown };
    expect(body.code).toBe(ErrorCode.OSS_UPLOAD_FAILED);
    expect(body.message).toBe('访问 OSS 服务失败，请稍后重试');
    expect(body.details).toBeUndefined();
  });

  it('XML 标签形式敏感字段不会进入响应、日志与 lastError', () => {
    const xmlError = Object.assign(
      new Error(
        [
          '<Error>',
          '<Code>AccessDenied</Code>',
          '<Message>request failed</Message>',
          '<AccessKeyId>LTAI5tMockAccessKeyId123456</AccessKeyId>',
          '<AccessKeySecret>mockAccessKeySecretValue1234567890</AccessKeySecret>',
          '<SecurityToken>CAISmockSecurityTokenValue</SecurityToken>',
          '<Signature>mockSignatureValue</Signature>',
          '<Authorization>OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature</Authorization>',
          '<RequestId>req-xml-002</RequestId>',
          '</Error>',
          "set-cookie: ['arkiv_session=mockCookieValue', 'theme=dark']",
        ].join('\n'),
      ),
      { requestId: 'req-xml-002' },
    );
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(ossUploadFailed(xmlError), host);

    const body = res.body as { code: string; message: string; details?: Record<string, unknown> };
    expect(body.code).toBe(ErrorCode.OSS_UPLOAD_FAILED);
    expect(body.message).toContain('错误码：AccessDenied');
    expect(body.message).toContain('RequestId：req-xml-002');
    expect(body.details).toEqual({ ossCode: 'AccessDenied', requestId: 'req-xml-002' });

    const serializedBody = JSON.stringify(body);
    const serializedLog = JSON.stringify(errorLogger.mock.calls);
    const record = createOssDeleteFailureRecord(xmlError);
    for (const secret of SECRETS) {
      expect(serializedBody).not.toContain(secret);
      expect(serializedLog).not.toContain(secret);
      expect(record.lastError).not.toContain(secret);
    }
    expect(serializedLog).toContain('AccessDenied');
    expect(record.lastError).toContain('ossCode=AccessDenied');
    expect(record.lastError).toContain('requestId=req-xml-002');
  });

  it('带引号方括号键与含 ] 的数组值不会进入响应、日志与 lastError', () => {
    const raw = Object.assign(
      new Error(
        [
          'headers["set-cookie"]=["a=abc];secret=LEAK_BRACKET"]',
          "headers['authorization']=OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature",
          'headers["x-oss-security-token"]=CAISmockSecurityTokenValue',
        ].join('\n'),
      ),
      { code: 'AccessDenied', requestId: 'req-bracket-001' },
    );
    const filter = new AllExceptionsFilter(logger);
    const { host, res } = createHost();
    filter.catch(ossUploadFailed(raw), host);

    const body = res.body as { code: string; message: string; details?: unknown };
    expect(body.code).toBe(ErrorCode.OSS_UPLOAD_FAILED);
    expect(body.details).toEqual({ ossCode: 'AccessDenied', requestId: 'req-bracket-001' });

    const serializedBody = JSON.stringify(body);
    const serializedLog = JSON.stringify(errorLogger.mock.calls);
    const record = createOssDeleteFailureRecord(raw);
    for (const secret of [
      'LEAK_BRACKET',
      'abc]',
      'LTAI5tMockAccessKeyId123456',
      'mockAuthorizationSignature',
      'CAISmockSecurityTokenValue',
    ]) {
      expect(serializedBody).not.toContain(secret);
      expect(serializedLog).not.toContain(secret);
      expect(record.lastError).not.toContain(secret);
    }
    expect(serializedLog).toContain('AccessDenied');
    expect(record.lastError).toContain('ossCode=AccessDenied');
  });

  describe('内部 OSS_DELETE_FAILED 记录', () => {
    it('生成截断脱敏的 last_error 与安全定位字段', () => {
      const record = createOssDeleteFailureRecord(createSensitiveError());
      expect(record.code).toBe(ErrorCode.OSS_DELETE_FAILED);
      expect(record.ossCode).toBe('AccessDenied');
      expect(record.requestId).toBe('req-oss-001');
      expect(record.retryable).toBe(false);
      expect(record.lastError.startsWith('OSS_DELETE_FAILED: ')).toBe(true);
      expect(record.lastError.length).toBeLessThanOrEqual(512);
      expect(record.lastError).toContain('ossCode=AccessDenied');
      expect(record.lastError).toContain('requestId=req-oss-001');
      for (const secret of SECRETS) {
        expect(record.lastError).not.toContain(secret);
      }
    });

    it('超长错误截断后保留错误码/RequestId 与可重试标记', () => {
      const error = Object.assign(
        new Error(`${'x'.repeat(1200)} AccessKeySecret=mockAccessKeySecretValue1234567890`),
        { code: 'ServiceUnavailable', requestId: 'req-delete-long', status: 503 },
      );
      const record = createOssDeleteFailureRecord(error);
      expect(record.retryable).toBe(true);
      expect(record.ossCode).toBe('ServiceUnavailable');
      expect(record.requestId).toBe('req-delete-long');
      expect(record.lastError.length).toBeLessThanOrEqual(512);
      expect(record.lastError).toContain('ossCode=ServiceUnavailable');
      expect(record.lastError).toContain('requestId=req-delete-long');
      expect(record.lastError).not.toContain('mockAccessKeySecretValue1234567890');
    });

    it('无底层消息时使用中文兜底且不包含 OSS 元信息', () => {
      const record = createOssDeleteFailureRecord(new Error());
      expect(record).toEqual({
        code: ErrorCode.OSS_DELETE_FAILED,
        lastError: 'OSS_DELETE_FAILED: 删除 OSS 对象失败',
        retryable: false,
      });
    });

    it('内部错误码不会作为 HTTP 响应错误码输出', () => {
      const filter = new AllExceptionsFilter(logger);
      const { host, res } = createHost();
      filter.catch(
        new AppException(ErrorCode.OSS_DELETE_FAILED, '内部删除失败', 409, {
          raw: 'Signature=mockSignatureValue',
        }),
        host,
      );

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: '服务器内部错误，请稍后重试',
      });
      const serializedBody = JSON.stringify(res.body);
      expect(serializedBody).not.toContain('OSS_DELETE_FAILED');
      expect(serializedBody).not.toContain('mockSignatureValue');
    });
  });
});
