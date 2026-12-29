import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { OSS_OBJECT_KEY_STORAGE_MAX_LENGTH } from '../storage/oss/oss-object-key';
import {
  buildOssSignedUrlSessionPolicy,
  createOssSignedUrlSignerFromConfig,
  type OssSignedUrlInput,
  type OssSignedUrlSigner,
} from '../storage/oss/oss-signed-url';
import { StsClientError } from '../storage/oss/sts-client.errors';
import { OssFakeSignedUrlSigner } from '../test-utils/oss-fake.signed-url';
import { StsFakeClient, type StsFakeClientOptions } from '../test-utils/sts-fake.client';
import { buildContentDisposition, encodeRfc5987 } from './content-disposition';
import { OssFileSignedUrlService, type SignedUrlFileRecord } from './oss-file-signed-url.service';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const BUCKET = 'arkiv-files-prod-7k2m';
const CUSTOM_DOMAIN = 'https://oss.iwujiang.cc';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tFileSignedUrlMockAccessKeyId0x4f';
const PERMANENT_ACCESS_KEY_SECRET = 'file-signed-url-permanent-secret-marker';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const TEMP_ACCESS_KEY_ID = 'STS.fileSignedUrlTempAccessKeyId';
const TEMP_ACCESS_KEY_SECRET = 'file-signed-url-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'file-signed-url-temp-token+/=marker';
const FIXED_NOW = new Date('2026-12-24T08:00:00.000Z');
const OBJECT_KEY = 'arkiv/files/session-7.1/8f3c2a9e-0b7d-4c5e-9a1f-1234567890ab.pdf';
const MARKER_SIGNED_URL =
  `https://oss.iwujiang.cc/${OBJECT_KEY}?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
  `&Expires=1798099200&Signature=signature-secret-marker&security-token=${TEMP_SECURITY_TOKEN}`;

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

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

function createConfig(overrides: Record<string, string | undefined> = {}): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL,
    ...VALID_OSS_ENV,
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
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

function createStubConfig(overrides: Record<string, unknown>): AppConfigService {
  const ossCustomDomain =
    'ossCustomDomain' in overrides ? overrides.ossCustomDomain : CUSTOM_DOMAIN;
  return {
    ossCustomDomain,
    ossCdnDomain: undefined,
    ossSignedUrlDomain:
      'ossSignedUrlDomain' in overrides ? overrides.ossSignedUrlDomain : ossCustomDomain,
    ossSignedUrlTtlSeconds: 600,
    ...overrides,
  } as unknown as AppConfigService;
}

function createCaptureLogger(): { logger: PinoLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const record =
    (level: LogEntry['level']) =>
    (fields: Record<string, unknown>, message: string): void => {
      entries.push({ level, fields, message });
    };
  const logger = {
    setContext: jest.fn(),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  } as unknown as PinoLogger;
  return { logger, entries };
}

function createStsFake(options: StsFakeClientOptions = {}): StsFakeClient {
  return new StsFakeClient({
    now: () => FIXED_NOW,
    roleArn: ROLE_ARN,
    accessKeyId: TEMP_ACCESS_KEY_ID,
    accessKeySecret: TEMP_ACCESS_KEY_SECRET,
    securityToken: TEMP_SECURITY_TOKEN,
    ...options,
  });
}

function createRealSigner(
  config: AppConfigService,
  stsFake: StsFakeClient = createStsFake(),
  now: Date = FIXED_NOW,
): OssSignedUrlSigner {
  return createOssSignedUrlSignerFromConfig(config, stsFake, { now: () => now });
}

function createFakeSigner(options: ConstructorParameters<typeof OssFakeSignedUrlSigner>[0] = {}) {
  return new OssFakeSignedUrlSigner({
    baseUrl: CUSTOM_DOMAIN,
    ttlSeconds: 600,
    now: () => FIXED_NOW,
    ...options,
  });
}

interface SetupOptions {
  config?: AppConfigService;
  stsFake?: StsFakeClient;
  signer?: OssSignedUrlSigner;
  logger?: PinoLogger;
  now?: Date;
}

function setup(options: SetupOptions = {}): {
  service: OssFileSignedUrlService;
  config: AppConfigService;
  stsFake: StsFakeClient;
  signer: OssSignedUrlSigner;
  entries: LogEntry[];
} {
  const config = options.config ?? createConfig();
  const stsFake = options.stsFake ?? createStsFake();
  const signer = options.signer ?? createRealSigner(config, stsFake, options.now ?? FIXED_NOW);
  const capture = createCaptureLogger();
  const service = new OssFileSignedUrlService(signer, config, options.logger ?? capture.logger);
  return { service, config, stsFake, signer, entries: capture.entries };
}

function createFile(overrides: Partial<SignedUrlFileRecord> = {}): SignedUrlFileRecord {
  return {
    id: 42n,
    storageType: StorageType.OSS,
    storageKey: OBJECT_KEY,
    originalName: '季度 报告.pdf',
    mimeType: 'application/pdf',
    extension: 'pdf',
    ...overrides,
  };
}

function expectedExpires(ttlSeconds: number, now: Date = FIXED_NOW): number {
  return Math.floor(now.getTime() / 1000) + ttlSeconds;
}

function expectedSignature(input: {
  objectKey: string;
  expires: number;
  disposition: string;
  securityToken?: string;
  bucket?: string;
  secret?: string;
}): string {
  const securityToken = input.securityToken ?? TEMP_SECURITY_TOKEN;
  const subresources = [
    `response-content-disposition=${input.disposition}`,
    `security-token=${securityToken}`,
  ].sort();
  const stringToSign = `GET\n\n\n${input.expires}\n/${input.bucket ?? BUCKET}/${input.objectKey}?${subresources.join('&')}`;
  return createHmac('sha1', input.secret ?? TEMP_ACCESS_KEY_SECRET)
    .update(stringToSign, 'utf8')
    .digest('base64');
}

const RESULT_SENSITIVE_MARKERS = [
  PERMANENT_ACCESS_KEY_ID,
  PERMANENT_ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_SECRET,
  TEMP_SECURITY_TOKEN,
];

const ALL_SECRET_MARKERS = [
  PERMANENT_ACCESS_KEY_ID,
  PERMANENT_ACCESS_KEY_SECRET,
  TEMP_ACCESS_KEY_ID,
  TEMP_ACCESS_KEY_SECRET,
  TEMP_SECURITY_TOKEN,
  'signature-secret-marker',
  'Authorization',
];

function expectResultSanitized(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of RESULT_SENSITIVE_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

function expectErrorSanitized(error: AppException): void {
  const serialized = JSON.stringify(error);
  for (const marker of ALL_SECRET_MARKERS) {
    expect(serialized).not.toContain(marker);
    expect(error.message).not.toContain(marker);
  }
  expect(serialized).not.toContain(MARKER_SIGNED_URL);
  expect(error.message).not.toContain(MARKER_SIGNED_URL);
  expect(error.message).not.toMatch(/[\r\n]/);
}

function serializeLogEntries(entries: LogEntry[]): string {
  return entries.map((entry) => JSON.stringify(entry)).join('\n');
}

function expectLogSanitized(entries: LogEntry[], additionalForbidden: string[] = []): string {
  const output = serializeLogEntries(entries);
  for (const marker of [
    ...ALL_SECRET_MARKERS.filter((marker) => marker !== 'Authorization'),
    ...additionalForbidden,
  ]) {
    expect(output).not.toContain(marker);
  }
  expect(output).not.toContain('Signature=');
  expect(output).not.toContain('OSSAccessKeyId=');
  expect(output).not.toContain('security-token=');
  expect(output).not.toContain(MARKER_SIGNED_URL);
  return output;
}

async function captureError(action: () => Promise<unknown>): Promise<AppException> {
  const error = await action().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('OssFileSignedUrlService（文件级 OSS 签名 URL 服务）', () => {
  it('preview：HTTPS 自定义域名、STS 临时凭证、配置 TTL、内联响应且不携带 response-content-type', async () => {
    const stsFake = createStsFake();
    const { service, entries } = setup({ stsFake });
    const file = createFile({ originalName: '季度 报告(最终版).pdf' });

    const result = await service.createSignedUrlForFile(file, 'preview', {
      requestId: 'req-preview-1',
    });

    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'url']);
    const url = new URL(result.url);
    const expires = expectedExpires(600);
    expect(url.protocol).toBe('https:');
    expect(url.host).toBe('oss.iwujiang.cc');
    expect(url.origin).toBe(CUSTOM_DOMAIN);
    expect(url.pathname).toBe(`/${OBJECT_KEY}`);
    expect(url.searchParams.get('OSSAccessKeyId')).toBe(TEMP_ACCESS_KEY_ID);
    expect(url.searchParams.get('OSSAccessKeyId')?.startsWith('STS.')).toBe(true);
    expect(url.searchParams.get('OSSAccessKeyId')).not.toBe(PERMANENT_ACCESS_KEY_ID);
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(url.searchParams.get('Expires')).toBe(String(expires));
    expect(result.expiresAt).toBe(new Date(expires * 1000).toISOString());

    const disposition = url.searchParams.get('response-content-disposition') ?? '';
    expect(disposition).toBe(buildContentDisposition('inline', file.originalName));
    expect(disposition.startsWith('inline; filename="')).toBe(true);
    expect(disposition).not.toContain('attachment');
    expect(disposition).toContain(
      "filename*=UTF-8''%E5%AD%A3%E5%BA%A6%20%E6%8A%A5%E5%91%8A%28%E6%9C%80%E7%BB%88%E7%89%88%29.pdf",
    );
    expect(disposition).not.toMatch(/[\r\n]/);
    // 真实 OSS 拒绝 response-content-type 覆盖，业务签名不得携带该参数或将其写入签名资源。
    expect(url.searchParams.get('response-content-type')).toBeNull();
    expect(result.url).not.toContain('response-content-type');
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey: OBJECT_KEY,
        expires,
        disposition,
      }),
    );

    expectResultSanitized(result);
    expect(result.url).not.toContain('季度 报告');
    expect(result.url).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(result.url).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(result.url).not.toContain(TEMP_ACCESS_KEY_SECRET);

    expect(stsFake.calls).toHaveLength(1);
    const call = stsFake.calls[0];
    expect(call?.durationSeconds).toBe(3600);
    expect(call?.input.roleSessionName).toMatch(/^arkiv-sign-[0-9a-f-]+$/);
    expect(call?.input.policy).toBe(buildOssSignedUrlSessionPolicy(BUCKET, OBJECT_KEY));
    expect(call?.input.policy).toContain('"Action":["oss:GetObject"]');
    expect(call?.input.policy).not.toContain('PutObject');

    const success = entries.find((entry) => entry.level === 'debug');
    expect(success?.fields).toMatchObject({
      storageType: 'OSS',
      operation: 'createSignedUrl',
      fileId: '42',
      objectKey: OBJECT_KEY,
      purpose: 'preview',
      requestId: 'req-preview-1',
      expiresAt: result.expiresAt,
      outcome: 'success',
    });
    const logOutput = expectLogSanitized(entries, [result.url, '季度 报告']);
    expect(logOutput).not.toContain('Signature');
    expect(logOutput).not.toContain('security-token');
  });

  it('download：attachment + RFC 5987 编码保留中文、特殊字符与重命名文件名，不携带 response-content-type', async () => {
    const { service } = setup();
    const cases: Array<{
      fileName: string;
      mimeType: string;
      extension: string;
      expectedEncoded: string;
    }> = [
      {
        fileName: '季度 报告(最终版).pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        expectedEncoded:
          '%E5%AD%A3%E5%BA%A6%20%E6%8A%A5%E5%91%8A%28%E6%9C%80%E7%BB%88%E7%89%88%29.pdf',
      },
      {
        fileName: '重命名 报告(1).pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        expectedEncoded: '%E9%87%8D%E5%91%BD%E5%90%8D%20%E6%8A%A5%E5%91%8A%281%29.pdf',
      },
      {
        fileName: "a'b(c)!*+&~_-.TXT",
        mimeType: 'text/plain',
        extension: 'txt',
        expectedEncoded: 'a%27b%28c%29%21%2A%2B%26~_-.TXT',
      },
      {
        fileName: '报告 "最终" #2%.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        expectedEncoded: '%E6%8A%A5%E5%91%8A%20%22%E6%9C%80%E7%BB%88%22%20%232%25.pdf',
      },
    ];

    for (const item of cases) {
      const file = createFile({
        originalName: item.fileName,
        mimeType: item.mimeType,
        extension: item.extension,
      });
      const result = await service.createSignedUrlForFile(file, 'download');
      const url = new URL(result.url);
      const disposition = url.searchParams.get('response-content-disposition') ?? '';
      expect(disposition).toBe(buildContentDisposition('attachment', item.fileName));
      expect(disposition.startsWith('attachment; filename="')).toBe(true);
      expect(disposition).toContain(`filename*=UTF-8''${item.expectedEncoded}`);
      expect(disposition).toContain(encodeRfc5987(item.fileName));
      expect(disposition).not.toMatch(/[\r\n]/);
      expect(disposition).not.toContain(OBJECT_KEY);
      expect(url.searchParams.get('response-content-type')).toBeNull();
      expect(result.url).not.toContain('response-content-type');
      expect(url.searchParams.get('Expires')).toBe(String(expectedExpires(600)));
      expect(result.expiresAt).toBe(new Date(expectedExpires(600) * 1000).toISOString());
      expect(url.searchParams.get('Signature')).toBe(
        expectedSignature({
          objectKey: OBJECT_KEY,
          expires: expectedExpires(600),
          disposition,
        }),
      );
      expectResultSanitized(result);
      expect(result.url).not.toContain(item.fileName);
    }
  });

  it('不解析也不向签名器传递 contentType：任意 MIME/扩展名均只按 disposition 签名', async () => {
    const fakeSigner = createFakeSigner();
    const { service } = setup({ signer: fakeSigner });

    const files = [
      createFile({ mimeType: 'application/pdf', extension: 'bin' }),
      createFile({ mimeType: 'text/html', extension: 'html', originalName: '网页.html' }),
      createFile({
        mimeType: 'text/plain\r\nX-Injected: 1',
        extension: 'png',
        originalName: '图片.png',
      }),
      createFile({ mimeType: null, extension: '', originalName: '视频.MP4' }),
      createFile({ mimeType: null, extension: null, originalName: 'README' }),
    ];
    for (const file of files) {
      for (const purpose of ['preview', 'download'] as const) {
        const result = await service.createSignedUrlForFile(file, purpose);
        expect(Object.keys(result).sort()).toEqual(['expiresAt', 'url']);
      }
    }
    expect(fakeSigner.calls).toHaveLength(files.length * 2);
    for (const call of fakeSigner.calls) {
      expect(call).not.toHaveProperty('contentType');
    }

    const stsFake = createStsFake();
    const { service: realService } = setup({ stsFake });
    const htmlFile = createFile({
      mimeType: 'text/html',
      extension: 'html',
      originalName: '网页.html',
    });
    const result = await realService.createSignedUrlForFile(htmlFile, 'download');
    const url = new URL(result.url);
    expect(url.searchParams.get('response-content-type')).toBeNull();
    expect(result.url).not.toContain('response-content-type');
    const disposition = buildContentDisposition('attachment', htmlFile.originalName);
    expect(url.searchParams.get('response-content-disposition')).toBe(disposition);
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey: OBJECT_KEY,
        expires: expectedExpires(600),
        disposition,
      }),
    );
  });

  it('有效期取 OSS_SIGNED_URL_TTL_SECONDS，且实际过期时间不超过 STS 临时凭证到期时间', async () => {
    const fakeSigner = createFakeSigner();
    const configuredFake = setup({
      config: createConfig({ OSS_SIGNED_URL_TTL_SECONDS: '900' }),
      signer: fakeSigner,
    });
    await configuredFake.service.createSignedUrlForFile(createFile(), 'preview');
    expect(fakeSigner.calls[0]?.ttlSeconds).toBe(900);

    const defaultFake = createFakeSigner();
    const defaultTtl = setup({
      config: createConfig({ OSS_SIGNED_URL_TTL_SECONDS: undefined }),
      signer: defaultFake,
    });
    const defaultResult = await defaultTtl.service.createSignedUrlForFile(createFile(), 'preview');
    expect(defaultFake.calls[0]?.ttlSeconds).toBe(3600);
    expect(defaultResult.expiresAt).toBe(new Date(expectedExpires(3600) * 1000).toISOString());

    const stsFake = createStsFake();
    const longTtl = setup({
      stsFake,
      config: createConfig({
        OSS_SIGNED_URL_TTL_SECONDS: '86400',
        OSS_STS_DURATION_SECONDS: '1800',
      }),
    });
    const capped = await longTtl.service.createSignedUrlForFile(createFile(), 'download');
    const cappedUrl = new URL(capped.url);
    expect(stsFake.calls[0]?.durationSeconds).toBe(1800);
    expect(cappedUrl.searchParams.get('Expires')).toBe(String(expectedExpires(1800)));
    expect(capped.expiresAt).toBe(new Date(expectedExpires(1800) * 1000).toISOString());
    expect(cappedUrl.searchParams.get('response-content-type')).toBeNull();
    expect(cappedUrl.searchParams.get('Signature')).toBe(
      expectedSignature({
        objectKey: OBJECT_KEY,
        expires: expectedExpires(1800),
        disposition: buildContentDisposition('attachment', '季度 报告.pdf'),
      }),
    );

    const shortSts = createStsFake({
      expiration: new Date(FIXED_NOW.getTime() + 300_000).toISOString(),
    });
    const shortService = setup({ stsFake: shortSts });
    const shortResult = await shortService.service.createSignedUrlForFile(createFile(), 'preview');
    expect(new URL(shortResult.url).searchParams.get('Expires')).toBe(String(expectedExpires(300)));
    expect(shortResult.expiresAt).toBe(new Date(expectedExpires(300) * 1000).toISOString());
  });

  it('Host 必须为 HTTPS OSS_CUSTOM_DOMAIN：拒绝异常签名器结果并去除多余字段', async () => {
    const file = createFile();
    for (const baseUrl of [
      'https://evil.example',
      'http://oss.iwujiang.cc',
      'https://oss.iwujiang.cc:8443',
    ]) {
      const badSigner = createFakeSigner({ baseUrl });
      const { service, entries } = setup({ signer: badSigner });
      const error = await captureError(() =>
        service.createSignedUrlForFile(file, 'preview', { requestId: 'req-host-1' }),
      );
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(error.getStatus()).toBe(500);
      expectErrorSanitized(error);
      expectLogSanitized(entries);
    }

    const extraFields: Record<string, unknown> = {
      url: `${CUSTOM_DOMAIN}/${OBJECT_KEY}?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}`,
      expiresAt: new Date(expectedExpires(600) * 1000).toISOString(),
      accessKeyId: PERMANENT_ACCESS_KEY_ID,
      accessKeySecret: PERMANENT_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
      signature: 'signature-secret-marker',
    };
    const leakingSigner: OssSignedUrlSigner = {
      createSignedUrl: jest.fn().mockResolvedValue(extraFields),
    };
    const { service: extraService, entries: extraEntries } = setup({ signer: leakingSigner });
    const result = await extraService.createSignedUrlForFile(file, 'preview');
    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'url']);
    const serializedResult = JSON.stringify(result);
    expect(serializedResult).not.toContain(PERMANENT_ACCESS_KEY_ID);
    expect(serializedResult).not.toContain(PERMANENT_ACCESS_KEY_SECRET);
    expect(serializedResult).not.toContain(TEMP_ACCESS_KEY_SECRET);
    expect(serializedResult).not.toContain(TEMP_SECURITY_TOKEN);
    expectLogSanitized(extraEntries, [PERMANENT_ACCESS_KEY_ID, PERMANENT_ACCESS_KEY_SECRET]);

    const invalidResults: unknown[] = [
      { url: '', expiresAt: extraFields.expiresAt },
      { url: `${CUSTOM_DOMAIN}/${OBJECT_KEY}`, expiresAt: 'not-a-date' },
      { url: `${CUSTOM_DOMAIN}/${OBJECT_KEY}`, expiresAt: '2026-12-24T09:00:00Z' },
      null,
    ];
    for (const rawResult of invalidResults) {
      const signer: OssSignedUrlSigner = {
        createSignedUrl: jest.fn().mockResolvedValue(rawResult),
      };
      const { service } = setup({ signer });
      const error = await captureError(() =>
        service.createSignedUrlForFile(createFile(), 'preview'),
      );
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(error.getStatus()).toBe(500);
      expectErrorSanitized(error);
    }
  });

  it('配置缺失/非法时返回 STORAGE_NOT_CONFIGURED，不调用签名器与 STS', async () => {
    const missingDomain = setup({
      config: createConfig({ OSS_CUSTOM_DOMAIN: undefined }),
      stsFake: createStsFake(),
    });
    const missingError = await captureError(() =>
      missingDomain.service.createSignedUrlForFile(createFile(), 'preview'),
    );
    expect(missingError).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect(missingError.getStatus()).toBe(503);
    expect(missingDomain.stsFake.calls).toHaveLength(0);
    expectErrorSanitized(missingError);

    const missingBucketSts = createStsFake();
    const missingBucket = setup({
      config: createConfig({ OSS_BUCKET: undefined }),
      stsFake: missingBucketSts,
    });
    const missingBucketError = await captureError(() =>
      missingBucket.service.createSignedUrlForFile(createFile(), 'download'),
    );
    expect(missingBucketError).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
    expect(missingBucketError.getStatus()).toBe(503);
    expect(missingBucketSts.calls).toHaveLength(0);
    expectErrorSanitized(missingBucketError);

    const invalidDomains = [
      'http://oss.iwujiang.cc',
      'https://oss.iwujiang.cc/files',
      'https://oss.iwujiang.cc?x=1',
      'https://user:pass@oss.iwujiang.cc',
      'not-a-url',
    ];
    for (const badDomain of invalidDomains) {
      const fake = createFakeSigner();
      const { service } = setup({
        config: createStubConfig({ ossCustomDomain: badDomain }),
        signer: fake,
      });
      const error = await captureError(() =>
        service.createSignedUrlForFile(createFile(), 'preview'),
      );
      expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect(error.getStatus()).toBe(503);
      expect(fake.calls).toHaveLength(0);
      expectErrorSanitized(error);
    }
  });

  it('配置 OSS_CDN_DOMAIN 时签名 URL 使用 CDN 域名，签名参数与对象键保持不变', async () => {
    const config = createConfig({ OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc' });
    const stsFake = createStsFake();
    const { service, entries } = setup({ config, stsFake });
    const file = createFile({
      originalName: '演示 视频.mp4',
      mimeType: 'video/mp4',
      extension: 'mp4',
    });

    const result = await service.createSignedUrlForFile(file, 'preview', {
      requestId: 'req-cdn-preview-1',
    });

    const url = new URL(result.url);
    const expires = expectedExpires(600);
    const disposition = buildContentDisposition('inline', file.originalName);
    expect(url.protocol).toBe('https:');
    expect(url.origin).toBe('https://cdn.iwujiang.cc');
    expect(url.host).toBe('cdn.iwujiang.cc');
    expect(url.pathname).toBe(`/${OBJECT_KEY}`);
    expect(url.searchParams.get('response-content-disposition')).toBe(disposition);
    expect(url.searchParams.get('Expires')).toBe(String(expires));
    expect(url.searchParams.get('Signature')).toBe(
      expectedSignature({ objectKey: OBJECT_KEY, expires, disposition }),
    );
    expect(stsFake.calls).toHaveLength(1);
    expect(stsFake.calls[0]?.input.policy).toBe(buildOssSignedUrlSessionPolicy(BUCKET, OBJECT_KEY));
    expectResultSanitized(result);
    expect(entries.some((entry) => entry.level === 'debug')).toBe(true);
    expectLogSanitized(entries, [result.url, '演示 视频.mp4', 'cdn.iwujiang.cc']);
  });

  it('签名器返回的 Host 与生效签名域名不一致时拒绝（避免配置/签名器错配）', async () => {
    const fakeSigner = createFakeSigner({ baseUrl: CUSTOM_DOMAIN });
    const { service } = setup({
      config: createConfig({ OSS_CDN_DOMAIN: 'https://cdn.iwujiang.cc' }),
      signer: fakeSigner,
    });
    const error = await captureError(() => service.createSignedUrlForFile(createFile(), 'preview'));
    expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expectErrorSanitized(error);
  });

  it('STS AssumeRole 失败传播 OSS_STS_FAILED 并脱敏，日志不泄露签名 URL 与凭证', async () => {
    const stsFake = createStsFake();
    stsFake.failNext(
      Object.assign(
        new Error(
          [
            'STS AssumeRole failed',
            `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
            `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
            `SecurityToken=${TEMP_SECURITY_TOKEN}`,
            `url=${MARKER_SIGNED_URL}`,
            `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:signature-secret-marker`,
          ].join('\n'),
        ),
        { code: 'AccessDenied', status: 403, requestId: 'sts-sign-denied-1' },
      ),
    );
    const { service, entries } = setup({ stsFake });

    const error = await captureError(() =>
      service.createSignedUrlForFile(createFile(), 'download', { requestId: 'req-sts-fail-1' }),
    );

    expect(error).toBeInstanceOf(StsClientError);
    expect(error).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      ossCode: 'AccessDenied',
      requestId: 'sts-sign-denied-1',
    });
    expect(error.getStatus()).toBe(502);
    expectErrorSanitized(error);

    const failure = entries.find((entry) => entry.level === 'error');
    expect(failure?.fields).toMatchObject({
      storageType: 'OSS',
      operation: 'createSignedUrl',
      fileId: '42',
      objectKey: OBJECT_KEY,
      purpose: 'download',
      requestId: 'req-sts-fail-1',
      outcome: 'failure',
      errorCode: ErrorCode.OSS_STS_FAILED,
      ossCode: 'AccessDenied',
      ossRequestId: 'sts-sign-denied-1',
    });
    expectLogSanitized(entries, [PERMANENT_ACCESS_KEY_ID, PERMANENT_ACCESS_KEY_SECRET]);
  });

  it('编码失败与签名器异常映射 OSS_SIGN_FAILED 且不泄露 URL、凭证或文件名', async () => {
    const loneSurrogate = await captureError(() =>
      setup().service.createSignedUrlForFile(
        createFile({ originalName: '异常\uD800名称.pdf' }),
        'download',
        { requestId: 'req-encoding-fail-1' },
      ),
    );
    expect(loneSurrogate).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expect(loneSurrogate.getStatus()).toBe(500);
    expectErrorSanitized(loneSurrogate);
    expect(JSON.stringify(loneSurrogate)).not.toContain('异常');

    const rogueError = Object.assign(
      new Error(
        [
          'encode/sign failed',
          `url=${MARKER_SIGNED_URL}`,
          `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
          `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
          `SecurityToken=${TEMP_SECURITY_TOKEN}`,
          `security-token=${TEMP_SECURITY_TOKEN}`,
          `Signature=signature-secret-marker`,
        ].join('\n'),
      ),
      { code: 'SignatureDoesNotMatch', status: 403, requestId: 'oss-sign-fail-1' },
    );
    const rogueSigner: OssSignedUrlSigner = {
      createSignedUrl: jest.fn().mockRejectedValue(rogueError),
    };
    const { service, entries } = setup({ signer: rogueSigner });
    const error = await captureError(() =>
      service.createSignedUrlForFile(createFile(), 'preview', { requestId: 'req-sign-fail-1' }),
    );
    expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    expect(error.getStatus()).toBe(500);
    expect(error.message).toBe('生成 OSS 文件访问地址失败，请稍后重试');
    expectErrorSanitized(error);

    const failure = entries.find((entry) => entry.level === 'error');
    expect(failure?.fields).toMatchObject({
      storageType: 'OSS',
      fileId: '42',
      purpose: 'preview',
      requestId: 'req-sign-fail-1',
      outcome: 'failure',
      errorCode: ErrorCode.OSS_SIGN_FAILED,
    });
    expectLogSanitized(entries, [MARKER_SIGNED_URL]);
  });

  it('入参校验：非 OSS 文件返回 STORAGE_TYPE_MISMATCH；非法 purpose/objectKey/文件名返回 OSS_SIGN_FAILED 且不调用签名器', async () => {
    const fakeSigner = createFakeSigner();
    const { service, entries } = setup({ signer: fakeSigner });

    const localError = await captureError(() =>
      service.createSignedUrlForFile(
        createFile({
          storageType: StorageType.LOCAL,
          storageKey: 'files/ab/local-path-marker.pdf',
        }),
        'preview',
      ),
    );
    expect(localError).toMatchObject({ code: ErrorCode.STORAGE_TYPE_MISMATCH });
    expect(localError.getStatus()).toBe(409);
    expect(fakeSigner.calls).toHaveLength(0);
    expect(JSON.stringify(localError)).not.toContain('local-path-marker');
    const localLog = expectLogSanitized(entries, ['local-path-marker']);
    expect(localLog).not.toContain('"storageType":"OSS"');

    const invalidFileError = await captureError(() =>
      service.createSignedUrlForFile(null as unknown as SignedUrlFileRecord, 'preview'),
    );
    expect(invalidFileError).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });

    for (const purpose of ['inline', '', 'PREVIEW', null, undefined]) {
      const error = await captureError(() =>
        service.createSignedUrlForFile(createFile(), purpose as never),
      );
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(error.getStatus()).toBe(500);
      expectErrorSanitized(error);
    }

    const invalidObjectKeys: unknown[] = [
      '',
      '   ',
      '../secret-object-marker.pdf',
      'dev/files/../secret.pdf',
      '/dev/files/a.pdf',
      'dev/files/a.pdf?x=1',
      'dev/files/a.pdf#frag',
      'dev/files/a*b.pdf',
      'dev/files/a\\b.pdf',
      'dev/files/bad\nname.pdf',
      'a'.repeat(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH + 1),
      null,
      123,
    ];
    for (const objectKey of invalidObjectKeys) {
      const error = await captureError(() =>
        service.createSignedUrlForFile(createFile({ storageKey: objectKey as string }), 'download'),
      );
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(error.getStatus()).toBe(500);
      expectErrorSanitized(error);
      if (typeof objectKey === 'string' && objectKey.length > 0) {
        expect(error.message).not.toContain(objectKey);
        expect(JSON.stringify(error)).not.toContain(objectKey);
      }
    }

    const invalidNames: unknown[] = [
      '',
      '   ',
      'a/b.pdf',
      'a\\b.pdf',
      'bad\r\nX-Injected: 1.pdf',
      'bad\rname.pdf',
      'bad\nname.pdf',
      'bad\u0000name.pdf',
      '.',
      '..',
      '张'.repeat(256),
      null,
      123,
    ];
    for (const name of invalidNames) {
      const error = await captureError(() =>
        service.createSignedUrlForFile(createFile({ originalName: name as string }), 'download'),
      );
      expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
      expect(error.getStatus()).toBe(500);
      expectErrorSanitized(error);
      expect(error.message).not.toContain('X-Injected');
      expect(error.message).not.toMatch(/[\r\n]/);
    }

    expect(fakeSigner.calls).toHaveLength(0);
    expectLogSanitized(entries, ['secret-object-marker', 'X-Injected', 'local-path-marker']);
  });

  it('日志捕获：成功与失败日志均不含签名 URL、查询参数、临时/永久凭证与原始文件名', async () => {
    const { service, entries } = setup();
    const result = await service.createSignedUrlForFile(
      createFile({ originalName: '机密 文档(1).pdf' }),
      'download',
      { requestId: 'req-log-1' },
    );
    const logOutput = expectLogSanitized(entries, [
      result.url,
      '机密 文档',
      'Signature',
      'OSSAccessKeyId',
      'security-token',
      'response-content-disposition',
    ]);
    expect(logOutput).toContain('"fileId":"42"');
    expect(logOutput).toContain('"purpose":"download"');
    expect(logOutput).toContain('"requestId":"req-log-1"');
    expect(logOutput).toContain('"outcome":"success"');

    const noLoggerService = new OssFileSignedUrlService(createFakeSigner(), createConfig());
    const noLoggerResult = await noLoggerService.createSignedUrlForFile(createFile(), 'preview');
    expect(noLoggerResult.url).toContain(`${CUSTOM_DOMAIN}/${OBJECT_KEY}`);
    expect(noLoggerResult.expiresAt).toBe(new Date(expectedExpires(600) * 1000).toISOString());

    const failingSigner: OssSignedUrlSigner = {
      createSignedUrl: jest
        .fn<Promise<never>, [OssSignedUrlInput]>()
        .mockRejectedValue(new Error(`签名失败 ${MARKER_SIGNED_URL}`)),
    };
    const failed = setup({ signer: failingSigner });
    const error = await captureError(() =>
      failed.service.createSignedUrlForFile(createFile(), 'preview', {
        requestId: 'req-log-2',
      }),
    );
    expect(error).toMatchObject({ code: ErrorCode.OSS_SIGN_FAILED });
    const failedLog = expectLogSanitized(failed.entries, [MARKER_SIGNED_URL]);
    expect(failedLog).toContain('"fileId":"42"');
    expect(failedLog).toContain('"outcome":"failure"');
    expect(failedLog).toContain('"requestId":"req-log-2"');
    expect(failedLog).not.toContain('Signature');
    expect(failedLog).not.toContain('OSSAccessKeyId');
    expect(failedLog).not.toContain('security-token');
  });
});
