import { Injectable, type DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { AppConfigService } from '../../config/app-config.service';
import { StsFakeClient } from '../../test-utils/sts-fake.client';
import { AliyunStsClient, type StsHttpTransport } from './aliyun-sts.client';
import { STS_CLIENT, type StsClient } from './sts-client.types';
import { InjectStsClient } from './sts-client.types';
import { createStsClientFromConfig, StsModule } from './sts.module';

const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const ACCESS_KEY_ID = 'LTAI5tModuleAccessKeyId';
const ACCESS_KEY_SECRET = 'module-access-key-secret-marker';

@Injectable()
class StsConsumer {
  constructor(@InjectStsClient() readonly client: StsClient) {}
}

function createConfigStub(overrides: Record<string, unknown> = {}): AppConfigService {
  return {
    ossAccessKeyId: ACCESS_KEY_ID,
    ossAccessKeySecret: ACCESS_KEY_SECRET,
    ossRoleArn: ROLE_ARN,
    ossStsDurationSeconds: 1800,
    ...overrides,
  } as unknown as AppConfigService;
}

async function createModule(config: AppConfigService): Promise<{
  moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  consumer: StsConsumer;
}> {
  const configModule: DynamicModule = {
    global: true,
    module: class MockConfigModule {},
    providers: [{ provide: AppConfigService, useValue: config }],
    exports: [AppConfigService],
  };
  const moduleRef = await Test.createTestingModule({
    imports: [configModule, StsModule],
    providers: [StsConsumer],
  }).compile();
  return { moduleRef, consumer: moduleRef.get(StsConsumer) };
}

describe('StsModule 注入令牌与工厂', () => {
  it('通过 STS_CLIENT / @InjectStsClient 注入客户端，工厂使用服务端配置', async () => {
    const { moduleRef, consumer } = await createModule(createConfigStub());
    const client = moduleRef.get<StsClient>(STS_CLIENT);

    expect(client).toBeInstanceOf(AliyunStsClient);
    expect(consumer.client).toBe(client);

    const requests: Parameters<StsHttpTransport['request']>[0][] = [];
    const transport: StsHttpTransport = {
      request: (request) => {
        requests.push(request);
        return Promise.resolve({
          statusCode: 200,
          headers: { 'x-acs-request-id': 'module-req-1' },
          body: Buffer.from(
            JSON.stringify({
              RequestId: 'module-req-1',
              Credentials: {
                AccessKeyId: 'STS.moduleKey',
                AccessKeySecret: 'module-temp-secret',
                SecurityToken: 'module-token',
                Expiration: '2026-12-24T02:00:00Z',
              },
            }),
          ),
        });
      },
    };
    const configured = createStsClientFromConfig(createConfigStub(), {
      transport,
      now: () => new Date('2026-12-24T01:00:00.000Z'),
      nonce: () => 'module-nonce',
    });
    const result = await configured.assumeRole({
      roleSessionName: 'module-session',
      policy: '{"Version":"1","Statement":[]}',
    });
    expect(result).toMatchObject({
      accessKeyId: 'STS.moduleKey',
      expiration: '2026-12-24T02:00:00.000Z',
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.href).toBe('https://sts.aliyuncs.com/');
    expect(requests[0]?.body?.toString('utf8')).toContain(
      'RoleArn=acs%3Aram%3A%3A1234567890123456%3Arole%2Farkiv-oss-upload-role',
    );
    expect(requests[0]?.body?.toString('utf8')).toContain('DurationSeconds=1800');
    await moduleRef.close();
  });

  it('缺少永久配置时模块仍可启动，调用抛 STORAGE_NOT_CONFIGURED', async () => {
    const { moduleRef, consumer } = await createModule(
      createConfigStub({
        ossAccessKeyId: undefined,
        ossAccessKeySecret: undefined,
      }),
    );
    const error = await consumer.client
      .assumeRole({ roleSessionName: 'module-session', policy: '{"Version":"1","Statement":[]}' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect((error as AppException).getStatus()).toBe(503);
    expect(JSON.stringify(error)).not.toContain(ACCESS_KEY_ID);
    expect(JSON.stringify(error)).not.toContain(ACCESS_KEY_SECRET);
    await moduleRef.close();
  });

  it('StsFakeClient 可通过 STS_CLIENT 令牌替换真实客户端驱动测试', async () => {
    const fake = new StsFakeClient();
    const moduleRef = await Test.createTestingModule({
      providers: [StsConsumer, { provide: STS_CLIENT, useValue: fake }],
    }).compile();
    const consumer = moduleRef.get(StsConsumer);
    expect(consumer.client).toBe(fake);
    await expect(
      consumer.client.assumeRole({
        roleSessionName: 'fake-session',
        policy: '{"Version":"1","Statement":[]}',
      }),
    ).resolves.toMatchObject({ accessKeyId: 'STS.fakeAccessKeyId1' });
    expect(fake.calls).toHaveLength(1);
    await moduleRef.close();
  });
});
