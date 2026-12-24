import { Test } from '@nestjs/testing';

const INVALID_ENDPOINT = 'not-a-url?token=module-secret-marker';

describe('AppConfigModule', () => {
  it('仅从校验后的配置读取 OSS 变量，非法值不会回退为 process.env 原始值', async () => {
    const previous = process.env.OSS_ENDPOINT;
    process.env.OSS_ENDPOINT = INVALID_ENDPOINT;
    try {
      // 本文件首次加载 AppConfigModule，确保 ConfigModule.forRoot 在 process.env 设置后执行校验
      const { AppConfigModule } = await import('./app-config.module');
      const { AppConfigService } = await import('./app-config.service');
      const moduleRef = await Test.createTestingModule({
        imports: [AppConfigModule],
      }).compile();
      try {
        const config = moduleRef.get(AppConfigService);
        expect(config.ossEndpoint).toBeUndefined();
        expect(config.ossServerEndpoint).toBeUndefined();
        expect(config.ossConfigValidation.issues.map((issue) => issue.variable)).toContain(
          'OSS_ENDPOINT',
        );
        expect(JSON.stringify(config.ossConfigValidation)).not.toContain(INVALID_ENDPOINT);
      } finally {
        await moduleRef.close();
      }
    } finally {
      if (previous === undefined) {
        delete process.env.OSS_ENDPOINT;
      } else {
        process.env.OSS_ENDPOINT = previous;
      }
    }
  });
});
