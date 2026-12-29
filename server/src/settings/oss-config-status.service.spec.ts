import http from 'node:http';
import https from 'node:https';
import { ConfigService } from '@nestjs/config';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { OSS_REQUIRED_VARIABLES, StorageMode } from '../config/oss-config';
import { OssConfigStatusService } from './oss-config-status.service';
import { SystemSettingsService } from './system-settings.service';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const ACCESS_KEY_ID = 'LTAI5tTestAccessKeyIdMarkerOnlyForTests';
const ACCESS_KEY_SECRET = 'test-access-key-secret-marker-never-serialize';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';

const VALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: 'arkiv-files-prod-7k2m',
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
  OSS_ACCESS_KEY_ID: ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

const SNAPSHOT_KEYS = [
  'accessKeyConfigured',
  'bucket',
  'cdnDomain',
  'customDomain',
  'internalEndpointConfigured',
  'region',
  'roleArn',
  'roleArnConfigured',
  'serverEndpoint',
  'serverEndpointType',
  'signedUrlDomain',
  'uploadPrefix',
  'useInternalEndpoint',
];

function createConfig(
  overrides: Record<string, string | undefined> = {},
  options: { withOss?: boolean } = {},
): AppConfigService {
  const raw: Record<string, string> = {
    DATABASE_URL,
    ...(options.withOss === false ? {} : VALID_OSS_ENV),
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete raw[key];
    } else {
      raw[key] = value;
    }
  }
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
  // 与生产 AppConfigModule 保持一致：仅使用校验后的配置，避免回退读取 process.env 中由 .env 加载的原始值
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

function createSettingsStub(mode: StorageMode): {
  getStorageMode: jest.Mock<Promise<StorageMode>, []>;
  settings: SystemSettingsService;
} {
  const getStorageMode = jest.fn<Promise<StorageMode>, []>().mockResolvedValue(mode);
  return {
    getStorageMode,
    settings: { getStorageMode } as unknown as SystemSettingsService,
  };
}

function assertNoTestSecrets(value: unknown): void {
  const serialized = JSON.stringify(value);
  expect(serialized).not.toContain(ACCESS_KEY_ID);
  expect(serialized).not.toContain(ACCESS_KEY_SECRET);
  expect(serialized).not.toContain('securityToken');
  expect(serialized).not.toContain('security-token');
  expect(serialized).not.toContain('Signature=');
}

