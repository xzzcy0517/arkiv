import { ConfigService } from '@nestjs/config';
import { AppConfigService } from './app-config.service';
import { ValidatedEnv, validateEnvironment } from './env.validation';
import {
  isOssConfigReady,
  normalizeOssUploadPrefix,
  OSS_REQUIRED_VARIABLES,
  parseOssConfig,
  validateOssConfig,
} from './oss-config';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const ACCESS_KEY_ID = 'test-access-key-id-example';
const ACCESS_KEY_SECRET = 'test-access-key-secret-marker';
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

function baseEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return { DATABASE_URL, ...overrides };
}

function createAppConfig(raw: Record<string, string>): AppConfigService {
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
  return new AppConfigService(configService);
}

describe('OSS 配置解析与校验', () => {
  it('本地模式缺少全部 OSS 配置时正常通过且不阻止启动', () => {
    const env = validateEnvironment(baseEnv());
    const validation = env.OSS_CONFIG_VALIDATION;

    expect(validation.valid).toBe(true);
    expect(validation.complete).toBe(false);
    expect(validation.issues).toEqual([]);
    expect(validation.missingVariables).toEqual([...OSS_REQUIRED_VARIABLES]);
    expect(isOssConfigReady(validation, 'LOCAL')).toBe(true);
    expect(isOssConfigReady(validation, 'OSS')).toBe(false);
    expect(env.OSS_UPLOAD_PREFIX).toBe('dev/');
    expect(env.OSS_USE_INTERNAL_ENDPOINT).toBe(false);
    expect(env.OSS_STS_DURATION_SECONDS).toBe(3600);
    expect(env.OSS_SIGNED_URL_TTL_SECONDS).toBe(3600);
  });

  it('合法 OSS 配置通过并返回规范化后的配置', () => {
    const env = validateEnvironment(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com/',
        OSS_UPLOAD_PREFIX: '/dev',
      }),
    );

    expect(env.OSS_REGION).toBe('oss-cn-shenzhen');
    expect(env.OSS_BUCKET).toBe('arkiv-files-prod-7k2m');
    expect(env.OSS_ENDPOINT).toBe('https://oss-cn-shenzhen.aliyuncs.com');
    expect(env.OSS_INTERNAL_ENDPOINT).toBe('https://oss-cn-shenzhen-internal.aliyuncs.com');
    expect(env.OSS_USE_INTERNAL_ENDPOINT).toBe(false);
    expect(env.OSS_CUSTOM_DOMAIN).toBe('https://oss.iwujiang.cc');
    expect(env.OSS_CDN_DOMAIN).toBeUndefined();
    expect(env.OSS_ACCESS_KEY_ID).toBe(ACCESS_KEY_ID);
    expect(env.OSS_ACCESS_KEY_SECRET).toBe(ACCESS_KEY_SECRET);
    expect(env.OSS_ROLE_ARN).toBe(ROLE_ARN);
    expect(env.OSS_UPLOAD_PREFIX).toBe('dev/');
    expect(env.OSS_CONFIG_VALIDATION).toEqual({
      complete: true,
      valid: true,
      missingVariables: [],
      issues: [],
    });
    expect(isOssConfigReady(env.OSS_CONFIG_VALIDATION, 'OSS')).toBe(true);
  });

  it('本地模式提供了非法 OSS 配置时不阻止启动但报告问题', () => {
    const env = validateEnvironment(
      baseEnv({
        OSS_ENDPOINT: 'ftp://invalid-endpoint',
        OSS_CUSTOM_DOMAIN: 'http://oss.iwujiang.cc',
        OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
      }),
    );

    expect(env.OSS_CONFIG_VALIDATION.valid).toBe(false);
    expect(env.OSS_CONFIG_VALIDATION.issues.map((issue) => issue.variable)).toEqual([
      'OSS_ENDPOINT',
      'OSS_CUSTOM_DOMAIN',
    ]);
    expect(isOssConfigReady(env.OSS_CONFIG_VALIDATION, 'LOCAL')).toBe(true);
    expect(env.OSS_ACCESS_KEY_SECRET).toBe(ACCESS_KEY_SECRET);
    expect(JSON.stringify(env.OSS_CONFIG_VALIDATION)).not.toContain(ACCESS_KEY_SECRET);
  });

  it('OSS 模式缺少必填项时标记不完整且不就绪', () => {
    const raw = baseEnv({ ...VALID_OSS_ENV });
    delete raw.OSS_BUCKET;
    delete raw.OSS_ACCESS_KEY_SECRET;
    delete raw.OSS_ROLE_ARN;

    const validation = validateOssConfig(raw);

    expect(validation.valid).toBe(true);
    expect(validation.complete).toBe(false);
    expect(validation.issues).toEqual([]);
    expect(validation.missingVariables).toEqual([
      'OSS_BUCKET',
      'OSS_ACCESS_KEY_SECRET',
      'OSS_ROLE_ARN',
    ]);
    expect(isOssConfigReady(validation, 'OSS')).toBe(false);
  });

  it('OSS_CDN_DOMAIN 可选：合法 HTTPS origin 生效，未配置回退 OSS_CUSTOM_DOMAIN，非法则 OSS 不就绪', () => {
    const configured = createAppConfig(
      baseEnv({ ...VALID_OSS_ENV, OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc' }),
    );
    expect(configured.ossCustomDomain).toBe('https://oss.iwujiang.cc');
    expect(configured.ossCdnDomain).toBe('https://cdn.iwujiang.cc');
    expect(configured.ossSignedUrlDomain).toBe('https://cdn.iwujiang.cc');
    expect(configured.ossConfigValidation.complete).toBe(true);
    expect(configured.isOssConfigReady('OSS')).toBe(true);

    const fallback = createAppConfig(baseEnv({ ...VALID_OSS_ENV }));
    expect(fallback.ossCdnDomain).toBeUndefined();
    expect(fallback.ossSignedUrlDomain).toBe('https://oss.iwujiang.cc');

    const blank = validateEnvironment(baseEnv({ ...VALID_OSS_ENV, OSS_CDN_DOMAIN: '   ' }));
    expect(blank.OSS_CDN_DOMAIN).toBeUndefined();

    const invalidCdnDomains = [
      'http://cdn.iwujiang.cc',
      'https://cdn.iwujiang.cc/',
      'https://cdn.iwujiang.cc/files',
      'https://cdn.iwujiang.cc?x=1',
      'https://user:pass@cdn.iwujiang.cc',
      'not-a-url',
    ];
    for (const cdnDomain of invalidCdnDomains) {
      const validation = validateOssConfig(
        baseEnv({ ...VALID_OSS_ENV, OSS_CDN_DOMAIN: cdnDomain }),
      );
      expect(validation.valid).toBe(false);
      expect(validation.complete).toBe(false);
      expect(validation.missingVariables).toEqual([]);
      expect(validation.issues).toEqual([
        {
          variable: 'OSS_CDN_DOMAIN',
          rule: '必须是合法的 HTTPS 地址且不带结尾 /（不包含路径、查询或认证信息）',
        },
      ]);
      expect(JSON.stringify(validation)).not.toContain(cdnDomain);
    }
  });

  it('非法 URL 被拒绝且错误信息不回显配置值', () => {
    const badEndpoint = `not-a-url?token=${ACCESS_KEY_SECRET}`;
    const validation = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_ENDPOINT: badEndpoint,
      OSS_INTERNAL_ENDPOINT: 'ftp://internal.example.com',
    });

    expect(validation.valid).toBe(false);
    expect(validation.complete).toBe(false);
    expect(validation.issues.map((issue) => issue.variable)).toEqual([
      'OSS_ENDPOINT',
      'OSS_INTERNAL_ENDPOINT',
    ]);
    const serialized = JSON.stringify(validation);
    expect(serialized).not.toContain(badEndpoint);
    expect(serialized).not.toContain(ACCESS_KEY_SECRET);
    expect(serialized).not.toContain(ACCESS_KEY_ID);
  });

  it('非法 Bucket、Region 与 Role ARN 被拒绝', () => {
    const validation = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_REGION: 'OSS CN Shenzhen',
      OSS_BUCKET: 'Arkiv_Files',
      OSS_ROLE_ARN: 'not-an-arn',
    });

    expect(validation.complete).toBe(false);
    expect(validation.issues.map((issue) => issue.variable)).toEqual([
      'OSS_REGION',
      'OSS_BUCKET',
      'OSS_ROLE_ARN',
    ]);
    for (const issue of validation.issues) {
      expect(issue.rule.length).toBeGreaterThan(0);
    }
  });

  it('OSS_CUSTOM_DOMAIN 必须为 HTTPS 且不带结尾斜杠、路径或查询', () => {
    const invalidDomains = [
      'http://oss.iwujiang.cc',
      'https://oss.iwujiang.cc/',
      'https://oss.iwujiang.cc/files',
      'https://oss.iwujiang.cc?x=1',
      'https://user:pass@oss.iwujiang.cc',
    ];

    for (const customDomain of invalidDomains) {
      const validation = validateOssConfig({
        ...baseEnv(),
        ...VALID_OSS_ENV,
        OSS_CUSTOM_DOMAIN: customDomain,
      });
      expect(validation.valid).toBe(false);
      expect(validation.issues.map((issue) => issue.variable)).toContain('OSS_CUSTOM_DOMAIN');
      expect(JSON.stringify(validation)).not.toContain(customDomain);
    }

    const valid = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_CUSTOM_DOMAIN: 'https://oss.iwujiang.cc',
    });
    expect(valid.complete).toBe(true);
  });

  it('OSS_UPLOAD_PREFIX 规范化并拒绝路径穿越、控制字符、通配符与空前缀', () => {
    expect(normalizeOssUploadPrefix('dev/')).toEqual({ ok: true, value: 'dev/' });
    expect(normalizeOssUploadPrefix('/dev')).toEqual({ ok: true, value: 'dev/' });
    expect(normalizeOssUploadPrefix('arkiv')).toEqual({ ok: true, value: 'arkiv/' });
    expect(normalizeOssUploadPrefix('///foo/bar/')).toEqual({ ok: true, value: 'foo/bar/' });

    for (const bad of [
      '../dev',
      'dev/../evil',
      'dev/\u0000',
      'dev/\n',
      '/',
      'dev*/',
      'dev?x/',
      'dev\\evil/',
      'dev/#x/',
    ]) {
      expect(normalizeOssUploadPrefix(bad).ok).toBe(false);
    }
    expect(normalizeOssUploadPrefix('dev*/')).toEqual({
      ok: false,
      rule: '不能包含通配符或路径字符（*、?、\\、#）',
    });

    const env = validateEnvironment(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_UPLOAD_PREFIX: '/custom/prefix',
      }),
    );
    expect(env.OSS_UPLOAD_PREFIX).toBe('custom/prefix/');
    expect(env.OSS_CONFIG_VALIDATION.complete).toBe(true);

    const invalidEnv = validateEnvironment(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_UPLOAD_PREFIX: '../evil',
      }),
    );
    expect(invalidEnv.OSS_CONFIG_VALIDATION.valid).toBe(false);
    expect(invalidEnv.OSS_CONFIG_VALIDATION.issues).toEqual([
      { variable: 'OSS_UPLOAD_PREFIX', rule: '不能包含路径穿越片段 ..' },
    ]);
    expect(invalidEnv.OSS_UPLOAD_PREFIX).toBe('dev/');
    expect(JSON.stringify(invalidEnv.OSS_CONFIG_VALIDATION)).not.toContain('../evil');
  });

  it('OSS_STS_DURATION_SECONDS 与 OSS_SIGNED_URL_TTL_SECONDS 校验整数范围', () => {
    const invalid = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_STS_DURATION_SECONDS: '899',
      OSS_SIGNED_URL_TTL_SECONDS: '86401',
    });
    expect(invalid.issues).toEqual([
      { variable: 'OSS_STS_DURATION_SECONDS', rule: '必须在 900 到 3600 之间' },
      { variable: 'OSS_SIGNED_URL_TTL_SECONDS', rule: '必须在 60 到 86400 之间' },
    ]);
    expect(invalid.complete).toBe(false);

    const nonInteger = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_STS_DURATION_SECONDS: '3600.5',
      OSS_SIGNED_URL_TTL_SECONDS: 'abc',
    });
    expect(nonInteger.issues).toEqual([
      { variable: 'OSS_STS_DURATION_SECONDS', rule: '必须是整数' },
      { variable: 'OSS_SIGNED_URL_TTL_SECONDS', rule: '必须是整数' },
    ]);

    const boundaries = validateEnvironment(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_STS_DURATION_SECONDS: '900',
        OSS_SIGNED_URL_TTL_SECONDS: '86400',
      }),
    );
    expect(boundaries.OSS_STS_DURATION_SECONDS).toBe(900);
    expect(boundaries.OSS_SIGNED_URL_TTL_SECONDS).toBe(86400);
    expect(boundaries.OSS_CONFIG_VALIDATION.complete).toBe(true);

    const fallback = validateEnvironment(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_STS_DURATION_SECONDS: '10',
        OSS_SIGNED_URL_TTL_SECONDS: '999999',
      }),
    );
    expect(fallback.OSS_STS_DURATION_SECONDS).toBe(3600);
    expect(fallback.OSS_SIGNED_URL_TTL_SECONDS).toBe(3600);
    expect(fallback.OSS_CONFIG_VALIDATION.valid).toBe(false);
  });

  it('OSS_USE_INTERNAL_ENDPOINT=true 时要求配置合法内网 Endpoint', () => {
    const raw = baseEnv({
      ...VALID_OSS_ENV,
      OSS_USE_INTERNAL_ENDPOINT: 'true',
    });
    delete raw.OSS_INTERNAL_ENDPOINT;

    const validation = validateOssConfig(raw);
    expect(validation.complete).toBe(false);
    expect(validation.issues).toEqual([
      {
        variable: 'OSS_INTERNAL_ENDPOINT',
        rule: '启用 OSS_USE_INTERNAL_ENDPOINT 时必须配置合法的内网 Endpoint http/https URL',
      },
    ]);

    const invalidSwitch = validateOssConfig({
      ...baseEnv(),
      ...VALID_OSS_ENV,
      OSS_USE_INTERNAL_ENDPOINT: 'yes',
    });
    expect(invalidSwitch.issues).toEqual([
      { variable: 'OSS_USE_INTERNAL_ENDPOINT', rule: '必须为 true 或 false' },
    ]);
  });

  it('生产环境默认使用 arkiv/ 前缀并要求显式前缀一致', () => {
    const defaults = validateEnvironment(baseEnv({ NODE_ENV: 'production' }));
    expect(defaults.OSS_UPLOAD_PREFIX).toBe('arkiv/');

    const explicit = validateOssConfig({
      ...baseEnv({
        ...VALID_OSS_ENV,
        NODE_ENV: 'production',
        OSS_UPLOAD_PREFIX: 'arkiv/',
      }),
    });
    expect(explicit.complete).toBe(true);

    const wrong = validateOssConfig({
      ...baseEnv({
        ...VALID_OSS_ENV,
        NODE_ENV: 'production',
        OSS_UPLOAD_PREFIX: 'dev/',
      }),
    });
    expect(wrong.complete).toBe(false);
    expect(wrong.issues).toEqual([
      {
        variable: 'OSS_UPLOAD_PREFIX',
        rule: '生产环境必须使用 arkiv/ 前缀（本地开发使用 dev/）',
      },
    ]);
  });
});

