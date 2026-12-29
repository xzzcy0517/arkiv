import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { AppConfigService } from '../../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../../config/env.validation';
import { StsFakeClient, type StsFakeClientOptions } from '../../test-utils/sts-fake.client';
import { StsClientError } from './sts-client.errors';
import {
  buildOssSignedUrlSessionPolicy,
  createOssSignedUrlSignerFromConfig,
  OssSignedUrlService,
  type OssSignedUrlInput,
  type OssSignedUrlServiceOptions,
} from './oss-signed-url';
import { encodeOssObjectKeyPath } from './oss-protocol';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const BUCKET = 'arkiv-files-prod-7k2m';
const CUSTOM_DOMAIN = 'https://oss.iwujiang.cc';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tMockAccessKeyId0x4f';
const PERMANENT_ACCESS_KEY_SECRET = 'mockAccessKeySecretValue1234567890';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.tempAccessKeyIdMarker';
const TEMP_ACCESS_KEY_SECRET = 'temp-access-key-secret-marker';
const TEMP_SECURITY_TOKEN = 'tempSecurityToken+/=marker';
const FIXED_NOW = new Date('2026-12-24T00:00:00.000Z');

const VALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '600',
};

function createAppConfig(overrides: Record<string, string> = {}): AppConfigService {
  const env = validateEnvironment({ DATABASE_URL, ...VALID_OSS_ENV, ...overrides });
  const configService = new ConfigService<ValidatedEnv, true>(env);
  return new AppConfigService(configService);
}

function createStsFake(now: Date = FIXED_NOW, options: StsFakeClientOptions = {}): StsFakeClient {
  return new StsFakeClient({
    now: () => now,
    accessKeyId: TEMP_ACCESS_KEY_ID,
    accessKeySecret: TEMP_ACCESS_KEY_SECRET,
    securityToken: TEMP_SECURITY_TOKEN,
    ...options,
  });
}

function createSigner(
  overrides: Record<string, string> = {},
  stsClient: StsFakeClient = createStsFake(),
  now: Date = FIXED_NOW,
  options: { sessionName?: (objectKey: string) => string } = {},
): OssSignedUrlService {
  return createOssSignedUrlSignerFromConfig(createAppConfig(overrides), stsClient, {
    now: () => now,
    ...(options.sessionName ? { sessionName: options.sessionName } : {}),
  });
}

function expectedExpires(ttlSeconds: number, now: Date = FIXED_NOW): number {
  return Math.floor(now.getTime() / 1000) + ttlSeconds;
}

function expectedSignature(input: {
  objectKey: string;
  expires: number;
  disposition: string;
  contentType?: string;
  securityToken?: string;
  bucket?: string;
  secret?: string;
}): string {
  const securityToken = input.securityToken ?? TEMP_SECURITY_TOKEN;
  const subresources = [
    `response-content-disposition=${input.disposition}`,
    ...(input.contentType !== undefined ? [`response-content-type=${input.contentType}`] : []),
    `security-token=${securityToken}`,
  ].sort();
  const stringToSign = `GET\n\n\n${input.expires}\n/${input.bucket ?? BUCKET}/${input.objectKey}?${subresources.join('&')}`;
  return createHmac('sha1', input.secret ?? TEMP_ACCESS_KEY_SECRET)
    .update(stringToSign, 'utf8')
    .digest('base64');
}

function expectNoCredentialsIn(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of [
    PERMANENT_ACCESS_KEY_ID,
    PERMANENT_ACCESS_KEY_SECRET,
    TEMP_ACCESS_KEY_SECRET,
    TEMP_SECURITY_TOKEN,
  ]) {
    expect(serialized).not.toContain(marker);
  }
}

const DOWNLOAD_FILE_NAME = '季度报告 (最终版).pdf';
const DOWNLOAD_DISPOSITION =
  'attachment; filename="____ (___).pdf"; filename*=UTF-8\'\'%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A%20%28%E6%9C%80%E7%BB%88%E7%89%88%29.pdf';

