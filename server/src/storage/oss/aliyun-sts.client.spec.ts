import { createHmac } from 'node:crypto';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { OssTransportBufferedResponse, OssTransportRequest } from './oss-http.transport';
import type { OssResponseHeaders } from './oss-client.types';
import { AliyunStsClient, type StsHttpTransport } from './aliyun-sts.client';
import { StsClientError } from './sts-client.errors';
import type { StsClientLogger } from './sts-client.types';
import { percentEncodeRfc3986 } from './sts-protocol';

const ACCESS_KEY_ID = 'LTAI5tMockStsAccessKeyId0x4f';
const ACCESS_KEY_SECRET = 'mockStsAccessKeySecretValue123456';
const TEMP_ACCESS_KEY_ID = 'STS.tmpAccessKeyIdMarker123';
const TEMP_ACCESS_KEY_SECRET = 'temp-access-key-secret-marker';
const TEMP_SECURITY_TOKEN = 'temp-security-token-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const SESSION_NAME = 'arkiv-session-abc123';
const POLICY =
  '{"Version":"1","Statement":[{"Effect":"Allow","Action":["oss:PutObject"],"Resource":["acs:oss:*:*:arkiv-files-prod-7k2m/dev/files/session-1/abc.pdf"]}]}';
const FIXED_NOW = new Date('2026-12-24T01:02:03.456Z');
const FIXED_NONCE = 'fixed-nonce-1';

function normalizeHeaders(headers: Record<string, string> = {}): OssResponseHeaders {
  const normalized: OssResponseHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    normalized[name.toLowerCase()] = value;
  }
  return normalized;
}

function jsonResponse(
  body: unknown,
  statusCode = 200,
  headers: Record<string, string> = {},
): OssTransportBufferedResponse {
  return {
    statusCode,
    headers: normalizeHeaders(headers),
    body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'),
  };
}

interface RecordedTransport {
  transport: StsHttpTransport;
  requests: OssTransportRequest[];
}

function createTransport(
  handler: (
    request: OssTransportRequest,
    index: number,
  ) => Promise<OssTransportBufferedResponse> | OssTransportBufferedResponse,
): RecordedTransport {
  const requests: OssTransportRequest[] = [];
  return {
    requests,
    transport: {
      request: async (request) => {
        requests.push(request);
        return handler(request, requests.length - 1);
      },
    },
  };
}

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

function createLogger(): { logger: StsClientLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const record =
    (level: LogEntry['level']) =>
    (fields: Record<string, unknown>, message: string): void => {
      entries.push({ level, fields, message });
    };
  return {
    entries,
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
  };
}

function successBody(): Record<string, unknown> {
  return {
    RequestId: 'sts-request-1',
    AssumedRoleUser: {
      Arn: 'acs:sts::1234567890123456:role/arkiv-oss-upload-role/arkiv-session-abc123',
      AssumedRoleId: 'role-id-1',
    },
    Credentials: {
      AccessKeyId: TEMP_ACCESS_KEY_ID,
      AccessKeySecret: TEMP_ACCESS_KEY_SECRET,
      SecurityToken: TEMP_SECURITY_TOKEN,
      Expiration: '2026-12-24T02:02:03Z',
    },
  };
}

function computeExpectedSignature(
  params: Record<string, string>,
  method: 'GET' | 'POST',
  secret: string,
): string {
  const canonical = Object.keys(params)
    .filter((key) => key !== 'Signature')
    .sort()
    .map((key) => `${percentEncodeRfc3986(key)}=${percentEncodeRfc3986(params[key] ?? '')}`)
    .join('&');
  const stringToSign = `${method}&${percentEncodeRfc3986('/')}&${percentEncodeRfc3986(canonical)}`;
  return createHmac('sha1', `${secret}&`).update(stringToSign, 'utf8').digest('base64');
}

function parseBody(request: OssTransportRequest | undefined): Record<string, string> {
  expect(request?.body).toBeDefined();
  return Object.fromEntries(new URLSearchParams(request?.body?.toString('utf8') ?? ''));
}