describe('OssConfigStatusService', () => {
  it('完整合法配置且当前模式为 OSS 时就绪，快照字段完整且不含密钥', async () => {
    const { getStorageMode, settings } = createSettingsStub('OSS');
    const service = new OssConfigStatusService(createConfig(), settings);

    const status = await service.getStatus();

    expect(getStorageMode).toHaveBeenCalledTimes(1);
    expect(status).toEqual({
      mode: 'OSS',
      ready: true,
      oss: {
        complete: true,
        valid: true,
        missingVariables: [],
        issues: [],
        snapshot: {
          region: 'oss-cn-shenzhen',
          bucket: 'arkiv-files-prod-7k2m',
          serverEndpointType: 'EXTERNAL',
          serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
          useInternalEndpoint: false,
          internalEndpointConfigured: true,
          customDomain: 'https://oss.iwujiang.cc',
          cdnDomain: null,
          signedUrlDomain: 'https://oss.iwujiang.cc',
          uploadPrefix: 'dev/',
          accessKeyConfigured: true,
          roleArn: ROLE_ARN,
          roleArnConfigured: true,
        },
      },
    });
    expect(Object.keys(status.oss.snapshot).sort()).toEqual(SNAPSHOT_KEYS);
    expect(service.checkOssConfig()).toEqual({
      complete: true,
      valid: true,
      missingVariables: [],
      issues: [],
    });
    expect(JSON.stringify(status)).toContain(ROLE_ARN);
    assertNoTestSecrets(status);
  });

  it('LOCAL 模式缺少全部 OSS 配置时仍就绪，缺失变量只返回变量名', async () => {
    const config = createConfig({}, { withOss: false });
    const localService = new OssConfigStatusService(config, createSettingsStub('LOCAL').settings);

    const localStatus = await localService.getStatus();

    expect(localStatus).toEqual({
      mode: 'LOCAL',
      ready: true,
      oss: {
        complete: false,
        valid: true,
        missingVariables: [...OSS_REQUIRED_VARIABLES],
        issues: [],
        snapshot: {
          region: null,
          bucket: null,
          serverEndpointType: 'EXTERNAL',
          serverEndpoint: null,
          useInternalEndpoint: false,
          internalEndpointConfigured: false,
          customDomain: null,
          cdnDomain: null,
          signedUrlDomain: null,
          uploadPrefix: 'dev/',
          accessKeyConfigured: false,
          roleArn: null,
          roleArnConfigured: false,
        },
      },
    });
    assertNoTestSecrets(localStatus);

    const ossService = new OssConfigStatusService(config, createSettingsStub('OSS').settings);
    const ossStatus = await ossService.getStatus();
    expect(ossStatus.mode).toBe('OSS');
    expect(ossStatus.ready).toBe(false);
    expect(ossStatus.oss.complete).toBe(false);
    expect(ossStatus.oss.valid).toBe(true);
    expect(ossStatus.oss.missingVariables).toEqual([...OSS_REQUIRED_VARIABLES]);
    expect(ossStatus.oss.issues).toEqual([]);
  });

  it('缺项时标记不完整，快照仅显示未配置，缺失列表按变量名输出', async () => {
    const config = createConfig({
      OSS_BUCKET: undefined,
      OSS_ACCESS_KEY_SECRET: undefined,
      OSS_ROLE_ARN: undefined,
    });
    const service = new OssConfigStatusService(config, createSettingsStub('OSS').settings);

    const status = await service.getStatus();

    expect(status.ready).toBe(false);
    expect(status.oss).toMatchObject({
      complete: false,
      valid: true,
      missingVariables: ['OSS_BUCKET', 'OSS_ACCESS_KEY_SECRET', 'OSS_ROLE_ARN'],
      issues: [],
    });
    expect(status.oss.snapshot).toMatchObject({
      region: 'oss-cn-shenzhen',
      bucket: null,
      serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
      customDomain: 'https://oss.iwujiang.cc',
      cdnDomain: null,
      signedUrlDomain: 'https://oss.iwujiang.cc',
      uploadPrefix: 'dev/',
      accessKeyConfigured: false,
      roleArn: null,
      roleArnConfigured: false,
    });
    assertNoTestSecrets(status);
  });

  it('AccessKey 标识非法时仅报告规则与未配置，不泄露非法值', async () => {
    const invalidId = 'invalid access key id value';
    const config = createConfig({ OSS_ACCESS_KEY_ID: invalidId });
    const service = new OssConfigStatusService(config, createSettingsStub('OSS').settings);

    const status = await service.getStatus();

    expect(status.ready).toBe(false);
    expect(status.oss).toMatchObject({
      complete: false,
      valid: false,
      missingVariables: [],
      issues: [{ variable: 'OSS_ACCESS_KEY_ID', rule: '不能包含空白或控制字符' }],
    });
    expect(status.oss.snapshot.accessKeyConfigured).toBe(false);
    expect(JSON.stringify(status)).not.toContain(invalidId);
    assertNoTestSecrets(status);
  });

  it('格式非法时列出变量名与规则且不泄露配置值，LOCAL 仍就绪而 OSS 不就绪', async () => {
    const invalidEndpoint = `not-a-url?token=${ACCESS_KEY_SECRET}`;
    const config = createConfig({
      OSS_REGION: 'OSS CN Shenzhen',
      OSS_BUCKET: 'Arkiv_Files',
      OSS_ENDPOINT: invalidEndpoint,
      OSS_INTERNAL_ENDPOINT: `invalid-internal-${ACCESS_KEY_SECRET}`,
      OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc',
      OSS_CDN_DOMAIN: 'http://cdn.iwujiang.cc',
      OSS_ROLE_ARN: 'not-an-arn',
      OSS_UPLOAD_PREFIX: '../evil',
      OSS_STS_DURATION_SECONDS: '899',
      OSS_SIGNED_URL_TTL_SECONDS: '86401',
    });

    const localStatus = await new OssConfigStatusService(
      config,
      createSettingsStub('LOCAL').settings,
    ).getStatus();

    expect(localStatus.mode).toBe('LOCAL');
    expect(localStatus.ready).toBe(true);
    expect(localStatus.oss.complete).toBe(false);
    expect(localStatus.oss.valid).toBe(false);
    expect(localStatus.oss.missingVariables).toEqual([]);
    expect(localStatus.oss.issues.map((issue) => issue.variable)).toEqual([
      'OSS_REGION',
      'OSS_BUCKET',
      'OSS_ENDPOINT',
      'OSS_CUSTOM_DOMAIN',
      'OSS_CDN_DOMAIN',
      'OSS_ROLE_ARN',
      'OSS_INTERNAL_ENDPOINT',
      'OSS_UPLOAD_PREFIX',
      'OSS_STS_DURATION_SECONDS',
      'OSS_SIGNED_URL_TTL_SECONDS',
    ]);
    for (const issue of localStatus.oss.issues) {
      expect(issue.rule.length).toBeGreaterThan(0);
    }
    expect(localStatus.oss.snapshot).toEqual({
      region: null,
      bucket: null,
      serverEndpointType: 'EXTERNAL',
      serverEndpoint: null,
      useInternalEndpoint: false,
      internalEndpointConfigured: false,
      customDomain: null,
      cdnDomain: null,
      signedUrlDomain: null,
      uploadPrefix: 'dev/',
      accessKeyConfigured: true,
      roleArn: null,
      roleArnConfigured: false,
    });
    const serialized = JSON.stringify(localStatus);
    expect(serialized).not.toContain(invalidEndpoint);
    expect(serialized).not.toContain('Arkiv_Files');
    assertNoTestSecrets(localStatus);

    const ossStatus = await new OssConfigStatusService(
      config,
      createSettingsStub('OSS').settings,
    ).getStatus();
    expect(ossStatus.ready).toBe(false);
    expect(ossStatus.oss.complete).toBe(false);
    expect(ossStatus.oss.valid).toBe(false);
  });

  it('开启 OSS_USE_INTERNAL_ENDPOINT 但缺少或非法内网 Endpoint 时不就绪且快照标明内网', async () => {
    const missingConfig = createConfig({
      OSS_USE_INTERNAL_ENDPOINT: 'true',
      OSS_INTERNAL_ENDPOINT: undefined,
    });
    const missingStatus = await new OssConfigStatusService(
      missingConfig,
      createSettingsStub('OSS').settings,
    ).getStatus();

    expect(missingStatus.ready).toBe(false);
    expect(missingStatus.oss).toMatchObject({
      complete: false,
      valid: false,
      missingVariables: [],
      issues: [
        {
          variable: 'OSS_INTERNAL_ENDPOINT',
          rule: '启用 OSS_USE_INTERNAL_ENDPOINT 时必须配置合法的内网 Endpoint http/https URL',
        },
      ],
    });
    expect(missingStatus.oss.snapshot).toMatchObject({
      serverEndpointType: 'INTERNAL',
      serverEndpoint: null,
      useInternalEndpoint: true,
      internalEndpointConfigured: false,
      customDomain: 'https://oss.iwujiang.cc',
    });
    assertNoTestSecrets(missingStatus);

    const invalidConfig = createConfig({
      OSS_USE_INTERNAL_ENDPOINT: 'true',
      OSS_INTERNAL_ENDPOINT: 'ftp://internal.example.test',
    });
    const invalidStatus = await new OssConfigStatusService(
      invalidConfig,
      createSettingsStub('OSS').settings,
    ).getStatus();

    expect(invalidStatus.ready).toBe(false);
    expect(invalidStatus.oss.valid).toBe(false);
    expect(invalidStatus.oss.issues.map((issue) => issue.variable)).toEqual([
      'OSS_INTERNAL_ENDPOINT',
    ]);
    expect(invalidStatus.oss.snapshot).toMatchObject({
      serverEndpointType: 'INTERNAL',
      serverEndpoint: null,
      useInternalEndpoint: true,
      internalEndpointConfigured: false,
    });
    expect(JSON.stringify(invalidStatus)).not.toContain('ftp://internal.example.test');
  });

  it('内网开关开启且内网 Endpoint 合法时服务端使用内网 Endpoint，配置仍就绪', async () => {
    const service = new OssConfigStatusService(
      createConfig({ OSS_USE_INTERNAL_ENDPOINT: 'true' }),
      createSettingsStub('OSS').settings,
    );

    const status = await service.getStatus();

    expect(status.ready).toBe(true);
    expect(status.oss.complete).toBe(true);
    expect(status.oss.snapshot).toEqual({
      region: 'oss-cn-shenzhen',
      bucket: 'arkiv-files-prod-7k2m',
      serverEndpointType: 'INTERNAL',
      serverEndpoint: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
      useInternalEndpoint: true,
      internalEndpointConfigured: true,
      customDomain: 'https://oss.iwujiang.cc',
      cdnDomain: null,
      signedUrlDomain: 'https://oss.iwujiang.cc',
      uploadPrefix: 'dev/',
      accessKeyConfigured: true,
      roleArn: ROLE_ARN,
      roleArnConfigured: true,
    });
    assertNoTestSecrets(status);
  });

  it('配置 OSS_CDN_DOMAIN 时快照返回 CDN 域名与生效签名域名，未配置时回退自定义域名', async () => {
    const cdnService = new OssConfigStatusService(
      createConfig({ OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc' }),
      createSettingsStub('OSS').settings,
    );
    const cdnStatus = await cdnService.getStatus();
    expect(cdnStatus.ready).toBe(true);
    expect(cdnStatus.oss.snapshot).toMatchObject({
      customDomain: 'https://oss.iwujiang.cc',
      cdnDomain: 'https://cdn.iwujiang.cc',
      signedUrlDomain: 'https://cdn.iwujiang.cc',
    });
    assertNoTestSecrets(cdnStatus);

    const invalidService = new OssConfigStatusService(
      createConfig({ OSS_CDN_DOMAIN: 'http://cdn.iwujiang.cc' }),
      createSettingsStub('OSS').settings,
    );
    const invalidStatus = await invalidService.getStatus();
    expect(invalidStatus.ready).toBe(false);
    expect(invalidStatus.oss.valid).toBe(false);
    expect(invalidStatus.oss.issues).toEqual([
      {
        variable: 'OSS_CDN_DOMAIN',
        rule: '必须是合法的 HTTPS 地址且不带结尾 /（不包含路径、查询或认证信息）',
      },
    ]);
    expect(invalidStatus.oss.snapshot).toMatchObject({
      customDomain: 'https://oss.iwujiang.cc',
      cdnDomain: null,
      signedUrlDomain: 'https://oss.iwujiang.cc',
    });
    expect(JSON.stringify(invalidStatus)).not.toContain('http://cdn.iwujiang.cc');
  });

  it('上传前缀在快照中使用规范化结果', () => {
    const service = new OssConfigStatusService(
      createConfig({ OSS_UPLOAD_PREFIX: '/custom/prefix' }),
      createSettingsStub('LOCAL').settings,
    );
    expect(service.getSnapshot().uploadPrefix).toBe('custom/prefix/');
  });

  it('getStatusForMode 不读取数据库，按传入模式计算就绪状态', () => {
    const { getStorageMode, settings } = createSettingsStub('LOCAL');
    const service = new OssConfigStatusService(createConfig({}, { withOss: false }), settings);

    const localStatus = service.getStatusForMode('LOCAL');
    const ossStatus = service.getStatusForMode('OSS');

    expect(localStatus.mode).toBe('LOCAL');
    expect(localStatus.ready).toBe(true);
    expect(ossStatus.mode).toBe('OSS');
    expect(ossStatus.ready).toBe(false);
    expect(getStorageMode).not.toHaveBeenCalled();
  });

  it('检查、快照与状态读取不触发任何 OSS/STS 网络调用', async () => {
    const httpSpy = jest.spyOn(http, 'request');
    const httpsSpy = jest.spyOn(https, 'request');
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    try {
      const service = new OssConfigStatusService(
        createConfig(),
        createSettingsStub('OSS').settings,
      );
      service.checkOssConfig();
      service.getSnapshot();
      service.getStatusForMode('OSS');
      await service.getStatus();

      expect(httpSpy).not.toHaveBeenCalled();
      expect(httpsSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      httpSpy.mockRestore();
      httpsSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});
