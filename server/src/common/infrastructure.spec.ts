import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';

describe('后端基础设施集成', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // 健康检查依赖 system_settings 中的当前存储模式，重置为未配置（默认 LOCAL）以保持用例独立
    await app.get(PrismaService).systemSetting.deleteMany();
  });

  it('GET /api/health 返回 200 与检查结果，带安全头与 requestId', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .set('x-request-id', 'test-req-123');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
      storage: { mode: 'LOCAL', ready: true },
    });
    expect(res.headers['x-request-id']).toBe('test-req-123');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /api/config/public 返回前端运行时配置且不含敏感字段', async () => {
    const res = await request(app.getHttpServer()).get('/api/config/public');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      maxFileSize: 10737418240,
      chunkSize: 5242880,
      uploadMaxFiles: 3,
      uploadChunkConcurrency: 3,
      uploadChunkRetry: 3,
      pageSize: 20,
    });
    expect(Object.keys(res.body as object).sort()).toEqual(
      [
        'chunkSize',
        'maxFileSize',
        'pageSize',
        'uploadChunkConcurrency',
        'uploadChunkRetry',
        'uploadMaxFiles',
      ].sort(),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/DATABASE_URL|password|arkiv:/);
  });

  it('未知接口返回统一 404 JSON', async () => {
    const res = await request(app.getHttpServer()).get('/api/not-exists');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND', message: '接口或资源不存在' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('非法 JSON 请求体返回统一错误体', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/not-exists')
      .set('Content-Type', 'application/json')
      .send('{bad-json');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'BAD_REQUEST' });
  });
});
