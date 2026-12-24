import { createHmac, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, File as PrismaFile, StorageType, UserRole } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { AppConfigService } from '../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import {
  buildOssSignedUrlSessionPolicy,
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

const BUCKET = 'arkiv-stream-oss-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tStreamOssPermanentKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'stream-oss-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.streamOssTempAccessKeyId';
const TEMP_ACCESS_KEY_SECRET = 'stream-oss-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'stream-oss-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.stream-oss-test.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 3600;
const SIGNED_URL_TTL_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T09:00:00.000Z');
const EXPIRES_EPOCH = Math.floor(FIXED_NOW.getTime() / 1000) + SIGNED_URL_TTL_SECONDS;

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

interface SeedFileOptions {
  originalName: string;
  storageType?: StorageType;
  extension?: string;
  category?: FileCategory;
  mimeType?: string;
  storageKey?: string;
}

interface HttpResponseLike {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text?: string;
  body: unknown;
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

function expectedUrlSignature(input: {
  objectKey: string;
  expires: number;
  disposition: string;
  contentType: string;
}): string {
  const subresources = [
    `response-content-disposition=${input.disposition}`,
    `response-content-type=${input.contentType}`,
    `security-token=${TEMP_SECURITY_TOKEN}`,
  ].sort();
  const stringToSign = `GET\n\n\n${input.expires}\n/${BUCKET}/${input.objectKey}?${subresources.join('&')}`;
  return createHmac('sha1', TEMP_ACCESS_KEY_SECRET).update(stringToSign, 'utf8').digest('base64');
}

describe('OSS /content 与 /download 的 302 兼容行为', () => {
  let ossFake: OssFakeClient;
  let stsFake: StsFakeClient;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let signer: OssSignedUrlSigner;
  let currentNow = FIXED_NOW;
  let debugSpy: jest.SpyInstance;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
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
      now: () => currentNow,
      accessKeyId: TEMP_ACCESS_KEY_ID,
      accessKeySecret: TEMP_ACCESS_KEY_SECRET,
      securityToken: TEMP_SECURITY_TOKEN,
    });
    const appConfig = createAppConfig();
    signer = createOssSignedUrlSignerFromConfig(appConfig, stsFake, { now: () => currentNow });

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
    await app.init();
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
    currentNow = FIXED_NOW;
    logEntries.length = 0;
    debugSpy.mockClear();
    infoSpy.mockClear();
    warnSpy.mockClear();
    errorSpy.mockClear();
  });

  async function setupUser(
    username: string,
    role?: UserRole,
  ): Promise<{ userId: bigint; username: string; cookie: string }> {
    const user = await createTestUser(prisma, {
      username,
      ...(role !== undefined ? { role } : {}),
    });
    const cookie = await loginTestUser(app, username, 'TestPass1');
    return { userId: user.id, username: user.username, cookie };
  }

  async function seedFile(options: SeedFileOptions): Promise<PrismaFile> {
    const storageType = options.storageType ?? StorageType.OSS;
    const extension = options.extension ?? 'pdf';
    const safeExtension = /^[a-z0-9]{1,16}$/i.test(extension) ? extension.toLowerCase() : 'bin';
    const storageKey =
      options.storageKey ??
      (storageType === StorageType.OSS
        ? `${UPLOAD_PREFIX}files/${randomUUID()}/${randomUUID()}.${safeExtension}`
        : `files/ab/${randomUUID()}.${safeExtension}`);
    return prisma.file.create({
      data: {
        originalName: options.originalName,
        storageType,
        storageKey,
        extension,
        category: options.category ?? FileCategory.PDF,
        mimeType: options.mimeType ?? 'application/pdf',
        size: BigInt(1234),
        uploaderUsername: 'seed_user',
      },
    });
  }

  async function seedLocalFile(input: {
    originalName: string;
    content: Buffer;
    category: FileCategory;
    extension: string;
    mimeType: string;
  }): Promise<PrismaFile> {
    const temp = await storage.writeTempMerge(randomUUID(), Readable.from([input.content]));
    const storageKey = await storage.commitTempToFinal(temp.storageKey, input.extension);
    return prisma.file.create({
      data: {
        originalName: input.originalName,
        storageType: StorageType.LOCAL,
        storageKey,
        extension: input.extension,
        category: input.category,
        mimeType: input.mimeType,
        size: BigInt(input.content.length),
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

  function expectResponseSanitized(res: HttpResponseLike, forbidden: string[] = []): void {
    const location = getHeader(res, 'location') ?? '';
    const serialized = `${res.text ?? ''} ${JSON.stringify(res.body ?? {})} ${location}`;
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_SECRET,
      ...forbidden,
    ]) {
      expect(serialized).not.toContain(marker);
    }
    const forbiddenKeys: string[] = [];
    collectForbiddenKeys(res.body, 'body', forbiddenKeys);
    expect(forbiddenKeys).toEqual([]);
  }

  function expectRedirectHeaders(res: HttpResponseLike): void {
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  }

  function expectSignedRedirect(
    res: HttpResponseLike,
    expected: {
      objectKey: string;
      disposition: string;
      contentType: string;
      expires?: number;
    },
  ): string {
    const expires = expected.expires ?? EXPIRES_EPOCH;
    expect(res.status).toBe(302);
    const location = getHeader(res, 'location');
    expect(typeof location).toBe('string');
    if (typeof location !== 'string') {
      throw new Error('302 响应缺少 Location 头');
    }
    expect(location).not.toMatch(/[\r\n]/);
    expect(location).toMatch(/^[\x20-\x7e]+$/);
    const url = new URL(location);
    expect(url.protocol).toBe('https:');
    expect(url.origin).toBe(CUSTOM_DOMAIN);
    expect(url.pathname).toBe(`/${expected.objectKey}`);
    expect(url.searchParams.get('OSSAccessKeyId')).toBe(TEMP_ACCESS_KEY_ID);
    expect(url.searchParams.get('OSSAccessKeyId')?.startsWith('STS.')).toBe(true);
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(url.searchParams.get('Expires')).toBe(String(expires));
    expect(url.searchParams.get('response-content-disposition')).toBe(expected.disposition);
    expect(url.searchParams.get('response-content-disposition')).not.toMatch(/[\r\n]/);
    expect(url.searchParams.get('response-content-type')).toBe(expected.contentType);
    expect(url.searchParams.get('Signature')).toBe(
      expectedUrlSignature({
        objectKey: expected.objectKey,
        expires,
        disposition: expected.disposition,
        contentType: expected.contentType,
      }),
    );
    return location;
  }

  function expectStsCallForObject(index: number, objectKey: string): void {
    const call = stsFake.calls[index];
    expect(call).toBeDefined();
    expect(call?.durationSeconds).toBe(STS_DURATION_SECONDS);
    expect(call?.input.roleSessionName).toMatch(/^arkiv-sign-[0-9a-f-]+$/);
    expect(call?.input.policy).toBe(buildOssSignedUrlSessionPolicy(BUCKET, objectKey));
    expect(call?.input.policy).toContain('"Action":["oss:GetObject"]');
    expect(call?.input.policy).not.toContain('PutObject');
  }

  it('未登录 401、非法/不存在 ID 404：不签发签名 URL，不调用 STS/OSS', async () => {
    const file = await seedFile({ originalName: '鉴权 OSS.pdf' });
    const server = app.getHttpServer();
    const fileId = file.id.toString();

    for (const action of ['content', 'download']) {
      const anonymous = await request(server).get(`/api/files/${fileId}/${action}`);
      expect(anonymous.status).toBe(401);
      expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(anonymous.headers['cache-control']).toBe('no-store');
      expect(anonymous.headers.location).toBeUndefined();
    }

    const { cookie } = await setupUser('stream_oss_auth_user');
    const missingPaths = [
      '/api/files/abc/content',
      '/api/files/0/download',
      '/api/files/999999/content',
      '/api/files/999999/download',
    ];
    for (const path of missingPaths) {
      const res = await request(server).get(path).set('Cookie', cookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers.location).toBeUndefined();
      expectResponseSanitized(res, [TEMP_ACCESS_KEY_ID, file.storageKey]);
    }

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expectLogsSanitized([file.storageKey]);
  });

  it('OSS 可内联类型 /content 302 到自定义域名 preview 签名 URL（inline + 正确 MIME，不经过 ECS 文件流）', async () => {
    const { cookie } = await setupUser('stream_oss_inline_user');
    const cases: Array<{
      originalName: string;
      extension: string;
      category: FileCategory;
      mimeType: string;
    }> = [
      {
        originalName: '年度 报告.pdf',
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
      },
      {
        originalName: '图片 01.png',
        extension: 'png',
        category: FileCategory.IMAGE,
        mimeType: 'image/png',
      },
      {
        originalName: '演示视频.mp4',
        extension: 'mp4',
        category: FileCategory.VIDEO,
        mimeType: 'video/mp4',
      },
      {
        originalName: '语音.mp3',
        extension: 'mp3',
        category: FileCategory.AUDIO,
        mimeType: 'audio/mpeg',
      },
    ];
    const locations: string[] = [];
    const fileIds: string[] = [];

    for (const [index, item] of cases.entries()) {
      const file = await seedFile(item);
      fileIds.push(file.id.toString());
      const requestId = `req-stream-oss-inline-${index + 1}`;
      const res = await request(app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie)
        .set('x-request-id', requestId);
      const disposition = buildContentDisposition('inline', item.originalName);
      expect(disposition.startsWith('inline; filename="')).toBe(true);
      expect(disposition).not.toContain('attachment');

      const location = expectSignedRedirect(res, {
        objectKey: file.storageKey,
        disposition,
        contentType: item.mimeType,
      });
      expectRedirectHeaders(res);
      expect(res.headers['x-request-id']).toBe(requestId);
      expect(res.text ?? '').toBe('');
      expectResponseSanitized(res);
      expectStsCallForObject(index, file.storageKey);
      locations.push(location);
    }

    expect(stsFake.calls).toHaveLength(cases.length);
    // 签名 URL 直连 OSS，本任务不触发任何服务端 OSS 对象读取/元数据调用。
    expect(ossFake.calls).toHaveLength(0);

    const logOutput = expectLogsSanitized(locations);
    expect(logOutput).toContain('req-stream-oss-inline-1');
    expect(logOutput).toContain(`"fileId":"${fileIds[0] ?? ''}"`);
    expect(logOutput).toContain('"purpose":"preview"');
    expect(logOutput).toContain('"storageType":"OSS"');
    expect(logOutput).toContain('"outcome":"success"');
  });

  it('OSS 不可内联类型 /content 强制 attachment + application/octet-stream（HTML/Office/压缩包）', async () => {
    const { cookie } = await setupUser('stream_oss_attachment_user');
    const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const cases: Array<{
      originalName: string;
      extension: string;
      category: FileCategory;
      mimeType: string;
    }> = [
      {
        originalName: '网页.html',
        extension: 'html',
        category: FileCategory.OTHER,
        mimeType: 'text/html',
      },
      {
        originalName: '合同.docx',
        extension: 'docx',
        category: FileCategory.WORD,
        mimeType: docxMime,
      },
      {
        originalName: '表格.xlsx',
        extension: 'xlsx',
        category: FileCategory.EXCEL,
        mimeType: xlsxMime,
      },
      {
        originalName: '压缩包.zip',
        extension: 'zip',
        category: FileCategory.OTHER,
        mimeType: 'application/zip',
      },
    ];
    const locations: string[] = [];

    for (const [index, item] of cases.entries()) {
      const file = await seedFile(item);
      const res = await request(app.getHttpServer())
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie);
      const disposition = buildContentDisposition('attachment', item.originalName);
      expect(disposition.startsWith('attachment; filename="')).toBe(true);
      expect(disposition).not.toContain('inline');

      const location = expectSignedRedirect(res, {
        objectKey: file.storageKey,
        disposition,
        contentType: 'application/octet-stream',
      });
      expectRedirectHeaders(res);
      const url = new URL(location);
      expect(url.searchParams.get('response-content-type')).not.toBe(item.mimeType);
      expect(url.searchParams.get('response-content-disposition')).not.toContain('inline');
      expect(res.text ?? '').toBe('');
      expectResponseSanitized(res);
      expectStsCallForObject(index, file.storageKey);
      locations.push(location);
    }

    expect(stsFake.calls).toHaveLength(cases.length);
    expect(ossFake.calls).toHaveLength(0);
    expectLogsSanitized(locations);
  });

  it('OSS /download 302 到 attachment 签名 URL，保留中文/重命名原始文件名（含 SVG），支持 HEAD/Range 重定向', async () => {
    const { cookie } = await setupUser('stream_oss_download_user');
    const cases: Array<{
      originalName: string;
      extension: string;
      category: FileCategory;
      mimeType: string;
    }> = [
      {
        originalName: '年度 报告(终稿).pdf',
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
      },
      {
        originalName: '合同(1).docx',
        extension: 'docx',
        category: FileCategory.WORD,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      {
        originalName: '图标.svg',
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
      },
      {
        originalName: '年度 报告(1)!*.pdf',
        extension: 'pdf',
        category: FileCategory.PDF,
        mimeType: 'application/pdf',
      },
    ];
    const server = app.getHttpServer();
    const locations: string[] = [];
    let expectedStsCalls = 0;

    for (const item of cases) {
      const file = await seedFile(item);
      const res = await request(server)
        .get(`/api/files/${file.id.toString()}/download`)
        .set('Cookie', cookie);
      const disposition = buildContentDisposition('attachment', item.originalName);
      expect(disposition.startsWith('attachment; filename="')).toBe(true);
      expect(disposition).not.toContain('inline');
      expect(disposition).toContain("filename*=UTF-8''");
      expect(decodeURIComponent(disposition.split("UTF-8''")[1] ?? '')).toBe(item.originalName);

      const location = expectSignedRedirect(res, {
        objectKey: file.storageKey,
        disposition,
        contentType: item.mimeType,
      });
      expectRedirectHeaders(res);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(res.headers['content-type']).toBeUndefined();
      const url = new URL(location);
      expect(url.searchParams.get('response-content-disposition')).not.toContain('inline');
      expect(url.searchParams.get('response-content-disposition')).toBe(disposition);
      expect(res.text ?? '').toBe('');
      expectResponseSanitized(res);
      locations.push(location);
      expectedStsCalls += 1;
      expect(stsFake.calls).toHaveLength(expectedStsCalls);
      expectStsCallForObject(expectedStsCalls - 1, file.storageKey);
    }

    const pdfFile = await seedFile({
      originalName: 'HEAD 与 Range 下载.pdf',
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
    });
    const pdfUrl = `/api/files/${pdfFile.id.toString()}/download`;
    const headRes = await request(server).head(pdfUrl).set('Cookie', cookie);
    const headDisposition = buildContentDisposition('attachment', 'HEAD 与 Range 下载.pdf');
    const headLocation = expectSignedRedirect(headRes, {
      objectKey: pdfFile.storageKey,
      disposition: headDisposition,
      contentType: 'application/pdf',
    });
    expectRedirectHeaders(headRes);
    expect(headRes.text ?? '').toBe('');
    locations.push(headLocation);
    expectedStsCalls += 1;
    expect(stsFake.calls).toHaveLength(expectedStsCalls);

    const rangeRes = await request(server)
      .get(pdfUrl)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-9');
    const rangeLocation = expectSignedRedirect(rangeRes, {
      objectKey: pdfFile.storageKey,
      disposition: headDisposition,
      contentType: 'application/pdf',
    });
    expectRedirectHeaders(rangeRes);
    locations.push(rangeLocation);
    expectedStsCalls += 1;
    expect(stsFake.calls).toHaveLength(expectedStsCalls);

    expect(ossFake.calls).toHaveLength(0);
    expectLogsSanitized(locations);
  });

  it('OSS SVG /content 走服务端代理返回安全头（不 302/不签发直链）；/download 仍 302', async () => {
    const { cookie } = await setupUser('stream_oss_svg_user');
    const svgContent = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><text>safe</text></svg>',
    );
    const svgFiles = [
      await seedFile({
        originalName: '图标.svg',
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
      }),
      await seedFile({
        originalName: '大写扩展名.SVG',
        extension: 'SVG',
        category: FileCategory.IMAGE,
        mimeType: 'image/svg+xml',
      }),
      await seedFile({
        originalName: '仅MIME.xml',
        extension: 'xml',
        category: FileCategory.IMAGE,
        mimeType: 'IMAGE/SVG+XML; charset=utf-8',
      }),
      await seedFile({
        originalName: '仅扩展名.png',
        extension: 'svg',
        category: FileCategory.IMAGE,
        mimeType: 'application/octet-stream',
      }),
      await seedFile({
        originalName: '压缩图.svgz',
        extension: 'svgz',
        category: FileCategory.OTHER,
        mimeType: 'image/svg+xml',
      }),
      await seedFile({
        originalName: '文件名识别.svg',
        extension: 'png',
        category: FileCategory.IMAGE,
        mimeType: 'image/png',
      }),
    ];
    const server = app.getHttpServer();
    const storageKeys: string[] = [];

    for (const file of svgFiles) {
      storageKeys.push(file.storageKey);
      ossFake.seedObject({
        objectKey: file.storageKey,
        content: svgContent,
        contentType: 'image/svg+xml',
      });
      const requestId = `req-stream-oss-svg-${file.id.toString()}`;
      const res = await request(server)
        .get(`/api/files/${file.id.toString()}/content`)
        .set('Cookie', cookie)
        .set('x-request-id', requestId);
      expect(res.status).toBe(200);
      expect(res.status).not.toBe(302);
      expect(res.headers.location).toBeUndefined();
      expect(res.headers['content-type']).toBe('image/svg+xml');
      expect(res.headers['content-security-policy']).toBe(
        "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['accept-ranges']).toBe('bytes');
      expect(res.headers['content-length']).toBe(String(svgContent.length));
      expect(res.headers['content-disposition']).toMatch(/^inline; filename="/);
      expect(Buffer.from(res.body as Buffer).equals(svgContent)).toBe(true);
      expect(res.headers['x-request-id']).toBe(requestId);
      expectResponseSanitized(res, [
        file.storageKey,
        CUSTOM_DOMAIN,
        TEMP_ACCESS_KEY_ID,
        TEMP_SECURITY_TOKEN,
        'OSSAccessKeyId=',
        'Signature=',
        'security-token=',
      ]);
      expect(
        ossFake.calls.filter(
          (call) => call.operation === 'headObject' && call.objectKey === file.storageKey,
        ),
      ).toHaveLength(1);
      expect(
        ossFake.calls.filter(
          (call) => call.operation === 'getObject' && call.objectKey === file.storageKey,
        ),
      ).toHaveLength(1);
    }

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(svgFiles.length * 2);
    const proxyLogs = expectLogsSanitized([...storageKeys, CUSTOM_DOMAIN]);
    expect(proxyLogs).toContain('"operation":"proxySvg"');
    expect(proxyLogs).toContain('"storageType":"OSS"');
    expect(proxyLogs).toContain('"outcome":"success"');

    const standardSvg = svgFiles[0];
    if (!standardSvg) throw new Error('缺少标准 SVG 测试数据');
    const download = await request(server)
      .get(`/api/files/${standardSvg.id.toString()}/download`)
      .set('Cookie', cookie);
    const disposition = buildContentDisposition('attachment', '图标.svg');
    expect(disposition.startsWith('attachment; filename="')).toBe(true);
    const downloadLocation = expectSignedRedirect(download, {
      objectKey: standardSvg.storageKey,
      disposition,
      contentType: 'image/svg+xml',
    });
    expectRedirectHeaders(download);
    expect(stsFake.calls).toHaveLength(1);
    expectStsCallForObject(0, standardSvg.storageKey);
    expect(ossFake.calls).toHaveLength(svgFiles.length * 2);
    // 下载签名成功日志允许记录随机 objectKey（需求 7.6），但不得出现签名 URL/凭证。
    expectLogsSanitized([CUSTOM_DOMAIN, downloadLocation]);
  });

  it('STS 失败时 /content 与 /download 返回脱敏 OSS_STS_FAILED，不返回 Location 且日志不含签名 URL/凭证', async () => {
    const { cookie } = await setupUser('stream_oss_sts_fail_user');
    const file = await seedFile({ originalName: 'STS失败.pdf' });
    const markerSignedUrl =
      `${CUSTOM_DOMAIN}/${file.storageKey}?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
      `&Expires=1798099200&Signature=signature-secret-marker&security-token=${TEMP_SECURITY_TOKEN}`;
    const failureError = Object.assign(
      new Error(
        [
          'STS AssumeRole failed',
          `AccessKeyId=${PERMANENT_ACCESS_KEY_ID}`,
          `AccessKeySecret=${PERMANENT_ACCESS_KEY_SECRET}`,
          `SecurityToken=${TEMP_SECURITY_TOKEN}`,
          `security-token=${TEMP_SECURITY_TOKEN}`,
          `Signature=signature-secret-marker`,
          `url=${markerSignedUrl}`,
          `Authorization: OSS ${PERMANENT_ACCESS_KEY_ID}:signature-secret-marker`,
        ].join('\n'),
      ),
      { code: 'AccessDenied', status: 403, requestId: 'sts-stream-redirect-denied-1' },
    );
    const server = app.getHttpServer();
    let stsCalls = 0;

    for (const action of ['content', 'download']) {
      stsFake.failNext(failureError);
      const res = await request(server)
        .get(`/api/files/${file.id.toString()}/${action}`)
        .set('Cookie', cookie)
        .set('x-request-id', `req-stream-oss-sts-fail-${action}`);
      expect(res.status).toBe(502);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers.location).toBeUndefined();
      expect(res.body).toMatchObject({
        code: 'OSS_STS_FAILED',
        details: { ossCode: 'AccessDenied', requestId: 'sts-stream-redirect-denied-1' },
      });
      expectResponseSanitized(res, [
        file.storageKey,
        markerSignedUrl,
        'signature-secret-marker',
        TEMP_ACCESS_KEY_ID,
        TEMP_SECURITY_TOKEN,
        file.originalName,
      ]);
      stsCalls += 1;
      expect(stsFake.calls).toHaveLength(stsCalls);
    }

    expect(ossFake.calls).toHaveLength(0);
    const logOutput = expectLogsSanitized([markerSignedUrl, 'signature-secret-marker']);
    expect(logOutput).toContain('req-stream-oss-sts-fail-content');
    expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
    expect(logOutput).toContain('"purpose":"preview"');
    expect(logOutput).toContain('"purpose":"download"');
    expect(logOutput).toContain('"outcome":"failure"');
    expect(logOutput).toContain('"errorCode":"OSS_STS_FAILED"');
    expect(logOutput).toContain('"ossCode":"AccessDenied"');
    expect(logOutput).toContain('"ossRequestId":"sts-stream-redirect-denied-1"');
  });

  it('非法文件名（含 CRLF）导致签名失败：返回 OSS_SIGN_FAILED，不输出 Location 或注入头，不调用 STS/OSS', async () => {
    const { cookie } = await setupUser('stream_oss_crlf_user');
    const injectedName = 'bad\r\nX-Injected: 1.pdf';
    const file = await seedFile({ originalName: injectedName });
    const server = app.getHttpServer();

    for (const action of ['content', 'download']) {
      const res = await request(server)
        .get(`/api/files/${file.id.toString()}/${action}`)
        .set('Cookie', cookie)
        .set('x-request-id', `req-stream-oss-crlf-${action}`);
      expect(res.status).toBe(500);
      expect(res.headers.location).toBeUndefined();
      expect(res.headers['x-injected']).toBeUndefined();
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({ code: 'OSS_SIGN_FAILED' });
      expect((res.body as { message: string }).message).toMatch(/[\u4e00-\u9fff]/);
      expectResponseSanitized(res, [
        file.storageKey,
        injectedName,
        'X-Injected',
        TEMP_ACCESS_KEY_ID,
      ]);
      expect(JSON.stringify(res.body)).not.toMatch(/[\r\n]/);
    }

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
    expectLogsSanitized([injectedName, 'X-Injected']);
  });

  it('本地文件 /content 与 /download 保持流式响应（Range/HEAD、CSP/nosniff/no-store、中文文件名），不调用 STS/OSS', async () => {
    const { cookie } = await setupUser('stream_local_regression_user');
    const content = Buffer.from('本地文件回归内容-0123456789-年度报告');
    const originalName = '年度 报告(终稿).pdf';
    const file = await seedLocalFile({
      originalName,
      content,
      category: FileCategory.PDF,
      extension: 'pdf',
      mimeType: 'application/pdf',
    });
    const server = app.getHttpServer();
    const encodedName = encodeURIComponent(originalName).replace(
      /[!'()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );

    const inline = await request(server)
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie);
    expect(inline.status).toBe(200);
    expect(inline.headers.location).toBeUndefined();
    expect(inline.headers['content-type']).toContain('application/pdf');
    expect(inline.headers['content-disposition']).toMatch(/^inline; filename="/);
    expect(inline.headers['content-disposition']).toContain(`filename*=UTF-8''${encodedName}`);
    expect(inline.headers['content-security-policy']).toBe(
      "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(inline.headers['x-content-type-options']).toBe('nosniff');
    expect(inline.headers['cache-control']).toBe('private, no-store');
    expect(inline.headers['accept-ranges']).toBe('bytes');
    expect(Buffer.from(inline.body as Buffer).equals(content)).toBe(true);

    const ranged = await request(server)
      .get(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie)
      .set('Range', 'bytes=0-9');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe(`bytes 0-9/${content.length}`);
    expect(ranged.headers['content-disposition']).toMatch(/^inline; filename="/);
    expect(Buffer.from(ranged.body as Buffer).equals(content.subarray(0, 10))).toBe(true);

    const contentHead = await request(server)
      .head(`/api/files/${file.id.toString()}/content`)
      .set('Cookie', cookie);
    expect(contentHead.status).toBe(200);
    expect(contentHead.headers['content-length']).toBe(String(content.length));
    expect(contentHead.headers['content-disposition']).toMatch(/^inline; filename="/);
    expect(contentHead.text ?? '').toBe('');

    const download = await request(server)
      .get(`/api/files/${file.id.toString()}/download`)
      .set('Cookie', cookie);
    expect(download.status).toBe(200);
    expect(download.headers.location).toBeUndefined();
    expect(download.headers['content-type']).toContain('application/pdf');
    expect(download.headers['content-length']).toBe(String(content.length));
    expect(download.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(download.headers['content-disposition']).toContain(`filename*=UTF-8''${encodedName}`);
    expect(Buffer.from(download.body as Buffer).equals(content)).toBe(true);

    const downloadRange = await request(server)
      .get(`/api/files/${file.id.toString()}/download`)
      .set('Cookie', cookie)
      .set('Range', 'bytes=4-8');
    expect(downloadRange.status).toBe(206);
    expect(downloadRange.headers['content-range']).toBe(`bytes 4-8/${content.length}`);
    expect(Buffer.from(downloadRange.body as Buffer).equals(content.subarray(4, 9))).toBe(true);

    const downloadHead = await request(server)
      .head(`/api/files/${file.id.toString()}/download`)
      .set('Cookie', cookie);
    expect(downloadHead.status).toBe(200);
    expect(downloadHead.headers['content-length']).toBe(String(content.length));
    expect(downloadHead.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(downloadHead.text ?? '').toBe('');

    expect(stsFake.calls).toHaveLength(0);
    expect(ossFake.calls).toHaveLength(0);
  });

  it('OSS /download 每次请求重新签发：过期后再次下载得到新 Expires/Signature，中文/重命名文件名一致且无流式附件头/文件体', async () => {
    const { cookie } = await setupUser('stream_oss_download_refresh_user');
    const originalName = '重复 下载 报告(1).pdf';
    const file = await seedFile({
      originalName,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
    });
    const server = app.getHttpServer();
    const downloadUrl = `/api/files/${file.id.toString()}/download`;
    const disposition = buildContentDisposition('attachment', originalName);

    const first = await request(server).get(downloadUrl).set('Cookie', cookie);
    const firstLocation = expectSignedRedirect(first, {
      objectKey: file.storageKey,
      disposition,
      contentType: 'application/pdf',
    });
    expectRedirectHeaders(first);
    // 302 仅返回跳转元数据：不携带流式附件的 Content-Disposition/Content-Type 与文件体
    expect(first.headers['content-disposition']).toBeUndefined();
    expect(first.headers['content-type']).toBeUndefined();
    expect(first.text ?? '').toBe('');
    const firstUrl = new URL(firstLocation);
    expect(
      decodeURIComponent(
        (firstUrl.searchParams.get('response-content-disposition') ?? '').split("UTF-8''")[1] ?? '',
      ),
    ).toBe(originalName);
    expect(firstUrl.searchParams.get('Expires')).toBe(String(EXPIRES_EPOCH));
    expect(stsFake.calls).toHaveLength(1);

    // 模拟签名地址过期后再次点击下载：重新命中 /download 并签发新的签名地址
    currentNow = new Date(FIXED_NOW.getTime() + (SIGNED_URL_TTL_SECONDS + 60) * 1000);
    const nextExpires = Math.floor(currentNow.getTime() / 1000) + SIGNED_URL_TTL_SECONDS;
    const second = await request(server).get(downloadUrl).set('Cookie', cookie);
    const secondLocation = expectSignedRedirect(second, {
      objectKey: file.storageKey,
      disposition,
      contentType: 'application/pdf',
      expires: nextExpires,
    });
    expectRedirectHeaders(second);
    expect(second.headers['content-disposition']).toBeUndefined();
    expect(second.headers['content-type']).toBeUndefined();
    expect(second.text ?? '').toBe('');
    expect(secondLocation).not.toBe(firstLocation);
    expect(nextExpires).toBeGreaterThan(EXPIRES_EPOCH);
    expect(stsFake.calls).toHaveLength(2);
    expectStsCallForObject(1, file.storageKey);
    expect(ossFake.calls).toHaveLength(0);
    expectLogsSanitized([firstLocation, secondLocation]);
  });
});
