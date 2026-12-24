import * as http from 'node:http';
import { randomUUID } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, File as PrismaFile, StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import {
  createOssSignedUrlSignerFromConfig,
  OSS_SIGNED_URL_SIGNER,
  type OssSignedUrlSigner,
} from '../storage/oss/oss-signed-url';
import { STS_CLIENT } from '../storage/oss/sts-client.types';
import { StorageService } from '../storage/storage.types';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { StsFakeClient } from '../test-utils/sts-fake.client';
import { resetTestStorage } from '../test-utils/storage';
import { buildContentDisposition } from './content-disposition';
import { FILE_CONTENT_SECURITY_POLICY } from './file-preview-policy';
import { OSS_SVG_PROXY_CONTENT_TYPE } from './oss-svg-proxy.service';

const BUCKET = 'arkiv-svg-proxy-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tSvgProxyPermanentKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'svg-proxy-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.svgProxyTempAccessKeyId';
const TEMP_ACCESS_KEY_SECRET = 'svg-proxy-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'svg-proxy-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.svg-proxy-test.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 3600;
const SIGNED_URL_TTL_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T09:00:00.000Z');
const SVG_PREFIX = '<svg xmlns="http://www.w3.org/2000/svg"><text>';
const SVG_SUFFIX = '</text></svg>';

const OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: 'https://oss-cn-shenzhen.aliyuncs.com',
  OSS_INTERNAL_ENDPOINT: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_ACCESS_KEY_ID: PERMANENT_ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: PERMANENT_ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: UPLOAD_PREFIX,
  OSS_STS_DURATION_SECONDS: String(STS_DURATION_SECONDS),
  OSS_SIGNED_URL_TTL_SECONDS: String(SIGNED_URL_TTL_SECONDS),
};

const FORBIDDEN_RESPONSE_KEYS = [
  'storageKey',
  'storage_key',
  'objectKey',
  'object_key',
  'ossObjectKey',
  'oss_object_key',
  'ossUploadId',
  'oss_upload_id',
  'ossBucket',
  'oss_bucket',
  'uploadId',
  'bucket',
];

interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  args: unknown[];
}

interface HttpResponseLike {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text?: string;
  body: unknown;
}

interface SeedFileOptions {
  originalName: string;
  storageType?: StorageType;
  extension?: string;
  category?: FileCategory;
  mimeType?: string;
  storageKey?: string;
  size?: number;
}

interface SeedOssSvgOptions {
  originalName?: string;
  extension?: string;
  category?: FileCategory;
  mimeType?: string;
  content?: Buffer | string;
  dbSize?: number;
  etag?: string;
}

function createAppConfig(): AppConfigService {
  const raw: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.DATABASE_URL ?? 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test',
    DATA_DIR: process.env.DATA_DIR ?? '/tmp/arkiv-test-data',
    ...OSS_ENV,
  };
  const validated: ValidatedEnv = validateEnvironment(raw);
  const configService = new ConfigService<ValidatedEnv, true>(validated);
  (configService as unknown as { skipProcessEnv: boolean }).skipProcessEnv = true;
  return new AppConfigService(configService);
}

function collectForbiddenKeys(value: unknown, path: string, found: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectForbiddenKeys(item, `${path}[${index}]`, found));
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_RESPONSE_KEYS.includes(key)) {
      found.push(`${path}.${key}`);
    }
    collectForbiddenKeys(child, `${path}.${key}`, found);
  }
}

function getHeader(res: HttpResponseLike, name: string): string | undefined {
  const value = res.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

function svgContent(label: string): Buffer {
  return Buffer.from(`${SVG_PREFIX}${label}${SVG_SUFFIX}`, 'utf8');
}

function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const startedAt = Date.now();
    const check = (): void => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('等待条件超时'));
        return;
      }
      setTimeout(check, 10);
    };
    check();
  });
}

