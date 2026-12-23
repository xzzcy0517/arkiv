import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { buildPinoHttpOptions } from './logging.module';
import {
  LOG_REDACT_PATHS,
  LOG_ERROR_REASON_MAX_LENGTH,
  redactLogValue,
  sanitizeLogErrorReason,
} from './log-redaction';
import { REDACTED_VALUE, redactSensitiveUrl } from './redact';

function createCapture(): { write: Writable; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { write: stream, lines };
}

function createLogger(lines: string[]): pino.Logger {
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  const options = buildPinoHttpOptions({ nodeEnv: 'development', logLevel: 'info' });
  return pino({ ...options, level: 'info' }, stream);
}

const SECRET_ACCESS_KEY_ID = 'LTAI5tMockPermanentAccessKeyId123';
const SECRET_ACCESS_KEY_SECRET = 'mockPermanentAccessKeySecret123456';
const TEMP_ACCESS_KEY_ID = 'STS.mockTemporaryAccessKeyId123';
const TEMP_ACCESS_KEY_SECRET = 'mockTemporaryAccessKeySecret123456';
const SECURITY_TOKEN = 'CAISmockSecurityTokenValue123456';
const X_OSS_SECURITY_TOKEN = 'CAISmockXossSecurityTokenValue';
const SIGNATURE = 'mockUrlSignatureValue456';
const AUTHORIZATION_SIGNATURE = 'mockAuthorizationSignatureValue';
const COOKIE_VALUE = 'arkiv_session=mockCookieValue789';
const SET_COOKIE_VALUE = 'arkiv_session=mockSetCookieValue789; Path=/; HttpOnly';
const CHUNK_BODY_SECRET = 'mockChunkBodySecretContent';
const ENV_SECRET = 'mockEnvSecretValue123';
const ENV_FILE_SECRET = 'mockEnvFileSecretValue456';
const DB_PASSWORD = 'mockDbPasswordValue';

