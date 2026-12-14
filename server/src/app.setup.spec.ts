import { Body, Controller, Get, Module, Post, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Request } from 'express';
import { AddressInfo } from 'node:net';
import { configureApplication } from './app.setup';

@Controller()
class ProbeController {
  @Get('probe')
  getProbe(@Req() req: Request): { cookies: Record<string, string> } {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
    return { cookies };
  }

  @Post('json')
  postJson(@Body() body: unknown): { body: unknown } {
    return { body };
  }

  @Post('raw')
  async postRaw(@Req() req: Request): Promise<{ size: number; contentType: string | undefined }> {
    let size = 0;
    for await (const chunk of req) {
      size += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
    }
    return { size, contentType: req.headers['content-type'] };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('configureApplication', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
      bodyParser: false,
      logger: false,
    });
    configureApplication(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('设置 /api 前缀、接入 cookie-parser 并关闭 x-powered-by', async () => {
    const response = await fetch(`${baseUrl}/api/probe`, {
      headers: { Cookie: 'arkiv_session=test-token; extra=1' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('x-powered-by')).toBeNull();
    expect(await response.json()).toEqual({
      cookies: { arkiv_session: 'test-token', extra: '1' },
    });

    const withoutPrefix = await fetch(`${baseUrl}/probe`);
    expect(withoutPrefix.status).toBe(404);
  });

  it('正常解析小体积 JSON 请求体', async () => {
    const response = await fetch(`${baseUrl}/api/json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hello: '世界' }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ body: { hello: '世界' } });
  });

  it('超出结构化请求体上限的 JSON 返回 413，超过上限的原始二进制流不受影响', async () => {
    const oversizedJson = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024 + 100) });
    const jsonResponse = await fetch(`${baseUrl}/api/json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedJson,
    });
    expect(jsonResponse.status).toBe(413);

    const rawSize = 3 * 1024 * 1024;
    const rawResponse = await fetch(`${baseUrl}/api/raw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(rawSize),
    });

    expect(rawResponse.status).toBe(201);
    expect(await rawResponse.json()).toEqual({
      size: rawSize,
      contentType: 'application/octet-stream',
    });
  });
});
