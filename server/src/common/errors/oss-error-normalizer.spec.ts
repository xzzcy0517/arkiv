import {
  formatOssErrorText,
  normalizeOssError,
  OSS_ERROR_LOG_MESSAGE_MAX_LENGTH,
  sanitizeOssErrorText,
} from './oss-error-normalizer';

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

describe('OSS/STS 错误归一化', () => {
  it('提取顶层错误码与 RequestId', () => {
    const error = Object.assign(new Error('NoSuchUpload: The specified upload does not exist.'), {
      code: 'NoSuchUpload',
      requestId: 'req-oss-001',
    });
    const normalized = normalizeOssError(error);
    expect(normalized).toMatchObject({
      ossCode: 'NoSuchUpload',
      requestId: 'req-oss-001',
      retryable: false,
    });
    expect(normalized.message).toContain('NoSuchUpload');
    expect(normalized.logMessage).toContain('ossCode=NoSuchUpload');
    expect(normalized.logMessage).toContain('requestId=req-oss-001');
  });

  it('提取嵌套响应/STS 数据结构中的错误码与 RequestId', () => {
    const ossError = normalizeOssError({
      message: 'Request failed',
      response: {
        status: 403,
        data: { Code: 'AccessDenied', Message: 'Access denied' },
      },
    });
    expect(ossError).toMatchObject({ ossCode: 'AccessDenied', retryable: false });

    const stsError = normalizeOssError({
      message: 'AssumeRole failed',
      name: 'TeaError',
      code: 'InvalidParameter',
      data: { RequestId: 'sts-req-1' },
      statusCode: 400,
    });
    expect(stsError).toMatchObject({
      ossCode: 'InvalidParameter',
      requestId: 'sts-req-1',
      retryable: false,
    });
  });

  it('支持 ali-oss 的 name 错误码与响应头 RequestId（大小写不敏感）', () => {
    const aliOssError = normalizeOssError({ name: 'NoSuchUpload', message: 'No such upload' });
    expect(aliOssError.ossCode).toBe('NoSuchUpload');

    const headerError = normalizeOssError({
      message: 'Service unavailable',
      response: {
        status: 503,
        headers: { 'X-Oss-Request-Id': 'header-req-1' },
      },
    });
    expect(headerError.requestId).toBe('header-req-1');
    expect(headerError.retryable).toBe(true);
  });

  it('优先提取响应体中的 OSS 业务错误码而非传输层错误码', () => {
    const axiosLikeError = normalizeOssError({
      code: 'ERR_BAD_RESPONSE',
      message: 'Request failed with status code 404',
      response: {
        status: 404,
        data: { Code: 'NoSuchUpload', Message: 'upload missing' },
        headers: { 'x-oss-request-id': 'axios-req-1' },
      },
    });
    expect(axiosLikeError.ossCode).toBe('NoSuchUpload');
    expect(axiosLikeError.requestId).toBe('axios-req-1');
    expect(axiosLikeError.retryable).toBe(false);

    const transportOnly = normalizeOssError({ code: 'ECONNRESET', message: 'socket closed' });
    expect(transportOnly.ossCode).toBe('ECONNRESET');
    expect(transportOnly.retryable).toBe(true);
  });

  it('支持从 XML 错误体与标签文本中回退提取 Code/RequestId', () => {
    const xmlError = new Error(
      '<Error><Code>NoSuchKey</Code><Message>missing</Message><RequestId>xml-req-1</RequestId></Error>',
    );
    const normalized = normalizeOssError(xmlError);
    expect(normalized.ossCode).toBe('NoSuchKey');
    expect(normalized.requestId).toBe('xml-req-1');

    const labelled = normalizeOssError('OSS request failed x-oss-request-id: msg-req-9');
    expect(labelled.requestId).toBe('msg-req-9');
    expect(labelled.logMessage).toContain('requestId=msg-req-9');
  });

  it('丢弃不安全的错误码与 RequestId，不回显疑似密钥或非法字符', () => {
    for (const code of [
      'LTAI5tMockAccessKeyId123456',
      'STS.mockTemporaryAccessKeyId',
      'NoSuch Upload',
      'Signature=mockSignatureValue',
      'X'.repeat(65),
    ]) {
      expect(normalizeOssError({ code }).ossCode).toBeUndefined();
    }

    for (const requestId of [
      'bad request id',
      'LTAI5tMockAccessKeyId123456',
      'a/b',
      'x'.repeat(129),
    ]) {
      expect(normalizeOssError({ requestId }).requestId).toBeUndefined();
    }
  });

  it('底层错误含密钥/签名/Authorization 时 message 与 logMessage 均脱敏', () => {
    const normalized = normalizeOssError(createSensitiveError());
    expect(normalized.ossCode).toBe('AccessDenied');
    expect(normalized.requestId).toBe('req-oss-001');
    for (const secret of SECRETS) {
      expect(normalized.message).not.toContain(secret);
      expect(normalized.logMessage).not.toContain(secret);
    }
    expect(normalized.message).toContain('AccessKeyId=[REDACTED]');
    expect(normalized.message).toContain('Signature=[REDACTED]');
    expect(normalized.logMessage).toContain('ossCode=AccessDenied');
    expect(normalized.logMessage).toContain('requestId=req-oss-001');
  });

  it('带引号方括号键与含 ] 的数组值在归一化 message 与日志中脱敏', () => {
    const raw = new Error(
      [
        'headers["set-cookie"]=["a=abc];secret=LEAK_NORMALIZED"]',
        "headers['authorization']=OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature",
        'headers["x-oss-security-token"]=CAISmockSecurityTokenValue',
      ].join('\n'),
    );
    const normalized = normalizeOssError(raw);
    for (const secret of [
      'LEAK_NORMALIZED',
      'abc]',
      'LTAI5tMockAccessKeyId123456',
      'mockAuthorizationSignature',
      'CAISmockSecurityTokenValue',
    ]) {
      expect(normalized.message).not.toContain(secret);
      expect(normalized.logMessage).not.toContain(secret);
    }
    expect(normalized.message).toContain('headers["set-cookie"]=[REDACTED]');
  });

  it('XML 标签形式的敏感字段在归一化 message 与日志中脱敏', () => {
    const xml = [
      '<Error>',
      '<Code>InvalidAccessKeyId</Code>',
      '<Message>request failed</Message>',
      '<AccessKeyId>LTAI5tMockAccessKeyId123456</AccessKeyId>',
      '<AccessKeySecret>mockAccessKeySecretValue1234567890</AccessKeySecret>',
      '<SecurityToken>CAISmockSecurityTokenValue</SecurityToken>',
      '<Signature>mockSignatureValue</Signature>',
      '<Authorization>OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature</Authorization>',
      '<RequestId>xml-req-001</RequestId>',
      '</Error>',
    ].join('');
    const normalized = normalizeOssError(new Error(xml));
    expect(normalized.ossCode).toBe('InvalidAccessKeyId');
    expect(normalized.requestId).toBe('xml-req-001');
    for (const secret of SECRETS) {
      expect(normalized.message).not.toContain(secret);
      expect(normalized.logMessage).not.toContain(secret);
    }
    expect(normalized.message).toContain('<Code>InvalidAccessKeyId</Code>');
    expect(normalized.message).toContain('<AccessKeySecret>[REDACTED]</AccessKeySecret>');
    expect(normalized.logMessage).toContain('ossCode=InvalidAccessKeyId');
    expect(normalized.logMessage).toContain('requestId=xml-req-001');
  });

  it('文本脱敏、空白折叠并受最大长度限制', () => {
    expect(sanitizeOssErrorText('  first\n line\tsecond  ')).toBe('first line second');
    const truncated = sanitizeOssErrorText('x'.repeat(600));
    expect(truncated.length).toBe(OSS_ERROR_LOG_MESSAGE_MAX_LENGTH);
    expect(truncated.endsWith('…')).toBe(true);
  });

  it('超长错误消息截断后仍保留安全错误码/RequestId 且不含敏感值', () => {
    const longError = Object.assign(
      new Error(`${'x'.repeat(1200)} AccessKeySecret=mockAccessKeySecretValue1234567890`),
      { code: 'InternalError', requestId: 'req-long-1' },
    );
    const normalized = normalizeOssError(longError);
    expect(normalized.message.length).toBeLessThanOrEqual(OSS_ERROR_LOG_MESSAGE_MAX_LENGTH);
    expect(normalized.message).not.toContain('mockAccessKeySecretValue1234567890');
    expect(normalized.logMessage.length).toBeLessThanOrEqual(OSS_ERROR_LOG_MESSAGE_MAX_LENGTH);
    expect(normalized.logMessage).toContain('ossCode=InternalError');
    expect(normalized.logMessage).toContain('requestId=req-long-1');
    expect(normalized.logMessage.endsWith(')')).toBe(true);
  });

  it('格式化日志文本支持前缀与自定义长度', () => {
    const formatted = formatOssErrorText(
      { ossCode: 'NoSuchUpload', requestId: 'req-1', message: 'x'.repeat(100) },
      { prefix: 'PREFIX: ', maxLength: 80 },
    );
    expect(formatted.length).toBeLessThanOrEqual(80);
    expect(formatted.startsWith('PREFIX: ')).toBe(true);
    expect(formatted.endsWith('(ossCode=NoSuchUpload, requestId=req-1)')).toBe(true);
  });

  it('无消息时使用兜底文案', () => {
    const empty = normalizeOssError(new Error(), { fallbackMessage: '删除 OSS 对象失败' });
    expect(empty).toMatchObject({
      retryable: false,
      message: '删除 OSS 对象失败',
      logMessage: '删除 OSS 对象失败',
    });
    expect(empty.ossCode).toBeUndefined();
    expect(empty.requestId).toBeUndefined();

    expect(normalizeOssError({}).message).toBe('未知 OSS 错误');
  });

  it('按 HTTP 状态、OSS 错误码、网络错误与超时判断可重试', () => {
    expect(normalizeOssError({ status: 503, message: 'unavailable' }).retryable).toBe(true);
    expect(normalizeOssError({ statusCode: 429 }).retryable).toBe(true);
    expect(normalizeOssError({ code: 'ServiceUnavailable' }).retryable).toBe(true);
    expect(normalizeOssError({ code: 'ECONNRESET', message: 'socket closed' }).retryable).toBe(
      true,
    );
    expect(normalizeOssError(new Error('Request timed out')).retryable).toBe(true);

    expect(normalizeOssError({ status: 403, code: 'AccessDenied' }).retryable).toBe(false);
    expect(normalizeOssError({ code: 'NoSuchUpload', status: 404 }).retryable).toBe(false);
  });
});