describe('AppConfigService OSS getter', () => {
  it('按开关选择服务端 Endpoint，浏览器/签名地址始终返回自定义域名', () => {
    const external = createAppConfig(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_USE_INTERNAL_ENDPOINT: 'false',
      }),
    );
    expect(external.ossUseInternalEndpoint).toBe(false);
    expect(external.ossServerEndpoint).toBe('https://oss-cn-shenzhen.aliyuncs.com');
    expect(external.ossCustomDomain).toBe('https://oss.iwujiang.cc');
    expect(external.ossSignedUrlDomain).toBe('https://oss.iwujiang.cc');

    const internal = createAppConfig(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_USE_INTERNAL_ENDPOINT: 'true',
      }),
    );
    expect(internal.ossUseInternalEndpoint).toBe(true);
    expect(internal.ossServerEndpoint).toBe('https://oss-cn-shenzhen-internal.aliyuncs.com');
    expect(internal.ossCustomDomain).toBe('https://oss.iwujiang.cc');
    expect(internal.ossSignedUrlDomain).toBe('https://oss.iwujiang.cc');
    expect(internal.isOssConfigReady('OSS')).toBe(true);
    expect(internal.isOssConfigReady('LOCAL')).toBe(true);
  });

  it('开启内网 Endpoint 但未配置时不回退公网地址', () => {
    const raw = baseEnv({
      ...VALID_OSS_ENV,
      OSS_USE_INTERNAL_ENDPOINT: 'true',
    });
    delete raw.OSS_INTERNAL_ENDPOINT;
    const config = createAppConfig(raw);

    expect(config.ossServerEndpoint).toBeUndefined();
    expect(config.ossCustomDomain).toBe('https://oss.iwujiang.cc');
    expect(config.isOssConfigReady('OSS')).toBe(false);
    expect(config.ossConfigValidation.issues.map((issue) => issue.variable)).toContain(
      'OSS_INTERNAL_ENDPOINT',
    );
  });

  it('暴露全部 OSS 类型安全 getter 与默认值', () => {
    const full = createAppConfig(
      baseEnv({
        ...VALID_OSS_ENV,
        OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com/',
        OSS_STS_DURATION_SECONDS: '1800',
        OSS_SIGNED_URL_TTL_SECONDS: '600',
      }),
    );
    expect(full.ossRegion).toBe('oss-cn-shenzhen');
    expect(full.ossBucket).toBe('arkiv-files-prod-7k2m');
    expect(full.ossEndpoint).toBe('https://oss-cn-shenzhen.aliyuncs.com');
    expect(full.ossInternalEndpoint).toBe('https://oss-cn-shenzhen-internal.aliyuncs.com');
    expect(full.ossAccessKeyId).toBe(ACCESS_KEY_ID);
    expect(full.ossAccessKeySecret).toBe(ACCESS_KEY_SECRET);
    expect(full.ossRoleArn).toBe(ROLE_ARN);
    expect(full.ossUploadPrefix).toBe('dev/');
    expect(full.ossStsDurationSeconds).toBe(1800);
    expect(full.ossSignedUrlTtlSeconds).toBe(600);

    const minimal = createAppConfig(baseEnv());
    expect(minimal.ossRegion).toBeUndefined();
    expect(minimal.ossServerEndpoint).toBeUndefined();
    expect(minimal.ossCustomDomain).toBeUndefined();
    expect(minimal.ossSignedUrlDomain).toBeUndefined();
    expect(minimal.ossUploadPrefix).toBe('dev/');
    expect(minimal.ossStsDurationSeconds).toBe(3600);
    expect(minimal.ossSignedUrlTtlSeconds).toBe(3600);
    expect(minimal.isOssConfigReady('LOCAL')).toBe(true);
    expect(minimal.isOssConfigReady('OSS')).toBe(false);
  });
});

describe('parseOssConfig', () => {
  it('不依赖环境变量文件且仅返回变量名与规则', () => {
    const parsed = parseOssConfig({
      ...VALID_OSS_ENV,
      OSS_CUSTOM_DOMAIN: 'http://insecure.example.com',
      OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
    });
    expect(parsed.config.accessKeySecret).toBe(ACCESS_KEY_SECRET);
    expect(parsed.validation.issues.map((issue) => issue.variable)).toEqual(['OSS_CUSTOM_DOMAIN']);
    expect(JSON.stringify(parsed.validation)).not.toContain(ACCESS_KEY_SECRET);
    expect(JSON.stringify(parsed.validation)).not.toContain('insecure.example.com');
  });
});