describe('AliyunStsClient AssumeRole', () => {
  it('使用配置永久凭证与默认角色/有效期调用 AssumeRole，透传入参并返回临时凭证', async () => {
    const { transport, requests } = createTransport(() =>
      jsonResponse(successBody(), 200, { 'x-acs-request-id': 'header-request-id' }),
    );
    const { logger, entries } = createLogger();
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      defaultDurationSeconds: 1800,
      endpoint: 'https://sts.aliyuncs.com',
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      logger,
    });

    const result = await client.assumeRole({
      roleSessionName: SESSION_NAME,
      policy: POLICY,
    });

    expect(result).toEqual({
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
      expiration: '2026-12-24T02:02:03.000Z',
      requestId: 'sts-request-1',
      assumedRoleUser: {
        arn: 'acs:sts::1234567890123456:role/arkiv-oss-upload-role/arkiv-session-abc123',
        assumedRoleId: 'role-id-1',
      },
    });

    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request?.method).toBe('POST');
    expect(request?.url.href).toBe('https://sts.aliyuncs.com/');
    expect(request?.headers['Content-Type']).toContain('application/x-www-form-urlencoded');
    expect(request?.headers.Accept).toBe('application/json');
    const bodyText = request?.body?.toString('utf8') ?? '';
    expect(bodyText).not.toContain(ACCESS_KEY_SECRET);

    const params = parseBody(request);
    expect(params).toMatchObject({
      Action: 'AssumeRole',
      Version: '2015-04-01',
      Format: 'JSON',
      AccessKeyId: ACCESS_KEY_ID,
      SignatureMethod: 'HMAC-SHA1',
      SignatureVersion: '1.0',
      SignatureNonce: FIXED_NONCE,
      Timestamp: '2026-12-24T01:02:03Z',
      RoleArn: ROLE_ARN,
      RoleSessionName: SESSION_NAME,
      DurationSeconds: '1800',
      Policy: POLICY,
    });
    expect(params.Signature).toBe(computeExpectedSignature(params, 'POST', ACCESS_KEY_SECRET));

    // 返回值、日志不包含永久 AccessKey/Secret；日志也不包含临时凭证
    const resultJson = JSON.stringify(result);
    expect(resultJson).not.toContain(ACCESS_KEY_SECRET);
    expect(resultJson).not.toContain(ACCESS_KEY_ID);
    const logsJson = JSON.stringify(entries);
    expect(logsJson).not.toContain(ACCESS_KEY_SECRET);
    expect(logsJson).not.toContain(ACCESS_KEY_ID);
    expect(logsJson).not.toContain(TEMP_ACCESS_KEY_SECRET);
    expect(logsJson).not.toContain(TEMP_SECURITY_TOKEN);
    expect(entries.some((entry) => entry.level === 'debug')).toBe(true);
  });

  it('调用入参可覆盖角色 ARN 与有效期，并兼容 XML 成功响应', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <AssumeRoleResponse>
        <RequestId>sts-xml-request</RequestId>
        <Credentials>
          <AccessKeyId>STS.xmlKey</AccessKeyId>
          <AccessKeySecret>xml-secret</AccessKeySecret>
          <SecurityToken>xml-token</SecurityToken>
          <Expiration>2026-12-24T02:30:00Z</Expiration>
        </Credentials>
        <AssumedRoleUser>
          <Arn>acs:sts::9999999999999999:role/other-role/xml-session</Arn>
          <AssumedRoleId>xml-role-id</AssumedRoleId>
        </AssumedRoleUser>
      </AssumeRoleResponse>`;
    const { transport, requests } = createTransport(() => jsonResponse(xml));
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
    });

    const result = await client.assumeRole({
      roleArn: 'acs:ram::9999999999999999:role/other-role',
      roleSessionName: 'xml-session',
      durationSeconds: 900,
      policy: POLICY,
    });

    expect(result).toEqual({
      accessKeyId: 'STS.xmlKey',
      accessKeySecret: 'xml-secret',
      securityToken: 'xml-token',
      expiration: '2026-12-24T02:30:00.000Z',
      requestId: 'sts-xml-request',
      assumedRoleUser: {
        arn: 'acs:sts::9999999999999999:role/other-role/xml-session',
        assumedRoleId: 'xml-role-id',
      },
    });
    const params = parseBody(requests[0]);
    expect(params.RoleArn).toBe('acs:ram::9999999999999999:role/other-role');
    expect(params.DurationSeconds).toBe('900');
    expect(params.Policy).toBe(POLICY);
    expect(params.Signature).toBe(computeExpectedSignature(params, 'POST', ACCESS_KEY_SECRET));
  });

  it('STS 错误响应映射为 OSS_STS_FAILED，响应、异常与日志均脱敏', async () => {
    const sensitiveMessage = `AccessKeyId=${ACCESS_KEY_ID} AccessKeySecret=${ACCESS_KEY_SECRET} SecurityToken=temp-token-marker Signature=sig-marker Authorization=OSS ${ACCESS_KEY_ID}:sig-marker`;
    const { transport } = createTransport(() =>
      jsonResponse(
        {
          Code: 'AccessDenied',
          Message: sensitiveMessage,
          RequestId: 'sts-request-denied',
        },
        403,
      ),
    );
    const { logger, entries } = createLogger();
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      logger,
      maxRetries: 0,
    });

    const error = await client
      .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toBeInstanceOf(AppException);
    const stsError = error as StsClientError;
    expect(stsError.code).toBe(ErrorCode.OSS_STS_FAILED);
    expect(stsError.getStatus()).toBe(502);
    expect(stsError.operation).toBe('assumeRole');
    expect(stsError.ossCode).toBe('AccessDenied');
    expect(stsError.requestId).toBe('sts-request-denied');
    expect(stsError.retryable).toBe(false);
    expect(stsError.message).toContain('AccessDenied');
    expect(stsError.message).toContain('sts-request-denied');

    const serialized = JSON.stringify({
      message: stsError.message,
      details: stsError.details,
      code: stsError.code,
      stack: stsError.stack,
      error: stsError,
    });
    const logsJson = JSON.stringify(entries);
    for (const marker of [ACCESS_KEY_ID, ACCESS_KEY_SECRET, 'temp-token-marker', 'sig-marker']) {
      expect(serialized).not.toContain(marker);
      expect(logsJson).not.toContain(marker);
    }
    expect(stsError.details).toEqual({
      ossCode: 'AccessDenied',
      requestId: 'sts-request-denied',
    });
    expect(entries.some((entry) => entry.level === 'error')).toBe(true);
    expect(logsJson).toContain('OSS_STS_FAILED');
    expect(logsJson).toContain('AccessDenied');
  });

  it('可重试网络错误按退避重试；未带标签的永久密钥也会被精确擦除', async () => {
    const sleep = jest.fn(() => Promise.resolve());
    const { transport, requests } = createTransport((_request, index) => {
      if (index === 0) {
        const error = new Error(
          `connect reset: ${ACCESS_KEY_ID} / ${ACCESS_KEY_SECRET} AccessKeyId=LTAI5tShouldRedactToken`,
        ) as Error & { code?: string };
        error.code = 'ECONNRESET';
        throw error;
      }
      return jsonResponse(successBody());
    });
    const { logger, entries } = createLogger();
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      logger,
      maxRetries: 1,
      sleep,
      retryBaseDelayMs: 5,
      retryMaxDelayMs: 5,
      random: () => 0,
    });

    const result = await client.assumeRole({
      roleSessionName: SESSION_NAME,
      policy: POLICY,
    });

    expect(requests).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.accessKeyId).toBe(TEMP_ACCESS_KEY_ID);
    const logsJson = JSON.stringify(entries);
    expect(logsJson).not.toContain(ACCESS_KEY_SECRET);
    expect(logsJson).not.toContain(ACCESS_KEY_ID);
    expect(logsJson).not.toContain('LTAI5tShouldRedactToken');
    expect(logsJson).not.toContain(TEMP_ACCESS_KEY_SECRET);
    expect(logsJson).not.toContain(TEMP_SECURITY_TOKEN);
    expect(entries.some((entry) => entry.level === 'warn')).toBe(true);
  });

  it('重试耗尽后返回 OSS_STS_FAILED，且错误中不含底层敏感信息', async () => {
    const sleep = jest.fn(() => Promise.resolve());
    const { transport, requests } = createTransport(() => {
      const error = new Error(
        `request timeout AccessKeySecret=${ACCESS_KEY_SECRET} SecurityToken=raw-token-marker`,
      ) as Error & { code?: string };
      error.code = 'ETIMEDOUT';
      throw error;
    });
    const { logger, entries } = createLogger();
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      logger,
      maxRetries: 1,
      sleep,
      retryBaseDelayMs: 5,
      retryMaxDelayMs: 5,
    });

    const error = await client
      .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
      .catch((caught: unknown) => caught);

    expect(requests).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      retryable: true,
    });
    expect((error as StsClientError).getStatus()).toBe(502);
    const serialized = JSON.stringify({
      message: (error as StsClientError).message,
      details: (error as StsClientError).details,
      error,
    });
    for (const marker of [ACCESS_KEY_ID, ACCESS_KEY_SECRET, 'raw-token-marker']) {
      expect(serialized).not.toContain(marker);
      expect(JSON.stringify(entries)).not.toContain(marker);
    }
  });

  it('请求超时会中止传输并返回 OSS_STS_FAILED', async () => {
    const { transport, requests } = createTransport(
      () => new Promise<OssTransportBufferedResponse>(() => undefined),
    );
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      timeoutMs: 15,
      maxRetries: 0,
    });

    const error = await client
      .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      retryable: true,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it('忽略入参中的额外凭证字段，只使用服务端配置的永久凭证', async () => {
    const { transport, requests } = createTransport(() => jsonResponse(successBody()));
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
    });
    const injectedId = 'LTAI5tInjectedAccessKeyId';
    const injectedSecret = 'injected-secret-marker';

    const result = await client.assumeRole({
      roleSessionName: SESSION_NAME,
      policy: POLICY,
      accessKeyId: injectedId,
      accessKeySecret: injectedSecret,
    } as never);

    const params = parseBody(requests[0]);
    expect(params.AccessKeyId).toBe(ACCESS_KEY_ID);
    expect(params.Signature).toBe(computeExpectedSignature(params, 'POST', ACCESS_KEY_SECRET));
    expect(JSON.stringify(params)).not.toContain(injectedId);
    expect(JSON.stringify(params)).not.toContain(injectedSecret);
    expect(JSON.stringify(result)).not.toContain(injectedId);
    expect(JSON.stringify(result)).not.toContain(injectedSecret);
  });

  it('HTTP 503 JSON 错误按可重试处理，重试成功后返回临时凭证', async () => {
    const sleep = jest.fn(() => Promise.resolve());
    const { transport, requests } = createTransport((_request, index) => {
      if (index === 0) {
        return jsonResponse(
          {
            Code: 'ServiceUnavailable',
            Message: `temporary unavailable AccessKeySecret=${ACCESS_KEY_SECRET}`,
            RequestId: 'sts-req-503',
          },
          503,
        );
      }
      return jsonResponse(successBody());
    });
    const { logger, entries } = createLogger();
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
      logger,
      maxRetries: 1,
      sleep,
      retryBaseDelayMs: 5,
      retryMaxDelayMs: 5,
    });

    const result = await client.assumeRole({
      roleSessionName: SESSION_NAME,
      policy: POLICY,
    });

    expect(requests).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.accessKeyId).toBe(TEMP_ACCESS_KEY_ID);
    expect(JSON.stringify(entries)).not.toContain(ACCESS_KEY_SECRET);
    expect(entries.some((entry) => entry.level === 'warn')).toBe(true);
  });

  it('响应格式异常或缺少凭证字段时返回脱敏 OSS_STS_FAILED 且不透出响应体', async () => {
    const cases: Array<{ body: unknown; headers?: Record<string, string> }> = [
      {
        body: `not-json SecurityToken=bad-token-marker AccessKeySecret=${ACCESS_KEY_SECRET}`,
        headers: { 'x-acs-request-id': 'req-bad-body' },
      },
      {
        body: {
          RequestId: 'req-missing-secret',
          Credentials: {
            AccessKeyId: 'STS.partial',
            AccessKeySecret: 'partial-secret-marker',
            Expiration: 'not-a-date',
          },
        },
      },
    ];
    for (const testCase of cases) {
      const { transport } = createTransport(() =>
        jsonResponse(testCase.body, 200, testCase.headers),
      );
      const { logger, entries } = createLogger();
      const client = new AliyunStsClient({
        accessKeyId: ACCESS_KEY_ID,
        accessKeySecret: ACCESS_KEY_SECRET,
        roleArn: ROLE_ARN,
        now: () => FIXED_NOW,
        nonce: () => FIXED_NONCE,
        transport,
        logger,
      });

      const error = await client
        .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(StsClientError);
      expect(error).toMatchObject({
        code: ErrorCode.OSS_STS_FAILED,
        retryable: false,
      });
      expect((error as StsClientError).message).toContain('STS 响应格式异常');
      const serialized = JSON.stringify({
        message: (error as StsClientError).message,
        details: (error as StsClientError).details,
        error,
      });
      for (const marker of [
        ACCESS_KEY_ID,
        ACCESS_KEY_SECRET,
        'bad-token-marker',
        'partial-secret-marker',
      ]) {
        expect(serialized).not.toContain(marker);
        expect(JSON.stringify(entries)).not.toContain(marker);
      }
    }
  });

  it('入参非法时本地拒绝并映射 OSS_STS_FAILED，不发起网络请求', async () => {
    const { transport, requests } = createTransport(() => jsonResponse(successBody()));
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
    });
    const invalidInputs = [
      { roleSessionName: 'a', policy: POLICY },
      { roleSessionName: 'bad name', policy: POLICY },
      { roleSessionName: 'bad/name', policy: POLICY },
      { roleSessionName: SESSION_NAME, roleArn: 'not-an-arn', policy: POLICY },
      { roleSessionName: SESSION_NAME, durationSeconds: 899, policy: POLICY },
      { roleSessionName: SESSION_NAME, durationSeconds: 3601, policy: POLICY },
      { roleSessionName: SESSION_NAME, durationSeconds: 1800.5, policy: POLICY },
      { roleSessionName: SESSION_NAME },
      { roleSessionName: SESSION_NAME, policy: '' },
      { roleSessionName: SESSION_NAME, policy: '   ' },
      { roleSessionName: SESSION_NAME, policy: 123 },
      { roleSessionName: SESSION_NAME, policy: 'not-json' },
      { roleSessionName: SESSION_NAME, policy: '[]' },
      {
        roleSessionName: SESSION_NAME,
        policy: JSON.stringify({ Version: '1', padding: 'x'.repeat(2100) }),
      },
    ];

    for (const input of invalidInputs) {
      const error = await client.assumeRole(input as never).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(StsClientError);
      expect(error).toMatchObject({
        code: ErrorCode.OSS_STS_FAILED,
        retryable: false,
      });
      expect((error as AppException).getStatus()).toBe(502);
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain(ACCESS_KEY_ID);
      expect(serialized).not.toContain(ACCESS_KEY_SECRET);
    }
    expect(requests).toHaveLength(0);
  });

  it('Session Policy 必填：缺失、空值或非字符串均在本地拒绝且不发起请求', async () => {
    const { transport, requests } = createTransport(() => jsonResponse(successBody()));
    const client = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      nonce: () => FIXED_NONCE,
      transport,
    });

    for (const input of [
      { roleSessionName: SESSION_NAME },
      { roleSessionName: SESSION_NAME, policy: undefined },
      { roleSessionName: SESSION_NAME, policy: '' },
      { roleSessionName: SESSION_NAME, policy: '   ' },
      { roleSessionName: SESSION_NAME, policy: null },
      { roleSessionName: SESSION_NAME, policy: 123 },
    ]) {
      const error = await client.assumeRole(input as never).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(StsClientError);
      expect(error).toMatchObject({
        code: ErrorCode.OSS_STS_FAILED,
        retryable: false,
      });
      expect((error as StsClientError).message).toContain('Session Policy');
    }
    expect(requests).toHaveLength(0);
  });

  it('缺少永久配置或 Endpoint 非法时抛 STORAGE_NOT_CONFIGURED', async () => {
    const { transport, requests } = createTransport(() => jsonResponse(successBody()));

    const missingKeys = new AliyunStsClient({ roleArn: ROLE_ARN, transport });
    const missingKeysError = await missingKeys
      .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
      .catch((caught: unknown) => caught);
    expect(missingKeysError).toBeInstanceOf(AppException);
    expect(missingKeysError).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect((missingKeysError as AppException).getStatus()).toBe(503);

    const insecureEndpoint = new AliyunStsClient({
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      roleArn: ROLE_ARN,
      endpoint: 'http://sts.aliyuncs.com',
      transport,
    });
    const endpointError = await insecureEndpoint
      .assumeRole({ roleSessionName: SESSION_NAME, policy: POLICY })
      .catch((caught: unknown) => caught);
    expect(endpointError).toBeInstanceOf(AppException);
    expect(endpointError).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });

    const directSecret = JSON.stringify([missingKeysError, endpointError]);
    expect(directSecret).not.toContain(ACCESS_KEY_ID);
    expect(directSecret).not.toContain(ACCESS_KEY_SECRET);
    expect(requests).toHaveLength(0);
  });
});
