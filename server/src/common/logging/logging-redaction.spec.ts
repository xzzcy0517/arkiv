import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { buildPinoHttpOptions } from './logging.module';
import {
  LOG_REDACT_PATHS,
  LOG_ERROR_REASON_MAX_LENGTH,
  redactLogLine,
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

  it('Error 消息/堆栈中的 .env 内容、签名 URL 与凭证文本在实际 pino 输出中也被脱敏', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const envContent = [
      `OSS_ACCESS_KEY_ID=${SECRET_ACCESS_KEY_ID}`,
      `OSS_ACCESS_KEY_SECRET=${SECRET_ACCESS_KEY_SECRET}`,
      `OSS_SECURITY_TOKEN=${SECURITY_TOKEN}`,
      `DATABASE_URL=mysql://arkiv:${DB_PASSWORD}@127.0.0.1:3306/arkiv`,
    ].join('\n');
    const error = new Error(
      [
        '启动失败：环境变量内容如下',
        envContent,
        `签名地址：${SIGNED_URL}`,
        `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
        `Cookie: ${COOKIE_VALUE}`,
      ].join('\n'),
    );

    logger.error(error, '读取配置失败');
    const output = lines.join('');
    for (const secret of ALL_SECRETS) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain(REDACTED_VALUE);
    expect(output).toContain('OSS_ACCESS_KEY_SECRET=[REDACTED]');
    expect(output).not.toContain('mysql://arkiv:');
    expect(output).toContain('mysql://***');
    const parsed = JSON.parse(output.trim()) as Record<string, unknown>;
    expect(parsed.msg).toBe('读取配置失败');
    expect(JSON.stringify(parsed.err)).not.toContain('LTAI');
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

  it('child logger 绑定字段（含签名 URL、嵌套驼峰密码与密钥）在实际 pino 输出中也被脱敏', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const child = logger.child({
      url: SIGNED_URL,
      oldPassword: 'child-old-password-secret',
      nested: {
        confirmPassword: 'child-confirm-password-secret',
        clientSecret: 'child-client-secret',
        apiToken: 'child-api-token',
        clientSecretKey: 'child-client-secret-key',
        headers: {
          cookie: COOKIE_VALUE,
          'x-oss-security-token': X_OSS_SECURITY_TOKEN,
        },
      },
      headers: {
        authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
        cookie: COOKIE_VALUE,
      },
      note: 'Cookie: "child-binding-quoted-secret" child-binding-tail-secret',
      storageType: 'OSS',
      sessionId: 'child-binding-session-1',
    });
    child.info(
      {
        fileId: '99',
        objectKey: 'arkiv/files/child-binding-session-1/random.pdf',
        outcome: 'success',
        durationMs: 12,
      },
      'child logger 日志',
    );

    const output = lines.join('');
    for (const secret of [
      ...ALL_SECRETS,
      'child-old-password-secret',
      'child-confirm-password-secret',
      'child-client-secret',
      'child-client-secret-key',
      'child-api-token',
      'child-binding-quoted-secret',
      'child-binding-tail-secret',
    ]) {
      expect(output).not.toContain(secret);
    }
    const parsed = JSON.parse(output.trim()) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      storageType: 'OSS',
      sessionId: 'child-binding-session-1',
      fileId: '99',
      objectKey: 'arkiv/files/child-binding-session-1/random.pdf',
      outcome: 'success',
      durationMs: 12,
      msg: 'child logger 日志',
    });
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

  it('pino-http 请求内业务日志含 requestId 与关键字段，且不泄漏 Cookie/Authorization/请求体/签名参数', async () => {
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
    app.post('/api/uploads/:sessionId/parts/0', (req, res) => {
      req.log.info(
        {
          storageType: 'OSS',
          sessionId: req.params.sessionId,
          objectKey: 'arkiv/files/session-obs/random.bin',
          operation: 'reportOssPart',
          outcome: 'success',
          durationMs: 8,
        },
        'OSS 分片上报完成',
      );
      res.status(200).json({ ok: true });
    });

    await request(app)
      .post(
        `/api/uploads/session-obs/parts/0?Signature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}`,
      )
      .set('x-request-id', 'req-observable-http-1')
      .set('Cookie', COOKIE_VALUE)
      .set('Authorization', `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`)
      .set('x-oss-security-token', X_OSS_SECURITY_TOKEN)
      .send({ chunk: CHUNK_BODY_SECRET });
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
      CHUNK_BODY_SECRET,
    ]) {
      expect(output).not.toContain(secret);
    }
    const lines = output
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const businessLog = lines.find((line) => line.msg === 'OSS 分片上报完成');
    expect(businessLog).toMatchObject({
      requestId: 'req-observable-http-1',
      storageType: 'OSS',
      sessionId: 'session-obs',
      objectKey: 'arkiv/files/session-obs/random.bin',
      operation: 'reportOssPart',
      outcome: 'success',
      durationMs: 8,
    });
    expect(businessLog).not.toHaveProperty('body');
    expect(businessLog?.req).toMatchObject({
      id: 'req-observable-http-1',
      method: 'POST',
      url: '/api/uploads/session-obs/parts/0?Signature=[REDACTED]&OSSAccessKeyId=[REDACTED]',
    });
    expect(businessLog?.req).not.toHaveProperty('headers');
    expect(businessLog?.req).not.toHaveProperty('body');
  });

  it('pino 输出含 User-Agent: Cookie:/Authorization: 与转义引号时每行均为合法 JSON 且不泄漏尾串', () => {
    const lines: string[] = [];
    const logger = createLogger(lines);
    const tailSecrets = [
      'ua-cookie-tail-secret-1',
      'quoted-cookie-tail-secret-2',
      'quoted-message-tail-secret-3',
      'error-message-tail-secret-4',
      'auth-quoted-tail-secret-5',
    ];

    logger.info(
      {
        storageType: 'OSS',
        sessionId: 'json-line-session-1',
        objectKey: 'arkiv/files/json-line-session-1/random.bin',
        outcome: 'success',
        durationMs: 6,
        nested: {
          Cookie: `arkiv_session=${tailSecrets[0]}; theme=dark`,
          Authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
          note: `User-Agent: Cookie: "quoted\\"${tailSecrets[1]}" ${tailSecrets[2]}`,
        },
      },
      `User-Agent: Cookie: ${tailSecrets[0]}`,
    );
    logger.warn(
      {
        note: `Cookie: "quoted\\"${tailSecrets[1]}" ${tailSecrets[2]}`,
      },
      `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE} "auth\\"${tailSecrets[4]}"`,
    );
    logger.error(
      Object.assign(
        new Error(
          [
            `User-Agent: Cookie: "abc\\"${tailSecrets[1]}" ${tailSecrets[3]}`,
            `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
            `Cookie: ${COOKIE_VALUE}`,
          ].join('\n'),
        ),
        {
          nested: {
            headers: {
              Cookie: `a=${tailSecrets[0]}`,
              'x-oss-security-token': X_OSS_SECURITY_TOKEN,
            },
            note: `Authorization: Bearer "quoted\\"${tailSecrets[4]}"`,
          },
        },
      ),
      `请求失败 Cookie: "escaped\\"${tailSecrets[2]}"`,
    );

    const output = lines.join('');
    const parsedLines = output
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(parsedLines).toHaveLength(3);
    for (const secret of [...ALL_SECRETS, ...tailSecrets]) {
      expect(output).not.toContain(secret);
    }
    expect(parsedLines[0]).toMatchObject({
      storageType: 'OSS',
      sessionId: 'json-line-session-1',
      objectKey: 'arkiv/files/json-line-session-1/random.bin',
      outcome: 'success',
      durationMs: 6,
    });
    expect(typeof parsedLines[0]?.level).toBe('number');
    expect(typeof parsedLines[0]?.time).toBe('number');
    expect(typeof parsedLines[0]?.msg).toBe('string');
    expect(output).toContain(REDACTED_VALUE);
  });

  it('pino-http 输出含 User-Agent: Cookie: 与转义引号时每行可 JSON.parse 且不泄漏', async () => {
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
    const uaCookieSecret = 'http-ua-cookie-secret-1';
    const quotedTailSecret = 'http-quoted-tail-secret-2';
    app.get('/api/log-json', (req, res) => {
      req.log.info(
        {
          storageType: 'OSS',
          sessionId: 'http-json-session-1',
          objectKey: 'arkiv/files/http-json-session-1/random.bin',
          outcome: 'success',
          durationMs: 9,
          nested: {
            headers: {
              Cookie: `arkiv_session=${COOKIE_VALUE}`,
              authorization: `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`,
            },
            note: `User-Agent: Cookie: "quoted\\"${quotedTailSecret}" tail`,
          },
        },
        `Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE} "escaped\\"${quotedTailSecret}"`,
      );
      res.json({ ok: true });
    });

    await request(app)
      .get(`/api/log-json?Signature=${SIGNATURE}&OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}`)
      .set('x-request-id', 'req-json-line-http-1')
      .set('User-Agent', `Cookie: ${uaCookieSecret}`)
      .set('Cookie', COOKIE_VALUE)
      .set('Authorization', `OSS ${SECRET_ACCESS_KEY_ID}:${AUTHORIZATION_SIGNATURE}`)
      .set('x-oss-security-token', X_OSS_SECURITY_TOKEN);
    await new Promise((resolve) => setImmediate(resolve));

    const output = capture.lines.join('');
    for (const secret of [...ALL_SECRETS, uaCookieSecret, quotedTailSecret]) {
      expect(output).not.toContain(secret);
    }
    const parsedLines = output
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(parsedLines.length).toBeGreaterThanOrEqual(2);
    const businessLog = parsedLines.find((line) => line.sessionId === 'http-json-session-1');
    expect(businessLog).toMatchObject({
      requestId: 'req-json-line-http-1',
      storageType: 'OSS',
      sessionId: 'http-json-session-1',
      objectKey: 'arkiv/files/http-json-session-1/random.bin',
      outcome: 'success',
      durationMs: 9,
    });
    expect(businessLog?.nested).toMatchObject({ headers: REDACTED_VALUE });
    expect(JSON.stringify(businessLog?.nested)).not.toContain('cookie');
    expect(JSON.stringify(businessLog?.nested)).not.toContain('authorization');
    expect(typeof businessLog?.level).toBe('number');
    expect(typeof businessLog?.time).toBe('number');
  });

  it('redactLogLine 对非 JSON 与损坏 JSON 行安全兜底', () => {
    const broken = redactLogLine('{"level":30,"msg":"Cookie: broken-json-secret\n');
    const parsedBroken = JSON.parse(broken) as Record<string, unknown>;
    expect(parsedBroken).toMatchObject({ level: 50 });
    expect(broken).not.toContain('broken-json-secret');
    expect(broken.endsWith('\n')).toBe(true);

    const plain = redactLogLine('Cookie: plain-text-secret\n');
    expect(plain).toBe(`Cookie: ${REDACTED_VALUE}\n`);
    expect(plain).not.toContain('plain-text-secret');

    const valid = redactLogLine(
      JSON.stringify({
        level: 30,
        time: 1798076000000,
        msg: '正常日志',
        storageType: 'OSS',
        sessionId: 's-1',
      }),
    );
    expect(JSON.parse(valid)).toEqual({
      level: 30,
      time: 1798076000000,
      msg: '正常日志',
      storageType: 'OSS',
      sessionId: 's-1',
    });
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