describe('OSS SVG 服务端代理（安全头与 Range）', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let signer: OssSignedUrlSigner;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let serverPort: number;
  const logEntries: LogEntry[] = [];

  jest.setTimeout(30_000);

  beforeAll(async () => {
    const capture =
      (level: LogEntry['level']) =>
      (...args: unknown[]): void => {
        logEntries.push({ level, args });
      };
    debugSpy = jest.spyOn(PinoLogger.prototype, 'debug').mockImplementation(capture('debug'));
    infoSpy = jest.spyOn(PinoLogger.prototype, 'info').mockImplementation(capture('info'));
    warnSpy = jest.spyOn(PinoLogger.prototype, 'warn').mockImplementation(capture('warn'));
    errorSpy = jest.spyOn(PinoLogger.prototype, 'error').mockImplementation(capture('error'));

    ossFake = new OssFakeClient({ bucket: BUCKET });
    stsFake = new StsFakeClient({
      roleArn: ROLE_ARN,
      now: () => FIXED_NOW,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    const appConfig = createAppConfig();
    signer = createOssSignedUrlSignerFromConfig(appConfig, stsFake, { now: () => FIXED_NOW });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OSS_CLIENT)
      .useValue(ossFake)
      .overrideProvider(STS_CLIENT)
      .useValue(stsFake)
      .overrideProvider(OSS_SIGNED_URL_SIGNER)
      .useValue(signer)
      .overrideProvider(AppConfigService)
      .useValue(appConfig)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') {
      throw new Error('测试 HTTP 服务未监听端口');
    }
    serverPort = address.port;
    prisma = app.get(PrismaService);
    storage = app.get(StorageService);
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
    await resetTestStorage(storage);
    ossFake.reset();
    stsFake.reset();
    logEntries.length = 0;
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  async function setupUser(username: string): Promise<string> {
    await createTestUser(prisma, { username });
    return loginTestUser(app, username, 'TestPass1');
  }

  async function seedFile(options: SeedFileOptions): Promise<PrismaFile> {
    const storageType = options.storageType ?? StorageType.OSS;
    const extension = options.extension ?? 'svg';
    const safeExtension = /^[a-z0-9]{1,16}$/i.test(extension) ? extension.toLowerCase() : 'bin';
    const storageKey =
      options.storageKey ??
      (storageType === StorageType.OSS
        ? `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.${safeExtension}`
        : `files/ab/${randomUUID()}.${safeExtension}`);
    const mimeType =
      options.mimeType ??
      (extension.toLowerCase() === 'svg' ? 'image/svg+xml' : 'application/octet-stream');
    return prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType,
        storageKey,
        extension,
        category: options.category ?? FileCategory.IMAGE,
        mimeType,
        size: BigInt(options.size ?? 0),
        uploaderUsername: 'seed_user',
      },
    });
  }

  async function seedOssSvg(
    options: SeedOssSvgOptions = {},
  ): Promise<{ file: PrismaFile; content: Buffer }> {
    const content = Buffer.isBuffer(options.content)
      ? options.content
      : Buffer.from(options.content ?? svgContent('图标').toString('utf8'), 'utf8');
    const extension = options.extension ?? 'svg';
    const file = await seedFile({
      originalName: options.originalName ?? '图标.svg',
      extension,
      category: options.category ?? FileCategory.IMAGE,
      mimeType:
        options.mimeType ??
        (extension.toLowerCase() === 'svg' ? 'image/svg+xml' : 'application/octet-stream'),
      size: options.dbSize ?? content.length,
    });
    ossFake.seedObject({
      objectKey: file.storageKey,
      content,
      contentType: options.mimeType ?? 'image/svg+xml',
      ...(options.etag !== undefined ? { etag: options.etag } : {}),
    });
    return { file, content };
  }

  async function seedLocalSvg(content: Buffer, originalName = '本地图标.svg'): Promise<PrismaFile> {
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([content]));
    const storageKey = await storage.commitTempToFinal(temp.storageKey, 'svg');
    return prisma.file.create({
      data: {
        originalName,
        storageType: StorageType.LOCAL,
        storageKey,
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
        size: BigInt(content.length),
        uploaderUsername: 'local_seed',
      },
    });
  }

  function serializeLogs(): string {
    return JSON.stringify(logEntries, (_key, value: unknown) => {
      if (value instanceof Error) {
        return { name: value.name, message: value.message, stack: value.stack };
      }
      if (typeof value === 'bigint') return value.toString();
      return value;
    });
  }

  function expectLogsSanitized(additionalForbidden: string[] = []): string {
    const output = serializeLogs();
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_ID,
      TEMP_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
      ...additionalForbidden,
    ]) {
      expect(output).not.toContain(marker);
    }
    expect(output).not.toContain('Signature=');
    expect(output).not.toContain('OSSAccessKeyId=');
    expect(output).not.toContain('security-token=');
    expect(output).not.toContain('response-content-disposition');
    expect(output).not.toContain('response-content-type');
    return output;
  }

  function expectResponseSanitized(
    res: HttpResponseLike,
    forbidden: string[] = [],
    options: { allowOriginalName?: boolean } = {},
  ): void {
    const location = getHeader(res, 'location') ?? '';
    const headersText = JSON.stringify(res.headers);
    const bodyBuffer = Buffer.isBuffer(res.body) ? res.body.toString('utf8') : '';
    const serialized = `${res.text ?? ''} ${bodyBuffer} ${JSON.stringify(res.body ?? {})} ${location} ${headersText}`;
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_ID,
      TEMP_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
      ...forbidden,
    ]) {
      expect(serialized).not.toContain(marker);
    }
    expect(serialized).not.toContain('OSSAccessKeyId=');
    expect(serialized).not.toContain('Signature=');
    expect(serialized).not.toContain('security-token=');
    expect(location).toBe('');
    const forbiddenKeys: string[] = [];
    collectForbiddenKeys(res.body, 'body', forbiddenKeys);
    expect(forbiddenKeys).toEqual([]);
    if (options.allowOriginalName !== true) {
      expect(headersText).not.toContain(CUSTOM_DOMAIN);
    }
  }

  function expectSvgSecurityHeaders(res: HttpResponseLike): void {
    expect(getHeader(res, 'content-security-policy')).toBe(FILE_CONTENT_SECURITY_POLICY);
    expect(FILE_CONTENT_SECURITY_POLICY).toBe(
      "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(getHeader(res, 'x-content-type-options')).toBe('nosniff');
    expect(getHeader(res, 'cache-control')).toBe('private, no-store');
    expect(getHeader(res, 'accept-ranges')).toBe('bytes');
    expect(getHeader(res, 'content-type')).toBe(OSS_SVG_PROXY_CONTENT_TYPE);
    expect(getHeader(res, 'content-disposition')).toMatch(/^inline; filename="/);
    expect(getHeader(res, 'location')).toBeUndefined();
  }

  function expectProxyLogSuccess(
    logOutput: string,
    input: { fileId: string; requestId: string; status: number; bytes?: number },
  ): void {
    expect(logOutput).toContain('"operation":"proxySvg"');
    expect(logOutput).toContain('"storageType":"OSS"');
    expect(logOutput).toContain(`"fileId":"${input.fileId}"`);
    expect(logOutput).toContain(`"requestId":"${input.requestId}"`);
    expect(logOutput).toContain(`"status":${input.status}`);
    expect(logOutput).toContain('"outcome":"success"');
    if (input.bytes !== undefined) {
      expect(logOutput).toContain(`"bytes":${input.bytes}`);
    }
  }

  it('未登录 401、非法/不存在 ID 404：不调用 OSS/STS，响应脱敏', async () => {
    const { file } = await seedOssSvg();
    const server = app.getHttpServer();
    const fileId = file.id.toString();

    const anonymous = await request(server)
      .get(`/api/files/${fileId}/content`)
      .set('x-request-id', 'req-svg-proxy-anon');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(anonymous.headers['cache-control']).toBe('no-store');
    expect(anonymous.headers.location).toBeUndefined();

    const cookie = await setupUser('svg_proxy_auth_user');
    for (const path of [
      '/api/files/abc/content',
      '/api/files/0/content',
      '/api/files/999999/content',
    ]) {
      const res = await request(server).get(path).set('Cookie', cookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers.location).toBeUndefined();
      expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    }

    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('完整 GET 200：流式返回、安全头/CSP/no-store、ETag/inline、正确日志且不泄露直链/对象键/凭证', async () => {
    const cookie = await setupUser('svg_proxy_full_user');
    const { file, content } = await seedOssSvg({
      originalName: '图标 预览.svg',
      content: svgContent('完整 GET 内容'),
      etag: '"svg-full-etag-1"',
    });
    const requestId = 'req-svg-proxy-full-1';
    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('x-request-id', requestId);

    expect(res.status).toBe(200);
    expect(getHeader(res, 'content-length')).toBe(String(content.length));
    expect(getHeader(res, 'etag')).toBe('"svg-full-etag-1"');
    expect(getHeader(res, 'content-disposition')).toBe(
      buildContentDisposition('inline', '图标 预览.svg'),
    );
    expectSvgSecurityHeaders(res);
    expect(Buffer.from(res.body as Buffer).equals(content)).toBe(true);
    expect(getHeader(res, 'x-request-id')).toBe(requestId);
    expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);

    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);
    expect(ossFake.calls.every((call) => call.objectKey === file.storageKey)).toBe(true);
    const getCall = ossFake.calls[1];
    expect(getCall?.input).toMatchObject({ objectKey: file.storageKey });
    expect((getCall?.input as { range?: unknown }).range).toBeUndefined();
    expect(stsFake.calls).toHaveLength(0);

    const logOutput = expectLogsSanitized([
      file.storageKey,
      CUSTOM_DOMAIN,
      BUCKET,
      file.originalName,
    ]);
    expectProxyLogSuccess(logOutput, {
      fileId: file.id.toString(),
      requestId,
      status: 200,
      bytes: content.length,
    });
  });

  it('SVG 识别复用 7.2 策略：扩展名大小写/原始文件名/MIME/svgz 变体均走服务端代理', async () => {
    const cookie = await setupUser('svg_proxy_variants_user');
    const variants: Array<{
      originalName: string;
      extension: string;
      category: FileCategory;
      mimeType: string;
    }> = [
      {
        originalName: '图标.svg',
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
      },
      {
        originalName: '大写扩展名.SVG',
        extension: 'SVG',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
      },
      {
        originalName: '仅MIME.xml',
        extension: 'xml',
        category: FileCategory.IMAGE,
        mimeType: 'IMAGE/SVG+XML; charset=utf-8',
      },
      {
        originalName: '仅扩展名.png',
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'application/octet-stream',
      },
      {
        originalName: '压缩图.svgz',
        extension: 'svgz',
        category: FileCategory.OTHER,
        mimeType: 'image/svg+xml',
      },
      {
        originalName: '文件名识别.svg',
        extension: 'png',
        category: FileCategory.IMAGE,
        mimeType: 'image/png',
      },
    ];
    const storageKeys: string[] = [];

    for (const [index, variant] of variants.entries()) {
      const content = svgContent(`variant-${index + 1}`);
      const { file } = await seedOssSvg({
        ...variant,
        content,
      });
      storageKeys.push(file.storageKey);
      const res = await request(app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie)
        .set('x-request-id', `req-svg-proxy-variant-${index + 1}`);
      expect(res.status).toBe(200);
      expect(getHeader(res, 'content-length')).toBe(String(content.length));
      expectSvgSecurityHeaders(res);
      expect(Buffer.from(res.body as Buffer).equals(content)).toBe(true);
      expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    }

    expect(ossFake.calls.filter((call) => call.operation === 'getObject')).toHaveLength(
      variants.length,
    );
    expect(ossFake.calls.filter((call) => call.operation === 'headObject')).toHaveLength(
      variants.length,
    );
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([...storageKeys, CUSTOM_DOMAIN, BUCKET]);
  });

  it('Range 206：首段/中段/开放尾/后缀/越界截断，OSS getObject 传入闭合区间', async () => {
    const cookie = await setupUser('svg_proxy_range_user');
    const content = Buffer.from('0123456789');
    const { file } = await seedOssSvg({ content });
    const url = `/api/files/${file.id.toString()}/content`;
    const cases: Array<[string, string, string, { start: number; end: number }]> = [
      ['bytes=0-3', '0-3/10', '0123', { start: 0, end: 3 }],
      ['bytes=3-6', '3-6/10', '3456', { start: 3, end: 6 }],
      ['bytes=7-', '7-9/10', '789', { start: 7, end: 9 }],
      ['bytes=-2', '8-9/10', '89', { start: 8, end: 9 }],
      ['bytes=5-100', '5-9/10', '56789', { start: 5, end: 9 }],
    ];

    for (const [range, contentRange, expected, expectedRange] of cases) {
      ossFake.resetCalls();
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', cookie)
        .set('Range', range);
      expect(res.status).toBe(206);
      expect(getHeader(res, 'content-range')).toBe(`bytes ${contentRange}`);
      expect(getHeader(res, 'content-length')).toBe(String(expected.length));
      expect(getHeader(res, 'etag')).toBeTruthy();
      expectSvgSecurityHeaders(res);
      expect(Buffer.from(res.body as Buffer).toString('utf8')).toBe(expected);

      expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);
      const getCall = ossFake.calls[1];
      expect(getCall?.objectKey).toBe(file.storageKey);
      expect(getCall?.input).toMatchObject({
        objectKey: file.storageKey,
        range: expectedRange,
      });
      expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    }
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('非法/越界/多区间 Range 与 0 字节文件：416 + Content-Range bytes */size，不调用 getObject', async () => {
    const cookie = await setupUser('svg_proxy_range_416_user');
    const content = Buffer.from('0123456789');
    const { file } = await seedOssSvg({ content });
    const url = `/api/files/${file.id.toString()}/content`;

    for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=0-1,3-4', 'bytes=abc', 'bytes=-0']) {
      ossFake.resetCalls();
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', cookie)
        .set('Range', range);
      expect(res.status).toBe(416);
      expect(getHeader(res, 'content-range')).toBe('bytes */10');
      expect(getHeader(res, 'content-type')).toBe('application/json; charset=utf-8');
      expect(getHeader(res, 'content-security-policy')).toBe(FILE_CONTENT_SECURITY_POLICY);
      expect(getHeader(res, 'x-content-type-options')).toBe('nosniff');
      expect(getHeader(res, 'cache-control')).toBe('private, no-store');
      expect(getHeader(res, 'accept-ranges')).toBe('bytes');
      expect(getHeader(res, 'etag')).toBeTruthy();
      expect(res.body).toMatchObject({
        code: 'RANGE_NOT_SATISFIABLE',
        message: '请求的范围无法满足',
      });
      expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
      expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    }

    const empty = await seedOssSvg({
      content: Buffer.alloc(0),
      originalName: '空文件.svg',
    });
    ossFake.resetCalls();
    const emptyUrl = `/api/files/${empty.file.id.toString()}/content`;
    const full = await request(app.getHttpServer()).get(emptyUrl).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(getHeader(full, 'content-length')).toBe('0');
    expectSvgSecurityHeaders(full);
    expect((full.body as Buffer).length).toBe(0);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);

    ossFake.resetCalls();
    const emptyRange = await request(app.getHttpServer())
      .get(emptyUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-');
    expect(emptyRange.status).toBe(416);
    expect(getHeader(emptyRange, 'content-range')).toBe('bytes */0');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey, empty.file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('HEAD：不发送 body，返回同等头（含 Range 206），不调用 getObject', async () => {
    const cookie = await setupUser('svg_proxy_head_user');
    const content = Buffer.from('0123456789');
    const { file } = await seedOssSvg({ content, etag: '"svg-head-etag"' });
    const url = `/api/files/${file.id.toString()}/content`;
    const server = app.getHttpServer();

    const full = await request(server).head(url).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(getHeader(full, 'content-length')).toBe('10');
    expect(getHeader(full, 'etag')).toBe('"svg-head-etag"');
    expectSvgSecurityHeaders(full);
    expect(full.text ?? '').toBe('');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);

    ossFake.resetCalls();
    const ranged = await request(server).head(url).set('Cookie', cookie).set('Range', 'bytes=2-5');
    expect(ranged.status).toBe(206);
    expect(getHeader(ranged, 'content-range')).toBe('bytes 2-5/10');
    expect(getHeader(ranged, 'content-length')).toBe('4');
    expectSvgSecurityHeaders(ranged);
    expect(ranged.text ?? '').toBe('');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('If-None-Match：无 Range 匹配返回 304（不调用 getObject），带 Range 仍返回 206', async () => {
    const cookie = await setupUser('svg_proxy_etag_user');
    const content = Buffer.from('0123456789');
    const { file } = await seedOssSvg({ content, etag: '"svg-conditional-etag"' });
    const url = `/api/files/${file.id.toString()}/content`;
    const server = app.getHttpServer();

    const first = await request(server).get(url).set('Cookie', cookie);
    expect(first.status).toBe(200);
    expect(getHeader(first, 'etag')).toBe('"svg-conditional-etag"');

    ossFake.resetCalls();
    const cached = await request(server)
      .get(url)
      .set('Cookie', cookie)
      .set('If-None-Match', '"svg-conditional-etag"');
    expect(cached.status).toBe(304);
    expect(cached.text ?? '').toBe('');
    expect(getHeader(cached, 'etag')).toBe('"svg-conditional-etag"');
    expect(getHeader(cached, 'content-security-policy')).toBe(FILE_CONTENT_SECURITY_POLICY);
    expect(getHeader(cached, 'x-content-type-options')).toBe('nosniff');
    expect(getHeader(cached, 'cache-control')).toBe('private, no-store');
    expect(getHeader(cached, 'accept-ranges')).toBe('bytes');
    expect(getHeader(cached, 'location')).toBeUndefined();
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);

    ossFake.resetCalls();
    const ranged = await request(server)
      .get(url)
      .set('Cookie', cookie)
      .set('If-None-Match', '"svg-conditional-etag"')
      .set('Range', 'bytes=0-3');
    expect(ranged.status).toBe(206);
    expect(Buffer.from(ranged.body as Buffer).toString('utf8')).toBe('0123');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);

    ossFake.resetCalls();
    const headCached = await request(server)
      .head(url)
      .set('Cookie', cookie)
      .set('If-None-Match', '"svg-conditional-etag"');
    expect(headCached.status).toBe(304);
    expect(headCached.text ?? '').toBe('');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('客户端断开连接时销毁 OSS 流，日志脱敏且含 requestId/fileId', async () => {
    const cookie = await setupUser('svg_proxy_abort_user');
    const content = Buffer.alloc(100, 0x61);
    const { file } = await seedOssSvg({ content });
    const slowStream = new PassThrough();
    const originalGetObject = ossFake.getObject.bind(ossFake);
    const getObjectSpy = jest.spyOn(ossFake, 'getObject').mockImplementation(async (input) => {
      const result = await originalGetObject(input);
      return { ...result, stream: slowStream };
    });
    try {
      const streamClosed = new Promise<void>((resolve) => {
        slowStream.once('close', () => resolve());
      });
      // 先写入部分数据使代理发送响应头与首块；之后保持流打开模拟慢 OSS。
      slowStream.write(Buffer.from('0123456789abcdef'));
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('等待响应首块超时')), 5000);
        let settled = false;
        const finish = (error?: Error): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error);
          else resolve();
        };
        const req = http.get(
          {
            host: '127.0.0.1',
            port: serverPort,
            path: `/api/files/${file.id.toString()}/content`,
            headers: {
              Cookie: cookie,
              'x-request-id': 'req-svg-proxy-abort-1',
            },
          },
          (res) => {
            expect(res.statusCode).toBe(200);
            res.once('data', () => {
              res.destroy();
              req.destroy();
              finish();
            });
            res.on('error', () => {
              // 客户端主动销毁响应流时允许出现连接中断错误
            });
          },
        );
        req.on('error', (error) => {
          if (settled || (error as { code?: string }).code === 'ECONNRESET') return;
          finish(error);
        });
      });

      let closeTimeout: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          streamClosed,
          new Promise<never>((_, reject) => {
            closeTimeout = setTimeout(() => reject(new Error('客户端断开后未销毁 OSS 流')), 3000);
          }),
        ]);
      } finally {
        if (closeTimeout) clearTimeout(closeTimeout);
      }
      expect(slowStream.destroyed).toBe(true);
      await waitFor(() => serializeLogs().includes('req-svg-proxy-abort-1'));
      const logOutput = expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
      expect(logOutput).toContain('"operation":"proxySvg"');
      expect(logOutput).toContain('"storageType":"OSS"');
      expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
      expect(logOutput).toContain('"requestId":"req-svg-proxy-abort-1"');
      expect(logOutput).toContain('"outcome":"aborted"');
    } finally {
      getObjectSpy.mockRestore();
      if (!slowStream.destroyed) slowStream.destroy();
    }
  });

  it('对象缺失：OSS 无对象返回 404 OSS_OBJECT_NOT_FOUND，不调用 getObject，日志脱敏', async () => {
    const cookie = await setupUser('svg_proxy_missing_user');
    const file = await seedFile({
      originalName: '缺失.svg',
      size: 123,
    });
    const requestId = 'req-svg-proxy-missing-1';
    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('x-request-id', requestId);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'OSS_OBJECT_NOT_FOUND' });
    expect((res.body as { message: string }).message).toMatch(/[\u4e00-\u9fff]/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.location).toBeUndefined();
    expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
    expect(stsFake.calls).toHaveLength(0);

    const logOutput = expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    expect(logOutput).toContain('"operation":"proxySvg"');
    expect(logOutput).toContain('"storageType":"OSS"');
    expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
    expect(logOutput).toContain(`"requestId":"${requestId}"`);
    expect(logOutput).toContain('"outcome":"failure"');
    expect(logOutput).toContain('"errorCode":"OSS_OBJECT_NOT_FOUND"');

    ossFake.resetCalls();
    const headMissing = await request(app.getHttpServer())
      .head(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie);
    expect(headMissing.status).toBe(404);
    expect(headMissing.text ?? '').toBe('');
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
  });

  it('HeadObject 成功但 GetObject 返回 NoSuchKey：映射 OSS_OBJECT_NOT_FOUND/404 并脱敏', async () => {
    const cookie = await setupUser('svg_proxy_get_missing_user');
    const { file } = await seedOssSvg();
    ossFake.failNext('getObject', {
      code: 'NoSuchKey',
      status: 404,
      requestId: 'oss-get-missing-1',
      message: `NoSuchKey: AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
    });
    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('x-request-id', 'req-svg-proxy-get-missing-1');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      code: 'OSS_OBJECT_NOT_FOUND',
      details: { ossCode: 'NoSuchKey', requestId: 'oss-get-missing-1' },
    });
    expect(res.headers.location).toBeUndefined();
    expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);
    const logOutput = expectLogsSanitized([file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    expect(logOutput).toContain('"errorCode":"OSS_OBJECT_NOT_FOUND"');
    expect(logOutput).toContain('"ossCode":"NoSuchKey"');
    expect(logOutput).toContain('"ossRequestId":"oss-get-missing-1"');
  });

  it('OSS 不可达/AccessDenied：返回 502 OSS_UPLOAD_FAILED，响应与日志脱敏并含 fileId/requestId/ossCode', async () => {
    const cookie = await setupUser('svg_proxy_unreachable_user');
    const { file } = await seedOssSvg();
    const markerSignedUrl =
      `${CUSTOM_DOMAIN}/${file.storageKey}?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
      `&Expires=1798099200&Signature=signature-secret-marker&security-token=${TEMP_SECURITY_TOKEN}`;
    ossFake.failNext('headObject', {
      code: 'AccessDenied',
      status: 403,
      requestId: 'oss-head-denied-1',
      message: [
        'AccessDenied: head object failed',
        `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
        `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
        `SecurityToken=${TEMP_SECURITY_TOKEN}`,
        `Signature=signature-secret-marker`,
        `url=${markerSignedUrl}`,
        `bucket=${BUCKET}`,
        `key=${file.storageKey}`,
      ].join(' '),
    });
    const requestId = 'req-svg-proxy-denied-1';
    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('x-request-id', requestId);

    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: { ossCode: 'AccessDenied', requestId: 'oss-head-denied-1' },
    });
    expect((res.body as { message: string }).message).toMatch(/[\u4e00-\u9fff]/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.location).toBeUndefined();
    expectResponseSanitized(res, [
      file.storageKey,
      CUSTOM_DOMAIN,
      BUCKET,
      markerSignedUrl,
      'signature-secret-marker',
    ]);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject']);
    expect(stsFake.calls).toHaveLength(0);

    const logOutput = expectLogsSanitized([
      file.storageKey,
      CUSTOM_DOMAIN,
      BUCKET,
      markerSignedUrl,
      'signature-secret-marker',
    ]);
    expect(logOutput).toContain('"operation":"proxySvg"');
    expect(logOutput).toContain('"storageType":"OSS"');
    expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
    expect(logOutput).toContain(`"requestId":"${requestId}"`);
    expect(logOutput).toContain('"outcome":"failure"');
    expect(logOutput).toContain('"stage":"headObject"');
    expect(logOutput).toContain('"errorCode":"OSS_UPLOAD_FAILED"');
    expect(logOutput).toContain('"ossCode":"AccessDenied"');
    expect(logOutput).toContain('"ossRequestId":"oss-head-denied-1"');
  });

  it('GetObject 失败（ServiceUnavailable）：返回 502 OSS_UPLOAD_FAILED，日志脱敏', async () => {
    const cookie = await setupUser('svg_proxy_get_fail_user');
    const { file } = await seedOssSvg();
    ossFake.failNext('getObject', {
      code: 'ServiceUnavailable',
      status: 503,
      requestId: 'oss-get-unavailable-1',
      message: `ServiceUnavailable: SecurityToken=${TEMP_SECURITY_TOKEN} Signature=signature-leak-marker`,
    });
    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('x-request-id', 'req-svg-proxy-get-fail-1');
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      code: 'OSS_UPLOAD_FAILED',
      details: { ossCode: 'ServiceUnavailable', requestId: 'oss-get-unavailable-1' },
    });
    expect(res.headers.location).toBeUndefined();
    expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET, 'signature-leak-marker']);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);
    const logOutput = expectLogsSanitized([
      file.storageKey,
      CUSTOM_DOMAIN,
      BUCKET,
      'signature-leak-marker',
    ]);
    expect(logOutput).toContain('"stage":"getObject"');
    expect(logOutput).toContain('"errorCode":"OSS_UPLOAD_FAILED"');
    expect(logOutput).toContain('"ossCode":"ServiceUnavailable"');
    expect(logOutput).toContain('"ossRequestId":"oss-get-unavailable-1"');
  });

  it('getObject 返回长度与预期不一致时销毁流并返回 502，不输出错误响应头', async () => {
    const cookie = await setupUser('svg_proxy_mismatch_user');
    const { file } = await seedOssSvg({ content: Buffer.from('0123456789') });
    const mismatchStream = new PassThrough();
    mismatchStream.write(Buffer.from('0123456789'));
    const originalGetObject = ossFake.getObject.bind(ossFake);
    const getObjectSpy = jest.spyOn(ossFake, 'getObject').mockImplementation(async (input) => {
      const result = await originalGetObject(input);
      return { ...result, stream: mismatchStream, contentLength: 999 };
    });
    try {
      const res = await request(app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie);
      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({ code: 'OSS_UPLOAD_FAILED' });
      expect(res.headers['content-security-policy']).toBeUndefined();
      expect(res.headers.location).toBeUndefined();
      expect(mismatchStream.destroyed).toBe(true);
      expectResponseSanitized(res, [file.storageKey, CUSTOM_DOMAIN, BUCKET]);
    } finally {
      getObjectSpy.mockRestore();
      if (!mismatchStream.destroyed) mismatchStream.destroy();
    }
  });

  it('不接受客户端传入的对象键/查询参数，仅使用数据库记录映射且不返回 OSS 直连地址', async () => {
    const cookie = await setupUser('svg_proxy_override_user');
    const first = await seedOssSvg({
      originalName: '目标文件 A.svg',
      content: svgContent('目标文件 A'),
    });
    const second = await seedOssSvg({
      originalName: '另一对象 B.svg',
      content: svgContent('另一对象 B'),
    });
    const maliciousQuery = new URLSearchParams({
      objectKey: second.file.storageKey,
      key: second.file.storageKey,
      storageKey: second.file.storageKey,
      bucket: BUCKET,
      url: `${CUSTOM_DOMAIN}/${second.file.storageKey}`,
    });
    const res = await request(app.getHttpServer())
      .get(`/api/files/${first.file.id.toString()}/content?${maliciousQuery.toString()}`)
      .set('Cookie', cookie)
      .set('x-request-id', 'req-svg-proxy-override-1');

    expect(res.status).toBe(200);
    expectSvgSecurityHeaders(res);
    expect(Buffer.from(res.body as Buffer).equals(first.content)).toBe(true);
    expectResponseSanitized(res, [
      first.file.storageKey,
      second.file.storageKey,
      CUSTOM_DOMAIN,
      BUCKET,
    ]);
    expect(ossFake.calls.map((call) => call.operation)).toEqual(['headObject', 'getObject']);
    expect(ossFake.calls.every((call) => call.objectKey === first.file.storageKey)).toBe(true);
    expect(ossFake.calls.some((call) => call.objectKey === second.file.storageKey)).toBe(false);
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([first.file.storageKey, second.file.storageKey, CUSTOM_DOMAIN, BUCKET]);
  });

  it('本地 SVG 仍走本地流式响应（Range/HEAD、CSP/nosniff/no-store、中文文件名），不调用 OSS/STS', async () => {
    const cookie = await setupUser('svg_proxy_local_user');
    const content = Buffer.from('本地 SVG 回归内容-0123456789');
    const originalName = '本地 图标(终稿).svg';
    const file = await seedLocalSvg(content, originalName);
    const url = `/api/files/${file.id.toString()}/content`;
    const server = app.getHttpServer();
    const encodedName = encodeURIComponent(originalName).replace(
      /[!'()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );

    const full = await request(server).get(url).set('Cookie', cookie);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toContain('image/svg+xml');
    expect(full.headers['content-disposition']).toMatch(/^inline; filename="/);
    expect(full.headers['content-disposition']).toContain(`filename*=UTF-8''${encodedName}`);
    expect(full.headers['content-security-policy']).toBe(FILE_CONTENT_SECURITY_POLICY);
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    expect(full.headers['cache-control']).toBe('private, no-store');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(Buffer.from(full.body as Buffer).equals(content)).toBe(true);

    const ranged = await request(server).get(url).set('Cookie', cookie).set('Range', 'bytes=0-9');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe(`bytes 0-9/${content.length}`);
    expect(Buffer.from(ranged.body as Buffer).equals(content.subarray(0, 10))).toBe(true);

    const head = await request(server).head(url).set('Cookie', cookie);
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(String(content.length));
    expect(head.text ?? '').toBe('');

    expect(ossFake.calls).toHaveLength(0);
    expect(stsFake.calls).toHaveLength(0);
  });

  it('单个慢 OSS 请求不阻塞登录、文件列表等其他接口', async () => {
    const cookie = await setupUser('svg_proxy_slow_oss_user');
    const { file, content } = await seedOssSvg({ content: svgContent('慢请求隔离') });
    const originalHead = ossFake.headObject.bind(ossFake);
    let releaseHead!: () => void;
    const headGate = new Promise<void>((resolve) => {
      releaseHead = resolve;
    });
    let signalHeadStarted!: () => void;
    const headStarted = new Promise<void>((resolve) => {
      signalHeadStarted = resolve;
    });
    let released = false;
    const headSpy = jest.spyOn(ossFake, 'headObject').mockImplementation(async (input) => {
      signalHeadStarted();
      await headGate;
      return originalHead(input);
    });

    try {
      const server = app.getHttpServer();
      const svgPromise = request(server)
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie)
        .then((res) => res);
      await headStarted;

      const startedAt = Date.now();
      const [loginRes, listRes] = await Promise.all([
        request(server)
          .post('/api/auth/login')
          .send({ username: 'svg_proxy_slow_oss_user', password: 'TestPass1' }),
        request(server).get('/api/files').set('Cookie', cookie),
      ]);
      const elapsedMs = Date.now() - startedAt;
      // 慢 OSS 请求仍被卡在 headObject；登录与列表在此前已独立完成，未被阻塞。
      expect(released).toBe(false);
      expect(loginRes.status).toBe(200);
      expect(listRes.status).toBe(200);
      expect((listRes.body as { items: unknown[] }).items).toHaveLength(1);
      expect(elapsedMs).toBeLessThan(800);

      released = true;
      releaseHead();
      const svgRes = await svgPromise;
      expect(svgRes.status).toBe(200);
      expect(Buffer.from(svgRes.body as Buffer).equals(content)).toBe(true);
    } finally {
      released = true;
      releaseHead();
      headSpy.mockRestore();
    }
  });
});
