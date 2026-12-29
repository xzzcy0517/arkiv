import { Injectable, type DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { AppConfigService } from '../../config/app-config.service';
import type { OssHttpTransport } from './oss-http.transport';
import { AliyunOssClient } from './aliyun-oss.client';
import { InjectOssClient, OSS_CLIENT, type OssClient } from './oss-client.types';
import {
  InjectOssSignedUrlSigner,
  OSS_SIGNED_URL_SIGNER,
  OssSignedUrlService,
  type OssSignedUrlSigner,
} from './oss-signed-url';
import { createOssClientFromConfig, OssModule } from './oss.module';
import { STS_CLIENT } from './sts-client.types';
import { OssFakeClient } from '../../test-utils/oss-fake.client';
import { OssFakeSignedUrlSigner } from '../../test-utils/oss-fake.signed-url';
import { StsFakeClient } from '../../test-utils/sts-fake.client';

@Injectable()
class OssConsumer {
  constructor(@InjectOssClient() readonly client: OssClient) {}
}

@Injectable()
class SignedUrlConsumer {
  constructor(@InjectOssSignedUrlSigner() readonly signer: OssSignedUrlSigner) {}
}

function createConfigStub(overrides: Record<string, unknown> = {}): AppConfigService {
  return {
    ossBucket: 'arkiv-files-prod-7k2m',
    ossServerEndpoint: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
    ossAccessKeyId: 'test-access-key-id',
    ossAccessKeySecret: 'test-access-key-secret',
    ossRoleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
    ossStsDurationSeconds: 3600,
    ossCustomDomain: 'https://oss.iwujiang.cc',
    ossCdnDomain: undefined,
    ossSignedUrlDomain: 'https://oss.iwujiang.cc',
    ossSignedUrlTtlSeconds: 600,
    ...overrides,
  } as unknown as AppConfigService;
}

async function createModule(config: AppConfigService): Promise<{
  moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  consumer: OssConsumer;
  signerConsumer: SignedUrlConsumer;
}> {
  const configModule: DynamicModule = {
    global: true,
    module: class MockConfigModule {},
    providers: [{ provide: AppConfigService, useValue: config }],
    exports: [AppConfigService],
  };
  const moduleRef = await Test.createTestingModule({
    imports: [configModule, OssModule],
    providers: [OssConsumer, SignedUrlConsumer],
  }).compile();
  return {
    moduleRef,
    consumer: moduleRef.get(OssConsumer),
    signerConsumer: moduleRef.get(SignedUrlConsumer),
  };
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

  it('OSS_SIGNED_URL_SIGNER 使用签名域名（配置 OSS_CDN_DOMAIN 时为 CDN），上传域名仍为 OSS_CUSTOM_DOMAIN', async () => {
    const fakeSts = new StsFakeClient({
      accessKeyId: 'STS.moduleCdnTempKey',
      accessKeySecret: 'module-cdn-temp-secret',
      securityToken: 'module-cdn-temp-token',
      expiration: () => new Date(Date.now() + 3_600_000).toISOString(),
    });
    const configModule: DynamicModule = {
      global: true,
      module: class MockConfigModule {},
      providers: [
        {
          provide: AppConfigService,
          useValue: createConfigStub({
            ossCdnDomain: 'https://cdn.iwujiang.cc',
            ossSignedUrlDomain: 'https://cdn.iwujiang.cc',
          }),
        },
      ],
      exports: [AppConfigService],
    };
    const moduleRef = await Test.createTestingModule({
      imports: [configModule, OssModule],
      providers: [SignedUrlConsumer],
    })
      .overrideProvider(STS_CLIENT)
      .useValue(fakeSts)
      .compile();
    const signer = moduleRef.get<SignedUrlConsumer>(SignedUrlConsumer).signer;
    const signed = await signer.createSignedUrl({
      objectKey: 'dev/files/cdn.pdf',
      purpose: 'preview',
    });
    const url = new URL(signed.url);
    expect(url.origin).toBe('https://cdn.iwujiang.cc');
    expect(url.host).toBe('cdn.iwujiang.cc');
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

  it('通过 OSS_SIGNED_URL_SIGNER 注入 STS 签名 URL 服务，并可用假实现替换', async () => {
    const fakeSts = new StsFakeClient({
      accessKeyId: 'STS.moduleTempKey',
      accessKeySecret: 'module-temp-secret',
      securityToken: 'module-temp-token',
      expiration: () => new Date(Date.now() + 3_600_000).toISOString(),
    });
    const configModule: DynamicModule = {
      global: true,
      module: class MockConfigModule {},
      providers: [{ provide: AppConfigService, useValue: createConfigStub() }],
      exports: [AppConfigService],
    };
    const moduleRef = await Test.createTestingModule({
      imports: [configModule, OssModule],
      providers: [SignedUrlConsumer],
    })
      .overrideProvider(STS_CLIENT)
      .useValue(fakeSts)
      .compile();
    const signer = moduleRef.get<OssSignedUrlSigner>(OSS_SIGNED_URL_SIGNER);
    const signerConsumer = moduleRef.get(SignedUrlConsumer);
    expect(signer).toBeInstanceOf(OssSignedUrlService);
    expect(signerConsumer.signer).toBe(signer);

    const signed = await signerConsumer.signer.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
    });
    const url = new URL(signed.url);
    expect(url.protocol).toBe('https:');
    expect(url.host).toBe('oss.iwujiang.cc');
    expect(url.searchParams.get('OSSAccessKeyId')).toBe('STS.moduleTempKey');
    expect(url.searchParams.get('security-token')).toBe('module-temp-token');
    expect(url.searchParams.get('Expires')).toBeDefined();
    expect(fakeSts.calls).toHaveLength(1);
    expect(fakeSts.calls[0]?.input.policy).toContain(
      'acs:oss:*:*:arkiv-files-prod-7k2m/dev/files/a.pdf',
    );
    await moduleRef.close();

    const fake = new OssFakeSignedUrlSigner({ baseUrl: 'https://fake.example' });
    const fakeModule = await Test.createTestingModule({
      providers: [SignedUrlConsumer, { provide: OSS_SIGNED_URL_SIGNER, useValue: fake }],
    }).compile();
    const fakeConsumer = fakeModule.get(SignedUrlConsumer);
    expect(fakeConsumer.signer).toBe(fake);
    const fakeResult = await fakeConsumer.signer.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'download',
      fileName: '报告.pdf',
    });
    expect(fakeResult.url).toContain('https://fake.example/');
    expect(fake.calls).toHaveLength(1);
    await fakeModule.close();
  });
});
