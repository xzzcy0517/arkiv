import { Writable } from 'node:stream';
import pino from 'pino';
import { buildPinoHttpOptions } from './logging.module';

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

describe('结构化日志脱敏与序列化', () => {
  const options = buildPinoHttpOptions({ nodeEnv: 'development', logLevel: 'info' });

  it('密码、令牌、Cookie 等敏感字段被脱敏', () => {
    const capture = createCapture();
    const logger = pino({ ...options, level: 'info' }, capture.write);
    logger.info(
      {
        password: 'secret-password',
        oldPassword: 'old-secret',
        newPassword: 'new-secret',
        initialPassword: 'init-secret',
        token: 'token-secret',
        tokenHash: 'hash-secret',
        cookie: 'cookie-secret',
        nested: { password: 'nested-secret' },
      },
      '测试脱敏',
    );
    const output = capture.lines.join('');
    for (const secret of [
      'secret-password',
      'old-secret',
      'new-secret',
      'init-secret',
      'token-secret',
      'hash-secret',
      'cookie-secret',
      'nested-secret',
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[REDACTED]');
  });

  it('请求序列化器不记录 Cookie、Authorization 与请求体', () => {
    const capture = createCapture();
    const logger = pino(options, capture.write);
    const fakeReq = {
      id: 'req-123',
      method: 'POST',
      url: '/api/auth/login',
      originalUrl: '/api/auth/login?x=1',
      headers: {
        cookie: 'arkiv_session=plain-token',
        authorization: 'Bearer plain-token',
        'user-agent': 'jest',
      },
      body: { username: 'admin', password: 'body-password' },
    };
    logger.info({ req: fakeReq, res: { statusCode: 200, headers: { 'set-cookie': 'x' } } }, '请求');
    const output = capture.lines.join('');
    expect(output).not.toContain('plain-token');
    expect(output).not.toContain('body-password');
    expect(output).toContain('/api/auth/login?x=1');
    expect(output).toContain('jest');
    expect(output).toContain('req-123');
  });
});