const SIGNED_URL =
  `https://oss.iwujiang.cc/arkiv/files/random-object.pdf?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
  `&Expires=1735000000&Signature=${SIGNATURE}&security-token=${SECURITY_TOKEN}` +
  `&x-oss-signature=${SIGNATURE}&x-oss-credential=${TEMP_ACCESS_KEY_ID}%2F20261224%2Fcn-shenzhen%2Foss%2Faliyun_v4_request`;

const ALL_SECRETS = [
  SECRET_ACCESS_KEY_ID,
  SECRET_ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_ID,
  TEMP_ACCESS_KEY_SECRET,
  SECURITY_TOKEN,
  X_OSS_SECURITY_TOKEN,
  SIGNATURE,
  AUTHORIZATION_SIGNATURE,
  'mockCookieValue789',
  'mockSetCookieValue789',
  CHUNK_BODY_SECRET,
  ENV_SECRET,
  ENV_FILE_SECRET,
  DB_PASSWORD,
];

describe('结构化日志脱敏与 OSS 可观测字段', () => {
  it('日志中的凭证、SecurityToken、签名 URL、Authorization、Cookie、请求体与环境变量均被脱敏', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const error = Object.assign(
      new Error(
        [
          'OSS upload failed',
          `AccessKeyId=${SECRET_ACCESS_KEY_ID}`,
          `AccessKeySecret=${SECRET_ACCESS_KEY_SECRET}`,
          `SecurityToken=${SECURITY_TOKEN}`,
          `url=${SIGNED_URL}`,
          `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
          `Cookie: ${COOKIE_VALUE}`,
        ].join('\n'),
      ),
      {
        accessKeyId: TEMP_ACCESS_KEY_ID,
        accessKeySecret: TEMP_ACCESS_KEY_SECRET,
        SecurityToken: SECURITY_TOKEN,
        headers: {
          authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
          cookie: COOKIE_VALUE,
          'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        },
        response: {
          headers: { 'set-cookie': SET_COOKIE_VALUE },
          data: { url: SIGNED_URL, SecurityToken: SECURITY_TOKEN },
        },
        cause: new Error(
          `底层错误 Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
        ),
      },
    );

    logger.error(
      {
        accessKeyId: TEMP_ACCESS_KEY_ID,
        AccessKeyId: SECRET_ACCESS_KEY_ID,
        AccessKeySecret: SECRET_ACCESS_KEY_SECRET,
        SecurityToken: SECURITY_TOKEN,
        securityToken: SECURITY_TOKEN,
        'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        Authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
        authorization: `Bearer ${AUTHORIZATION_SIGNATURE}`,
        cookie: COOKIE_VALUE,
        Cookie: COOKIE_VALUE,
        'set-cookie': SET_COOKIE_VALUE,
        signedUrl: SIGNED_URL,
        url: SIGNED_URL,
        temporaryCredentials: {
          accessKeyId: TEMP_ACCESS_KEY_ID,
          accessKeySecret: TEMP_ACCESS_KEY_SECRET,
          securityToken: SECURITY_TOKEN,
        },
        OSSAccessKeyId: TEMP_ACCESS_KEY_ID,
        Signature: SIGNATURE,
        'x-oss-signature': SIGNATURE,
        'x-oss-credential': `${TEMP_ACCESS_KEY_ID}/20261224/cn-shenzhen/oss/aliyun_v4_request`,
        'x-oss-access-key-id': TEMP_ACCESS_KEY_ID,
        headers: {
          authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
          cookie: COOKIE_VALUE,
          'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        },
        rawHeaders: ['authorization', `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`],
        body: { chunk: CHUNK_BODY_SECRET },
        chunkBody: CHUNK_BODY_SECRET,
        chunkData: Buffer.from(CHUNK_BODY_SECRET),
        env: {
          OSS_ACCESS_KEY_ID: SECRET_ACCESS_KEY_ID,
          OSS_ACCESS_KEY_SECRET: SECRET_ACCESS_KEY_SECRET,
          DATABASE_URL: `mysql://arkiv:${DB_PASSWORD}@localhost/arkiv`,
        },
        envFile: `OSS_ACCESS_KEY_SECRET=${ENV_FILE_SECRET}\nDATABASE_URL=mysql://arkiv:${DB_PASSWORD}@localhost/arkiv`,
        err: error,
        nestedError: error,
      },
      `请求失败 url=${SIGNED_URL} Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
    );

    const output = lines.join('');
    for (const secret of ALL_SECRETS) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain(REDACTED_VALUE);
    expect(output).toContain('OSS upload failed');
    expect(output).not.toContain('mockPermanentAccessKey');
    expect(output).not.toContain('x-oss-security-token":"CAIS');
  });

  it('直接传入 Error 对象时消息、堆栈与附加字段均脱敏', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const error = Object.assign(
      new Error(`Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`),
      {
        headers: { cookie: COOKIE_VALUE, 'x-oss-security-token': X_OSS_SECURITY_TOKEN },
        AccessKeySecret: SECRET_ACCESS_KEY_SECRET,
        SecurityToken: SECURITY_TOKEN,
      },
    );

    logger.error(error, `上传失败 url=${SIGNED_URL}`);

    const output = lines.join('');
    for (const secret of ALL_SECRETS) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('"type":"Error"');
    expect(output).toContain('"headers":"[REDACTED]"');
    expect(output).not.toContain('x-oss-security-token":"CAIS');
  });

  it('错误类普通对象与子 logger 绑定字段中的敏感信息也被脱敏', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const child = logger.child({
      Authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
      headers: { cookie: COOKIE_VALUE, 'x-oss-security-token': X_OSS_SECURITY_TOKEN },
      'x-oss-security-token': X_OSS_SECURITY_TOKEN,
      storageType: 'OSS',
      sessionId: 'child-session-1',
    });
    child.info(
      {
        fileId: '7',
        objectKey: 'arkiv/files/child-session-1/random.bin',
        err: {
          message: `上传失败 ${SIGNED_URL}`,
          headers: { authorization: `Bearer ${AUTHORIZATION_SIGNATURE}` },
          config: { headers: { cookie: COOKIE_VALUE } },
          accessKeySecret: SECRET_ACCESS_KEY_SECRET,
        },
      },
      `错误详情 ${SIGNED_URL}`,
    );

    const output = lines.join('');
    for (const secret of ALL_SECRETS) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('"storageType":"OSS"');
    expect(output).toContain('"sessionId":"child-session-1"');
    expect(output).toContain('"fileId":"7"');
    expect(output).toContain('"objectKey":"arkiv/files/child-session-1/random.bin"');
  });

  it('允许 storageType/sessionId/fileId/objectKey/requestId 与结果耗时正常输出', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    logger.info(
      {
        storageType: 'OSS',
        sessionId: 'session-observable-1',
        fileId: '12345',
        objectKey: 'arkiv/files/session-observable-1/random-key.pdf',
        requestId: 'req-observable-1',
        outcome: 'success',
        durationMs: 37,
      },
      '上传完成',
    );

    const output = lines.join('');
    const parsed = JSON.parse(output.trim().split('\n')[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({
      storageType: 'OSS',
      sessionId: 'session-observable-1',
      fileId: '12345',
      objectKey: 'arkiv/files/session-observable-1/random-key.pdf',
      requestId: 'req-observable-1',
      outcome: 'success',
      durationMs: 37,
      msg: '上传完成',
    });
  });

  it('请求日志序列化器不输出带签名查询参数的 URL、请求头与请求体', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const fakeReq = {
      id: 'req-serializer-1',
      method: 'GET',
      url: `/api/files/1/signed-url?purpose=preview&Signature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}&security-token=${SECURITY_TOKEN}&x-oss-signature=${SIGNATURE}&x-oss-credential=${TEMP_ACCESS_KEY_ID}%2F20261224%2Fcn-shenzhen%2Foss%2Faliyun_v4_request&Expires=1735000000`,
      originalUrl: `/api/files/1/signed-url?purpose=preview&Signature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}&security-token=${SECURITY_TOKEN}&x-oss-signature=${SIGNATURE}&x-oss-credential=${TEMP_ACCESS_KEY_ID}%2F20261224%2Fcn-shenzhen%2Foss%2Faliyun_v4_request&Expires=1735000000`,
      headers: {
        cookie: COOKIE_VALUE,
        authorization: `Bearer ${AUTHORIZATION_SIGNATURE}`,
        'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        'user-agent': 'jest-agent',
      },
      body: { chunk: CHUNK_BODY_SECRET },
    };

    logger.info(
      { req: fakeReq, res: { statusCode: 200, headers: { 'set-cookie': SET_COOKIE_VALUE } } },
      '请求',
    );

    const output = lines.join('');
    for (const secret of [
      SIGNATURE,
      TEMP_ACCESS_KEY_ID,
      SECURITY_TOKEN,
      AUTHORIZATION_SIGNATURE,
      COOKIE_VALUE,
      SET_COOKIE_VALUE,
      CHUNK_BODY_SECRET,
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('/api/files/1/signed-url?purpose=preview');
    expect(output).toContain('Expires=1735000000');
    expect(output).toContain('Signature=[REDACTED]');
    expect(output).toContain('OSSAccessKeyId=[REDACTED]');
    expect(output).toContain('req-serializer-1');
    expect(output).toContain('jest-agent');
  });

  it('pino-http 请求日志中间件不会写入带签名查询参数的 URL 或敏感请求头', async () => {
    const capture = createCapture();
    const app = express();
    const options = buildPinoHttpOptions({ nodeEnv: 'development', logLevel: 'info' });
    app.use(
      pinoHttp(
        {
          ...options,
          level: 'info',
        },
        capture.write,
      ),
    );
    app.get('/api/files/1/signed-url', (_req, res) => {
      res.json({ ok: true });
    });

    await request(app)
      .get(
        `/api/files/1/signed-url?purpose=preview&Signature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
          `&security-token=${SECURITY_TOKEN}&x-oss-signature=${SIGNATURE}&Expires=1735000000`,
      )
      .set('x-request-id', 'req-middleware-1')
      .set('Cookie', COOKIE_VALUE)
      .set('Authorization', `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`)
      .set('x-oss-security-token', X_OSS_SECURITY_TOKEN)
      .expect(200);
    await new Promise((resolve) => setImmediate(resolve));

    const output = capture.lines.join('');
    for (const secret of [
      SIGNATURE,
      TEMP_ACCESS_KEY_ID,
      SECURITY_TOKEN,
      SECRET_ACCESS_KEY_ID,
      AUTHORIZATION_SIGNATURE,
      COOKIE_VALUE,
      X_OSS_SECURITY_TOKEN,
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('/api/files/1/signed-url?purpose=preview');
    expect(output).toContain('Signature=[REDACTED]');
    expect(output).toContain('req-middleware-1');
    expect(output).toContain('"statusCode":200');
  });

  it('URL 脱敏兼容编码键名、用户信息与片段，同时保留非敏感参数', () => {
    const redacted = redactSensitiveUrl(
      `https://user:${DB_PASSWORD}@oss.iwujiang.cc/arkiv/a.pdf?purpose=preview&Expires=1735000000` +
        `&%53ignature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
        `&x-oss-security-token=${X_OSS_SECURITY_TOKEN}` +
        `#access_token=${SECURITY_TOKEN}`,
    );
    for (const secret of [
      DB_PASSWORD,
      SIGNATURE,
      TEMP_ACCESS_KEY_ID,
      X_OSS_SECURITY_TOKEN,
      SECURITY_TOKEN,
    ]) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted).toContain('purpose=preview');
    expect(redacted).toContain('Expires=1735000000');
    expect(redacted).toContain(`%53ignature=${REDACTED_VALUE}`);
    expect(redacted).toContain(`OSSAccessKeyId=${REDACTED_VALUE}`);
    expect(redacted).toContain(`user:${REDACTED_VALUE}@`);
  });

  it('内置 pino redact 规则显式覆盖 OSS 凭证、请求头/体与环境变量字段', () => {
    expect(LOG_REDACT_PATHS).toEqual(
      expect.arrayContaining([
        'AccessKeyId',
        'AccessKeySecret',
        'SecurityToken',
        'x-oss-security-token',
        'x-oss-signature',
        'x-oss-credential',
        'OSSAccessKeyId',
        'Signature',
        'authorization',
        'cookie',
        'set-cookie',
        'headers',
        'body',
        'env',
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ]),
    );
  });

  it('清理失败原因脱敏并截断，结构化值递归脱敏不泄漏', () => {
    const longReason =
      `清理失败 ${'x'.repeat(700)}\n` +
      `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE} url=${SIGNED_URL}`;
    const sanitized = sanitizeLogErrorReason(longReason);
    expect(sanitized.length).toBeLessThanOrEqual(LOG_ERROR_REASON_MAX_LENGTH);
    expect(sanitized.endsWith('…')).toBe(true);
    for (const secret of [
      SECRET_ACCESS_KEY_ID,
      AUTHORIZATION_SIGNATURE,
      SIGNATURE,
      TEMP_ACCESS_KEY_ID,
      SECURITY_TOKEN,
    ]) {
      expect(sanitized).not.toContain(secret);
    }
    expect(sanitizeLogErrorReason('  多行\n错误  ')).toBe('多行 错误');

    const value = redactLogValue({
      ok: 'keep',
      nested: {
        'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        url: SIGNED_URL,
        error: new Error(`Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`),
      },
      list: [`cookie=${COOKIE_VALUE}`, { securityToken: SECURITY_TOKEN }],
    });
    const serialized = JSON.stringify(value);
    for (const secret of ALL_SECRETS) {
      expect(serialized).not.toContain(secret);
    }
    expect(value.ok).toBe('keep');
  });
});
