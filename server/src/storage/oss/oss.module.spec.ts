import { Injectable, type DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { AppConfigService } from '../../config/app-config.service';
import type { OssHttpTransport } from './oss-http.transport';
import { AliyunOssClient } from './aliyun-oss.client';
import { InjectOssClient, OSS_CLIENT, type OssClient } from './oss-client.types';
import { createOssClientFromConfig, OssModule } from './oss.module';
import { OssFakeClient } from '../../test-utils/oss-fake.client';

@Injectable()
class OssConsumer {
  constructor(@InjectOssClient() readonly client: OssClient) {}
}

function createConfigStub(overrides: Record<string, unknown> = {}): AppConfigService {
  return {
    ossBucket: 'arkiv-files-prod-7k2m',
    ossServerEndpoint: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
    ossAccessKeyId: 'test-access-key-id',
    ossAccessKeySecret: 'test-access-key-secret',
    ...overrides,
  } as unknown as AppConfigService;
}

async function createModule(config: AppConfigService): Promise<{
  moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  consumer: OssConsumer;
}> {
  const configModule: DynamicModule = {
    global: true,
    module: class MockConfigModule {},
    providers: [{ provide: AppConfigService, useValue: config }],
    exports: [AppConfigService],
  };
  const moduleRef = await Test.createTestingModule({
    imports: [configModule, OssModule],
    providers: [OssConsumer],
  }).compile();
  return { moduleRef, consumer: moduleRef.get(OssConsumer) };
}

describe('OssModule 注入令牌与工厂', () => {
  it('通过 OSS_CLIENT / @InjectOssClient 注入客户端，工厂使用配置选定的 Endpoint', async () => {
    const { moduleRef, consumer } = await createModule(createConfigStub());
    const client = moduleRef.get<OssClient>(OSS_CLIENT);

    expect(client).toBeInstanceOf(AliyunOssClient);
    expect(consumer.client).toBe(client);

    const hosts: string[] = [];
    const transport: OssHttpTransport = {
      request: (request) => {
        hosts.push(request.url.hostname);
        return Promise.resolve({
          statusCode: 200,
          headers: {
            'content-length': '0',
            'content-type': 'application/octet-stream',
            'x-oss-request-id': 'req-module-1',
          },
          body: Buffer.alloc(0),
        });
      },
      openStream: () => Promise.reject(new Error('not used')),
    };
    const configuredClient = createOssClientFromConfig(createConfigStub(), { transport });
    const head = await configuredClient.headObject({ objectKey: 'dev/a.pdf' });
    expect(head).toMatchObject({ contentLength: 0, requestId: 'req-module-1' });
    expect(hosts).toEqual(['arkiv-files-prod-7k2m.oss-cn-shenzhen-internal.aliyuncs.com']);
    await moduleRef.close();
  });

  it('OSS 配置缺失时 OssModule 仍可启动，操作抛 STORAGE_NOT_CONFIGURED', async () => {
    const { moduleRef, consumer } = await createModule(
      createConfigStub({
        ossBucket: undefined,
        ossServerEndpoint: undefined,
        ossAccessKeyId: undefined,
        ossAccessKeySecret: undefined,
      }),
    );
    const error = await consumer.client
      .headObject({ objectKey: 'dev/a.pdf' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect((error as AppException).getStatus()).toBe(503);
    await moduleRef.close();
  });

  it('OssFakeClient 可通过 OSS_CLIENT 令牌替换真实客户端驱动测试', async () => {
    const fake = new OssFakeClient({ bucket: 'fake-bucket' });
    fake.seedObject({ objectKey: 'dev/a.txt', content: 'fake', contentType: 'text/plain' });
    const moduleRef = await Test.createTestingModule({
      providers: [OssConsumer, { provide: OSS_CLIENT, useValue: fake }],
    }).compile();
    const consumer = moduleRef.get(OssConsumer);
    expect(consumer.client).toBe(fake);
    await expect(consumer.client.headObject({ objectKey: 'dev/a.txt' })).resolves.toMatchObject({
      contentLength: 4,
    });
    await moduleRef.close();
  });
});