describe('OssSignedUrlService（STS 临时凭证签名 URL）', () => {
  it('download：使用 STS 临时 AccessKeyId + security-token 签名，不含永久凭证', async () => {
    const stsClient = createStsFake();
    const signer = createSigner({}, stsClient);
    const objectKey = 'dev/files/session-1/8f3c2a9e-0b7d-4c5e-9a1f-1234567890ab.pdf';

    const result = await signer.createSignedUrl({
      objectKey,
      purpose: 'download',
      fileName: DOWNLOAD_FILE_NAME,
      contentType: 'application/pdf',
    });

    const url = new URL(result.url);
    const expires = expectedExpires(600);
    expect(url.protocol).toBe('https:');
    expect(url.host).toBe('oss.iwujiang.cc');
    expect(url.hostname).toBe('oss.iwujiang.cc');
    expect(url.pathname).toBe(`/${objectKey}`);
    expect(url.searchParams.get('OSSAccessKeyId')).toBe(TEMP_ACCESS_KEY_ID);
    expect(url.searchParams.get('OSSAccessKeyId')).not.toBe(PERMANENT_ACCESS_KEY_ID);
    expect(url.searchParams.get('Expires')).toBe(String(expires));
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(url.searchParams.get('response-content-disposition')).toBe(DOWNLOAD_DISPOSITION);
    expect(url.searchParams.get('response-content-type')).toBe('application/pdf');
    expect(result.expiresAt).toBe(new Date(expires * 1000).toISOString());
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey,
        expires,
        disposition: DOWNLOAD_DISPOSITION,
        contentType: 'application/pdf',
      }),
    );

    expect(result.url).toContain(
      'response-content-disposition=attachment%3B%20filename%3D%22____%20%28___%29.pdf%22%3B%20filename%2A%3DUTF-8%27%27%25E5%25AD%25A3',
    );
    expect(result.url).toContain('security-token=tempSecurityToken%2B%2F%3Dmarker');
    expect(result.url).not.toContain('季度报告');
    expect(result.url).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(result.url).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(result.url).not.toContain(TEMP_ACCESS_KEY_SECRET);
    expectNoCredentialsIn(result);

    // 每次签名按单个 objectKey 调用 STS，策略只允许 oss:GetObject
    expect(stsClient.calls).toHaveLength(1);
    const call = stsClient.calls[0];
    expect(call?.durationSeconds).toBe(3600);
    expect(call?.input.roleArn).toBeUndefined();
    expect(call?.input.roleSessionName).toMatch(/^arkiv-sign-[0-9a-f-]+$/);
    expect((call?.input.roleSessionName.length ?? 0) <= 64).toBe(true);
    expect(call?.input.policy).toBe(buildOssSignedUrlSessionPolicy(BUCKET, objectKey));
    const policy = JSON.parse(call?.input.policy ?? '{}') as {
      Version?: string;
      Statement?: Array<{ Effect?: string; Action?: string[]; Resource?: string[] }>;
    };
    expect(policy).toEqual({
      Version: '1',
      Statement: [
        {
          Effect: 'Allow',
          Action: ['oss:GetObject'],
          Resource: [`acs:oss:*:*:${BUCKET}/${objectKey}`],
        },
      ],
    });
  });

  it('配置 OSS_CDN_DOMAIN 时使用 CDN Host 签名，未配置时回退 OSS_CUSTOM_DOMAIN', async () => {
    const objectKey = 'dev/files/session-cdn/8f3c2a9e-0b7d-4c5e-9a1f-1234567890ab.bin';
    const cdnSigner = createSigner({ OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc' });
    const cdnResult = await cdnSigner.createSignedUrl({ objectKey, purpose: 'download' });
    const cdnUrl = new URL(cdnResult.url);
    const expires = expectedExpires(600);
    expect(cdnUrl.protocol).toBe('https:');
    expect(cdnUrl.origin).toBe('https://cdn.iwujiang.cc');
    expect(cdnUrl.host).toBe('cdn.iwujiang.cc');
    expect(cdnUrl.pathname).toBe(`/${objectKey}`);
    expect(cdnUrl.searchParams.get('response-content-disposition')).toBe('attachment');
    expect(cdnUrl.searchParams.get('Signature')).toBe(
      expectedSignature({ objectKey, expires, disposition: 'attachment' }),
    );
    expectNoCredentialsIn(cdnResult);

    const fallbackSigner = createSigner();
    const fallbackResult = await fallbackSigner.createSignedUrl({ objectKey, purpose: 'download' });
    const fallbackUrl = new URL(fallbackResult.url);
    expect(fallbackUrl.origin).toBe(CUSTOM_DOMAIN);
    expect(fallbackUrl.searchParams.get('Signature')).toBe(
      expectedSignature({ objectKey, expires, disposition: 'attachment' }),
    );
  });

  it('preview：内联响应、显式响应类型覆盖可选；不传类型时默认不覆盖 response-content-type', async () => {
    const signer = createSigner();
    const objectKey = 'dev/files/session-1/manual.pdf';

    const withOptions = await signer.createSignedUrl({
      objectKey,
      purpose: 'preview',
      fileName: '说明 手册(1).pdf',
      contentType: 'application/pdf',
    });
    const url = new URL(withOptions.url);
    const expires = expectedExpires(600);
    const disposition =
      'inline; filename="__ __(1).pdf"; filename*=UTF-8\'\'%E8%AF%B4%E6%98%8E%20%E6%89%8B%E5%86%8C%281%29.pdf';
    expect(url.searchParams.get('response-content-disposition')).toBe(disposition);
    expect(url.searchParams.get('response-content-type')).toBe('application/pdf');
    expect(url.searchParams.get('OSSAccessKeyId')).toBe(TEMP_ACCESS_KEY_ID);
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({ objectKey, expires, disposition, contentType: 'application/pdf' }),
    );

    const minimalPreview = await signer.createSignedUrl({ objectKey, purpose: 'preview' });
    const previewUrl = new URL(minimalPreview.url);
    expect(previewUrl.searchParams.get('response-content-disposition')).toBe('inline');
    expect(previewUrl.searchParams.get('response-content-type')).toBeNull();
    expect(previewUrl.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey,
        expires,
        disposition: 'inline',
      }),
    );

    const minimalDownload = await signer.createSignedUrl({ objectKey, purpose: 'download' });
    const downloadUrl = new URL(minimalDownload.url);
    expect(downloadUrl.searchParams.get('response-content-disposition')).toBe('attachment');
    // 默认不附加 response-content-type：真实 OSS 对 GET 拒绝该覆盖参数（400 InvalidRequest）。
    expect(downloadUrl.searchParams.get('response-content-type')).toBeNull();
    expect(downloadUrl.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey,
        expires,
        disposition: 'attachment',
      }),
    );
  });

  it('有效期默认取 OSS_SIGNED_URL_TTL_SECONDS，允许覆盖，但不超过临时凭证过期时间', async () => {
    const configured = createSigner({ OSS_SIGNED_URL_TTL_SECONDS: '900' });
    const configuredResult = await configured.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
    });
    expect(new URL(configuredResult.url).searchParams.get('Expires')).toBe(
      String(expectedExpires(900)),
    );
    expect(configuredResult.expiresAt).toBe(new Date(expectedExpires(900) * 1000).toISOString());

    const overridden = await configured.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
      ttlSeconds: 120,
    });
    expect(new URL(overridden.url).searchParams.get('Expires')).toBe(String(expectedExpires(120)));
    expect(overridden.expiresAt).toBe(new Date(expectedExpires(120) * 1000).toISOString());

    // 配置 TTL 大于 STS 有效期时，实际过期时间被限制在临时凭证到期前
    const longTtl = createSigner({ OSS_SIGNED_URL_TTL_SECONDS: '86400' });
    const capped = await longTtl.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
    });
    const cappedUrl = new URL(capped.url);
    expect(cappedUrl.searchParams.get('Expires')).toBe(String(expectedExpires(3600)));
    expect(capped.expiresAt).toBe(new Date(expectedExpires(3600) * 1000).toISOString());
    expect(cappedUrl.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey: 'dev/files/a.pdf',
        expires: expectedExpires(3600),
        disposition: 'inline',
      }),
    );

    // 凭证本身剩余有效期短于请求 TTL 时同样截断
    const shortCredentialSts = createStsFake(FIXED_NOW, {
      expiration: new Date(FIXED_NOW.getTime() + 300_000).toISOString(),
    });
    const shortSigner = createSigner({}, shortCredentialSts);
    const shortResult = await shortSigner.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
      ttlSeconds: 600,
    });
    expect(new URL(shortResult.url).searchParams.get('Expires')).toBe(String(expectedExpires(300)));
    expect(shortResult.expiresAt).toBe(new Date(expectedExpires(300) * 1000).toISOString());

    for (const ttlSeconds of [59, 86401, 60.5, -1]) {
      await expect(
        configured.createSignedUrl({
          objectKey: 'dev/files/a.pdf',
          purpose: 'preview',
          ttlSeconds,
        }),
      ).rejects.toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    }
  });

  it('每次调用使用唯一会话名与精确到单个 objectKey 的策略，不跨对象复用凭证', async () => {
    const stsClient = createStsFake();
    const signer = createSigner({}, stsClient);
    const objectKeyA = 'dev/files/session-a/object-a.pdf';
    const objectKeyB = 'dev/files/session-b/object-b.pdf';

    const first = await signer.createSignedUrl({ objectKey: objectKeyA, purpose: 'preview' });
    const second = await signer.createSignedUrl({ objectKey: objectKeyA, purpose: 'download' });
    const third = await signer.createSignedUrl({ objectKey: objectKeyB, purpose: 'preview' });

    expect(first.url).not.toBe(second.url);
    expect(third.url).not.toBe(first.url);
    expect(stsClient.calls).toHaveLength(3);
    const sessionNames = stsClient.calls.map((call) => call.input.roleSessionName);
    expect(new Set(sessionNames).size).toBe(3);
    for (const name of sessionNames) {
      expect(name).toMatch(/^arkiv-sign-[0-9a-f-]+$/);
      expect(name.length).toBeLessThanOrEqual(64);
    }
    const policies = stsClient.calls.map(
      (call) =>
        JSON.parse(call.input.policy) as {
          Statement: Array<{ Effect: string; Action: string[]; Resource: string[] }>;
        },
    );
    expect(policies[0]?.Statement[0]).toEqual({
      Effect: 'Allow',
      Action: ['oss:GetObject'],
      Resource: [`acs:oss:*:*:${BUCKET}/${objectKeyA}`],
    });
    expect(policies[1]?.Statement[0]).toEqual({
      Effect: 'Allow',
      Action: ['oss:GetObject'],
      Resource: [`acs:oss:*:*:${BUCKET}/${objectKeyA}`],
    });
    expect(policies[2]?.Statement[0]).toEqual({
      Effect: 'Allow',
      Action: ['oss:GetObject'],
      Resource: [`acs:oss:*:*:${BUCKET}/${objectKeyB}`],
    });
    expect(policies[0]?.Statement[0]?.Action).toEqual(['oss:GetObject']);
    expect(policies[2]?.Statement[0]?.Resource).not.toContain(
      `acs:oss:*:*:${BUCKET}/${objectKeyA}`,
    );
  });

  it('支持注入会话名生成器与基准时间，策略长度/对象键通配符受控', async () => {
    const stsClient = createStsFake();
    const signer = createSigner({}, stsClient, FIXED_NOW, {
      sessionName: (objectKey) => `arkiv-sign-${objectKey.endsWith('a.pdf') ? 'a' : 'other'}`,
    });
    const result = await signer.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
      now: new Date('2026-01-01T12:00:00.999Z'),
    });
    const expectedEpoch = Math.floor(new Date('2026-01-01T12:00:00.999Z').getTime() / 1000);
    expect(new URL(result.url).searchParams.get('Expires')).toBe(String(expectedEpoch + 600));
    expect(stsClient.calls[0]?.input.roleSessionName).toBe('arkiv-sign-a');

    const wildcardError = await signer
      .createSignedUrl({ objectKey: 'dev/files/a*b.pdf', purpose: 'preview' })
      .catch((caught: unknown) => caught);
    expect(wildcardError).toBeInstanceOf(AppException);
    expect(wildcardError).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expect(stsClient.calls).toHaveLength(1);
  });

  it('签名策略与签名服务拒绝非法 Bucket/对象键与通配符，不泄露输入且不调用 STS', async () => {
    const stsClient = createStsFake();
    const signer = createSigner({}, stsClient);
    const invalidKeys = [
      'dev/files/secret-marker*',
      'dev/files/secret-marker*.pdf',
      'dev/files/../secret-marker.pdf',
      '/dev/files/secret-marker.pdf',
      'dev/files/secret-marker?x=1',
      'dev/files/secret-marker#x.pdf',
      'dev/files/secret-marker\\evil.pdf',
      'dev/files/secret-marker\n.pdf',
      'a'.repeat(1024),
    ];
    for (const objectKey of invalidKeys) {
      const error = await signer
        .createSignedUrl({ objectKey, purpose: 'preview' })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain('secret-marker');
      expect(serialized).not.toContain('a'.repeat(32));
    }
    expect(stsClient.calls).toHaveLength(0);

    // 策略构造函数自身也执行同等级校验，避免未来调用方直接传入通配符对象键
    for (const objectKey of [
      'dev/files/secret-marker*',
      'dev/files/../secret-marker.pdf',
      'dev/files/secret-marker\\evil.pdf',
      'dev/files/secret-marker\n.pdf',
    ]) {
      const error = (() => {
        try {
          buildOssSignedUrlSessionPolicy(BUCKET, objectKey);
          return undefined;
        } catch (caught: unknown) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(JSON.stringify(error)).not.toContain('secret-marker');
    }
    for (const bucket of ['', 'a', 'UPPER', 'bad/bucket', 'bad bucket', 'bad*bucket']) {
      expect(() => buildOssSignedUrlSessionPolicy(bucket, 'dev/files/a.pdf')).toThrow(AppException);
    }

    // 合法对象键仍只生成精确到该对象的 oss:GetObject 策略（不含兄弟对象）
    const targetKey = 'dev/files/session-a/object-a.pdf';
    const policy = JSON.parse(buildOssSignedUrlSessionPolicy(BUCKET, targetKey)) as {
      Version?: string;
      Statement?: Array<{ Effect?: string; Action?: string[]; Resource?: string[] }>;
    };
    expect(policy).toEqual({
      Version: '1',
      Statement: [
        {
          Effect: 'Allow',
          Action: ['oss:GetObject'],
          Resource: [`acs:oss:*:*:${BUCKET}/${targetKey}`],
        },
      ],
    });
    expect(JSON.stringify(policy)).not.toContain('dev/files/session-b/object-b.pdf');
  });

  it('正确编码含空格/中文/特殊字符的对象键路径，签名使用原始对象键与 security-token', async () => {
    const signer = createSigner();
    const objectKey = 'dev/files/s 1/报告(1)!+.pdf';
    const result = await signer.createSignedUrl({
      objectKey,
      purpose: 'download',
      fileName: '报告(1)!+.pdf',
      contentType: 'application/pdf',
    });
    const url = new URL(result.url);
    expect(url.pathname).toBe(`/${encodeOssObjectKeyPath(objectKey)}`);
    expect(url.pathname).toBe('/dev/files/s%201/%E6%8A%A5%E5%91%8A%281%29%21%2B.pdf');
    const disposition = url.searchParams.get('response-content-disposition') ?? '';
    expect(disposition).toContain("filename*=UTF-8''%E6%8A%A5%E5%91%8A%281%29%21%2B.pdf");
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(result.url).toContain('security-token=tempSecurityToken%2B%2F%3Dmarker');
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey,
        expires: expectedExpires(600),
        disposition,
        contentType: 'application/pdf',
      }),
    );
    expect(new URLSearchParams(url.search).getAll('Signature')).toHaveLength(1);
    expect(new URLSearchParams(url.search).getAll('OSSAccessKeyId')).toEqual([TEMP_ACCESS_KEY_ID]);
    expect(new URLSearchParams(url.search).getAll('security-token')).toEqual([TEMP_SECURITY_TOKEN]);
    expect(result.url).not.toContain('报告');
  });

  it('文件名控制字符被清洗以防响应头注入，非法输入被拒绝且异常不泄露凭证', async () => {
    const stsClient = createStsFake();
    const signer = createSigner({}, stsClient);
    const injected = await signer.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'download',
      fileName: 'bad\r\nX-Injected: 1.pdf',
    });
    const injectedUrl = new URL(injected.url);
    const disposition = injectedUrl.searchParams.get('response-content-disposition') ?? '';
    expect(disposition).not.toContain('\r');
    expect(disposition).not.toContain('\n');
    expect(injected.url).not.toContain('\r');
    expect(injected.url).not.toContain('\n');

    const invalidInputs: OssSignedUrlInput[] = [
      { objectKey: '../secret-marker.pdf', purpose: 'preview' },
      { objectKey: '/dev/files/a.pdf', purpose: 'preview' },
      { objectKey: 'dev/files/a.pdf?x=1', purpose: 'preview' },
      { objectKey: 'dev/files/a*b.pdf', purpose: 'preview' },
      { objectKey: 'dev/files/a.pdf', purpose: 'other' as never },
      {
        objectKey: 'dev/files/a.pdf',
        purpose: 'download',
        contentType: 'text/plain\r\nX-Injected: 1',
      },
      {
        objectKey: 'dev/files/a.pdf',
        purpose: 'download',
        contentType: '   ',
      },
      {
        objectKey: 'dev/files/a.pdf',
        purpose: 'download',
        contentType: 'text/plain; 名称=值',
      },
    ];
    const callsBefore = stsClient.calls.length;
    for (const input of invalidInputs) {
      const error = await signer.createSignedUrl(input).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect((error as AppException).getStatus()).toBe(500);
      expectNoCredentialsIn(error);
      expect(JSON.stringify(error)).not.toContain('secret-marker');
    }
    expect(stsClient.calls).toHaveLength(callsBefore);
  });

  it('配置缺失/非法时抛 STORAGE_NOT_CONFIGURED，且不泄露敏感值', async () => {
    const stsClient = createStsFake();
    const baseOptions = {
      bucket: BUCKET,
      signedUrlDomain: CUSTOM_DOMAIN,
      defaultTtlSeconds: 600,
      stsDurationSeconds: 3600,
      stsClient,
      now: () => FIXED_NOW,
    };
    const configCases: OssSignedUrlServiceOptions[] = [
      {},
      { ...baseOptions, stsClient: undefined },
      { ...baseOptions, bucket: undefined },
      { ...baseOptions, signedUrlDomain: undefined },
      { ...baseOptions, signedUrlDomain: 'http://oss.iwujiang.cc' },
      { ...baseOptions, signedUrlDomain: 'https://oss.iwujiang.cc/files' },
      { ...baseOptions, signedUrlDomain: 'https://oss.iwujiang.cc?x=1' },
      { ...baseOptions, signedUrlDomain: 'https://user:pass@oss.iwujiang.cc' },
      { ...baseOptions, bucket: 'bad/bucket' },
    ];
    for (const options of configCases) {
      const signer = new OssSignedUrlService(options);
      const error = await signer
        .createSignedUrl({ objectKey: 'dev/files/a.pdf', purpose: 'preview' })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect((error as AppException).getStatus()).toBe(503);
      expectNoCredentialsIn(error);
    }
  });

  it('STS AssumeRole 失败时传播 OSS_STS_FAILED 并脱敏，不签发 URL', async () => {
    const stsClient = createStsFake();
    stsClient.failNext(
      Object.assign(
        new Error(
          `AccessKeyId=${PERMANENT_ACCESS_KEY_ID} AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET} SecurityToken=raw-token-marker Signature=sig-marker`,
        ),
        { code: 'AccessDenied', status: 403, requestId: 'sts-sign-denied' },
      ),
    );
    const signer = createSigner({}, stsClient);

    const error = await signer
      .createSignedUrl({ objectKey: 'dev/files/a.pdf', purpose: 'preview' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      ossCode: 'AccessDenied',
      requestId: 'sts-sign-denied',
    });
    expect((error as AppException).getStatus()).toBe(502);
    const serialized = JSON.stringify(error);
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      'raw-token-marker',
      'sig-marker',
      'https://oss.iwujiang.cc',
    ]) {
      expect(serialized).not.toContain(marker);
    }
  });

  it('拒绝非 STS. 开头或已过期的临时凭证，不签发带永久凭证的 URL', async () => {
    const permanentSts = createStsFake(FIXED_NOW, {
      accessKeyId: PERMANENT_ACCESS_KEY_ID,
    });
    const permanentSigner = createSigner({}, permanentSts);
    const permanentError = await permanentSigner
      .createSignedUrl({ objectKey: 'dev/files/a.pdf', purpose: 'preview' })
      .catch((caught: unknown) => caught);
    expect(permanentError).toBeInstanceOf(AppException);
    expect(permanentError).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expectNoCredentialsIn(permanentError);
    expect(JSON.stringify(permanentError)).not.toContain('oss.iwujiang.cc');

    const expiredSts = createStsFake(FIXED_NOW, {
      expiration: new Date(FIXED_NOW.getTime() - 1000).toISOString(),
    });
    const expiredSigner = createSigner({}, expiredSts);
    const expiredError = await expiredSigner
      .createSignedUrl({ objectKey: 'dev/files/a.pdf', purpose: 'preview' })
      .catch((caught: unknown) => caught);
    expect(expiredError).toBeInstanceOf(AppException);
    expect(expiredError).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expect(JSON.stringify(expiredError)).toContain('签名临时凭证已过期');
    expectNoCredentialsIn(expiredError);

    const invalidTokenSts = createStsFake(FIXED_NOW, {
      securityToken: () => '',
    });
    const invalidTokenSigner = createSigner({}, invalidTokenSts);
    const invalidTokenError = await invalidTokenSigner
      .createSignedUrl({ objectKey: 'dev/files/a.pdf', purpose: 'preview' })
      .catch((caught: unknown) => caught);
    expect(invalidTokenError).toBeInstanceOf(AppException);
    expect(invalidTokenError).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expectNoCredentialsIn(invalidTokenError);
  });
});
