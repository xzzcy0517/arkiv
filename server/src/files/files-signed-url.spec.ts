import { createHmac, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileCategory, StorageType, UserRole } from '@prisma/client';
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

const BUCKET = 'arkiv-signed-url-test-bucket';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const PERMANENT_ACCESS_KEY_ID = 'LTAI5tSignedUrlPermanentKeyIdMarker';
const PERMANENT_ACCESS_KEY_SECRET = 'signed-url-permanent-secret-marker';
const TEMP_ACCESS_KEY_ID = 'STS.signedUrlTempAccessKeyId';
const TEMP_ACCESS_KEY_SECRET = 'signed-url-temp-secret-marker';
const TEMP_SECURITY_TOKEN = 'signed-url-temp-token+/=marker';
const CUSTOM_DOMAIN = 'https://oss.signed-url-test.example.com';
const UPLOAD_PREFIX = 'dev/';
const STS_DURATION_SECONDS = 3600;
const SIGNED_URL_TTL_SECONDS = 1800;
const FIXED_NOW = new Date('2026-12-24T08:00:00.000Z');
const EXPIRES_EPOCH = Math.floor(FIXED_NOW.getTime() / 1000) + SIGNED_URL_TTL_SECONDS;
const EXPECTED_EXPIRES_AT = new Date(EXPIRES_EPOCH * 1000).toISOString();
const SVG_PROXY_REASON = 'svg_preview_requires_proxy';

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

const SUCCESS_BODY_KEYS = ['expiresAt', 'storageType', 'url'];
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

interface SignedUrlBody {
  url: string;
  expiresAt: string;
  storageType: string;
}

interface SeedFileOptions {
  originalName: string;
  storageType?: StorageType;
  extension?: string;
  category?: FileCategory;
  mimeType?: string;
  storageKey?: string;
  uploaderId?: bigint | null;
  uploaderUsername?: string;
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

describe('GET /api/files/:id/signed-url', () => {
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

  async function seedFile(options: SeedFileOptions) {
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
        uploaderId: options.uploaderId ?? null,
        uploaderUsername: options.uploaderUsername ?? 'seed_user',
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
    return output;
  }

  function expectNoInternalLeak(body: unknown): void {
    const serialized = JSON.stringify(body);
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_SECRET,
      BUCKET,
    ]) {
      expect(serialized).not.toContain(marker);
    }
    const forbidden: string[] = [];
    collectForbiddenKeys(body, 'body', forbidden);
    expect(forbidden).toEqual([]);
  }

  function expectSignedUrlBody(rawBody: unknown): SignedUrlBody {
    expect(typeof rawBody).toBe('object');
    expect(rawBody).not.toBeNull();
    const body = rawBody as SignedUrlBody;
    expect(Object.keys(body).sort()).toEqual(SUCCESS_BODY_KEYS);
    expect(body.storageType).toBe('OSS');
    expect(typeof body.url).toBe('string');
    expect(body.url.length).toBeGreaterThan(0);
    expect(body.expiresAt).toBe(EXPECTED_EXPIRES_AT);
    expectNoInternalLeak(body);
    return body;
  }

  function expectSignedUrlParams(
    body: SignedUrlBody,
    expected: {
      objectKey: string;
      disposition: string;
      contentType: string;
    },
  ): URL {
    const url = new URL(body.url);
    expect(url.protocol).toBe('https:');
    expect(url.origin).toBe(CUSTOM_DOMAIN);
    expect(url.pathname).toBe(`/${expected.objectKey}`);
    expect(url.searchParams.get('OSSAccessKeyId')).toBe(TEMP_ACCESS_KEY_ID);
    expect(url.searchParams.get('OSSAccessKeyId')?.startsWith('STS.')).toBe(true);
    expect(url.searchParams.get('OSSAccessKeyId')).not.toBe(PERMANENT_ACCESS_KEY_ID);
    expect(url.searchParams.get('security-token')).toBe(TEMP_SECURITY_TOKEN);
    expect(url.searchParams.get('Expires')).toBe(String(EXPIRES_EPOCH));
    expect(url.searchParams.get('response-content-disposition')).toBe(expected.disposition);
    expect(url.searchParams.get('response-content-disposition')).not.toMatch(/[\r\n]/);
    expect(url.searchParams.get('response-content-type')).toBe(expected.contentType);
    expect(url.searchParams.get('Signature')).toBe(
      expectedUrlSignature({
        objectKey: expected.objectKey,
        expires: EXPIRES_EPOCH,
        disposition: expected.disposition,
        contentType: expected.contentType,
      }),
    );
    return url;
  }

  it('未登录 401、非法/不存在 ID 404，且均不调用 STS', async () => {
    const file = await seedFile({ originalName: '鉴权测试.pdf' });
    const server = app.getHttpServer();
    const signedUrlPath = `/api/files/${file.id.toString()}/signed-url`;

    const anonymous = await request(server).get(`${signedUrlPath}?purpose=preview`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(anonymous.headers['cache-control']).toBe('no-store');

    const anonymousMissingPurpose = await request(server).get(signedUrlPath);
    expect(anonymousMissingPurpose.status).toBe(401);
    expect(anonymousMissingPurpose.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const { cookie } = await setupUser('signed_url_auth_user');
    for (const path of [
      '/api/files/abc/signed-url?purpose=preview',
      '/api/files/0/signed-url?purpose=preview',
      '/api/files/999999/signed-url?purpose=download',
    ]) {
      const res = await request(server).get(path).set('Cookie', cookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
      expect(res.headers['cache-control']).toBe('no-store');
      expectNoInternalLeak(res.body);
    }
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized();
  });

  it('OSS preview：任意已登录管理员可访问，返回结构/签名 URL/inline/no-store，日志脱敏', async () => {
    const owner = await setupUser('signed_url_owner', UserRole.SUPER_ADMIN);
    const reader = await setupUser('signed_url_reader', UserRole.SUB_ADMIN);
    const originalName = '季度 报告(最终版).pdf';
    const file = await seedFile({
      originalName,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
      uploaderId: owner.userId,
      uploaderUsername: owner.username,
    });
    const server = app.getHttpServer();

    const res = await request(server)
      .get(`/api/files/${file.id.toString()}/signed-url?purpose=preview`)
      .set('Cookie', reader.cookie)
      .set('x-request-id', 'req-signed-preview-1');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBe('req-signed-preview-1');
    const body = expectSignedUrlBody(res.body);
    const disposition = buildContentDisposition('inline', originalName);
    expect(disposition.startsWith('inline; filename="')).toBe(true);
    expect(disposition).not.toContain('attachment');
    const url = expectSignedUrlParams(body, {
      objectKey: file.storageKey,
      disposition,
      contentType: 'application/pdf',
    });
    expect(url.searchParams.get('response-content-disposition')).toContain(
      "filename*=UTF-8''%E5%AD%A3%E5%BA%A6%20%E6%8A%A5%E5%91%8A%28%E6%9C%80%E7%BB%88%E7%89%88%29.pdf",
    );

    expect(stsFake.calls).toHaveLength(1);
    const stsCall = stsFake.calls[0];
    expect(stsCall?.durationSeconds).toBe(STS_DURATION_SECONDS);
    expect(stsCall?.input.roleSessionName).toMatch(/^arkiv-sign-[0-9a-f-]+$/);
    expect(stsCall?.input.policy).toBe(buildOssSignedUrlSessionPolicy(BUCKET, file.storageKey));
    expect(stsCall?.input.policy).toContain('"Action":["oss:GetObject"]');
    expect(stsCall?.input.policy).not.toContain('PutObject');

    const logOutput = expectLogsSanitized([body.url]);
    expect(logOutput).toContain('req-signed-preview-1');
    expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
    expect(logOutput).toContain('"purpose":"preview"');
    expect(logOutput).toContain('"storageType":"OSS"');
    expect(logOutput).toContain('"outcome":"success"');

    // 路由声明顺序不影响既有详情/内容路由。
    const detail = await request(server)
      .get(`/api/files/${file.id.toString()}`)
      .set('Cookie', reader.cookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ id: file.id.toString(), storageType: 'OSS' });
  });

  it('OSS download：attachment + 中文/重命名文件名 RFC 5987、正确 Content-Type、no-store', async () => {
    const { cookie } = await setupUser('signed_url_download_user');
    const originalName = '年度 报告(1).pdf';
    const file = await seedFile({
      originalName,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
    });

    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/signed-url?purpose=download`)
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = expectSignedUrlBody(res.body);
    const disposition = buildContentDisposition('attachment', originalName);
    expect(disposition.startsWith('attachment; filename="')).toBe(true);
    expect(disposition).toContain(
      "filename*=UTF-8''%E5%B9%B4%E5%BA%A6%20%E6%8A%A5%E5%91%8A%281%29.pdf",
    );
    expect(disposition).not.toMatch(/[\r\n]/);
    const url = expectSignedUrlParams(body, {
      objectKey: file.storageKey,
      disposition,
      contentType: 'application/pdf',
    });
    expect(url.searchParams.get('response-content-disposition')).not.toContain('inline');
    expect(decodeURIComponent(disposition.split("UTF-8''")[1] ?? '')).toBe(originalName);

    expect(stsFake.calls).toHaveLength(1);
    expectLogsSanitized([body.url]);
  });

  it('本地文件调用 preview/download 返回 STORAGE_TYPE_MISMATCH（含本地 SVG 优先判定），不调用 STS 且不泄露路径', async () => {
    const { cookie } = await setupUser('signed_url_local_user');
    const localPdf = await seedFile({
      originalName: '本地文件.pdf',
      storageType: StorageType.LOCAL,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
    });
    const localSvg = await seedFile({
      originalName: '本地图标.svg',
      storageType: StorageType.LOCAL,
      extension: 'svg',
      category: FileCategory.IMAGE,
      mimeType: 'image/svg+xml',
    });
    const server = app.getHttpServer();

    for (const purpose of ['preview', 'download']) {
      for (const file of [localPdf, localSvg]) {
        const res = await request(server)
          .get(`/api/files/${file.id.toString()}/signed-url?purpose=${purpose}`)
          .set('Cookie', cookie);
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({ code: 'STORAGE_TYPE_MISMATCH' });
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).not.toHaveProperty('url');
        expect(JSON.stringify(res.body)).not.toContain(file.storageKey);
        expect(JSON.stringify(res.body)).not.toContain('files/ab/');
        expectNoInternalLeak(res.body);
      }
    }
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized([localPdf.storageKey, localSvg.storageKey]);
  });

  it('purpose 缺省或非法返回 400 中文校验错误，不调用 STS', async () => {
    const { cookie } = await setupUser('signed_url_purpose_user');
    const file = await seedFile({ originalName: 'purpose测试.pdf' });
    const base = `/api/files/${file.id.toString()}/signed-url`;
    const server = app.getHttpServer();

    const cases = [
      `${base}`,
      `${base}?purpose=inline`,
      `${base}?purpose=PREVIEW`,
      `${base}?purpose=`,
      `${base}?purpose=preview&purpose=download`,
    ];
    for (const url of cases) {
      const res = await request(server).get(url).set('Cookie', cookie);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: '请求参数校验失败',
      });
      expect(res.headers['cache-control']).toBe('no-store');
      const details = (res.body as { details?: Array<{ field: string; message: string }> }).details;
      expect(Array.isArray(details)).toBe(true);
      const issue = details?.find((item) => item.field === 'purpose');
      expect(issue).toBeDefined();
      expect(issue?.message).toContain('preview');
      expect(issue?.message).toContain('download');
      expect(issue?.message).toMatch(/[\u4e00-\u9fff]/);
      expectNoInternalLeak(res.body);
    }

    const unknownQuery = await request(server)
      .get(`${base}?purpose=preview&extra=1`)
      .set('Cookie', cookie);
    expect(unknownQuery.status).toBe(400);
    expect(unknownQuery.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(JSON.stringify(unknownQuery.body)).toMatch(/[\u4e00-\u9fff]/);

    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized();
  });

  it('SVG preview 拒绝直连并引导 /content 代理；download 仍签发附件 URL；识别大小写/扩展名/MIME 变体', async () => {
    const { cookie } = await setupUser('signed_url_svg_user');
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

    for (const file of svgFiles) {
      const res = await request(server)
        .get(`/api/files/${file.id.toString()}/signed-url?purpose=preview`)
        .set('Cookie', cookie);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'CONFLICT',
        details: { reason: SVG_PROXY_REASON, field: 'purpose' },
      });
      expect((res.body as { message: string }).message).toContain('SVG');
      expect((res.body as { message: string }).message).toContain('/api/files/:id/content');
      expect((res.body as { message: string }).message).toMatch(/[\u4e00-\u9fff]/);
      expect(res.body).not.toHaveProperty('url');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(res.body)).not.toContain(file.storageKey);
      expectNoInternalLeak(res.body);
    }
    expect(stsFake.calls).toHaveLength(0);
    expectLogsSanitized(svgFiles.map((file) => file.storageKey));

    const standardSvg = svgFiles[0];
    if (!standardSvg) throw new Error('缺少标准 SVG 测试数据');
    const download = await request(server)
      .get(`/api/files/${standardSvg.id.toString()}/signed-url?purpose=download`)
      .set('Cookie', cookie);
    expect(download.status).toBe(200);
    expect(download.headers['cache-control']).toBe('no-store');
    const body = expectSignedUrlBody(download.body);
    const disposition = buildContentDisposition('attachment', '图标.svg');
    expect(disposition.startsWith('attachment; filename="')).toBe(true);
    expectSignedUrlParams(body, {
      objectKey: standardSvg.storageKey,
      disposition,
      contentType: 'image/svg+xml',
    });
    expect(stsFake.calls).toHaveLength(1);
    expectLogsSanitized([body.url]);
  });

  it('无法内联预览的 OSS 类型（HTML/DOCX）preview 强制 attachment + octet-stream', async () => {
    const { cookie } = await setupUser('signed_url_non_inline_user');
    const cases = [
      {
        file: await seedFile({
          originalName: '网页.html',
          extension: 'html',
          category: FileCategory.OTHER,
          mimeType: 'text/html',
        }),
        mimeType: 'text/html',
      },
      {
        file: await seedFile({
          originalName: '合同.docx',
          extension: 'docx',
          category: FileCategory.WORD,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    ];
    const server = app.getHttpServer();

    for (const item of cases) {
      const res = await request(server)
        .get(`/api/files/${item.file.id.toString()}/signed-url?purpose=preview`)
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const body = expectSignedUrlBody(res.body);
      const disposition = buildContentDisposition('attachment', item.file.originalName);
      expect(disposition.startsWith('attachment; filename="')).toBe(true);
      expect(disposition).not.toContain('inline');
      const url = expectSignedUrlParams(body, {
        objectKey: item.file.storageKey,
        disposition,
        contentType: 'application/octet-stream',
      });
      expect(url.searchParams.get('response-content-type')).not.toBe(item.mimeType);
    }
    expect(stsFake.calls).toHaveLength(2);
    expectLogsSanitized();
  });

  it('STS 失败映射 OSS_STS_FAILED 并脱敏：响应与日志不含凭证、签名 URL 或内部字段', async () => {
    const { cookie } = await setupUser('signed_url_sts_fail_user');
    const file = await seedFile({ originalName: 'STS失败.pdf' });
    const markerSignedUrl =
      `${CUSTOM_DOMAIN}/${file.storageKey}?OSSAccessKeyId=${TEMP_ACCESS_KEY_ID}` +
      `&Expires=1798099200&Signature=signature-secret-marker&security-token=${TEMP_SECURITY_TOKEN}`;
    stsFake.failNext(
      Object.assign(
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
        { code: 'AccessDenied', status: 403, requestId: 'sts-signed-url-denied-1' },
      ),
    );

    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/signed-url?purpose=preview`)
      .set('Cookie', cookie)
      .set('x-request-id', 'req-signed-sts-fail-1');
    expect(res.status).toBe(502);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      code: 'OSS_STS_FAILED',
      details: { ossCode: 'AccessDenied', requestId: 'sts-signed-url-denied-1' },
    });
    const serialized = JSON.stringify(res.body);
    for (const marker of [
      PERMANENT_ACCESS_KEY_ID,
      PERMANENT_ACCESS_KEY_SECRET,
      TEMP_ACCESS_KEY_SECRET,
      TEMP_SECURITY_TOKEN,
      'signature-secret-marker',
      markerSignedUrl,
      file.storageKey,
    ]) {
      expect(serialized).not.toContain(marker);
    }
    expect(serialized).not.toContain('Authorization');
    expect(res.body).not.toHaveProperty('url');
    expectNoInternalLeak(res.body);
    expect(stsFake.calls).toHaveLength(1);

    // 结构化日志允许记录随机对象键（见 0.6/7 章节），但不得记录签名 URL/查询参数/凭证。
    const logOutput = expectLogsSanitized([markerSignedUrl]);
    expect(logOutput).toContain(file.storageKey);
    expect(logOutput).toContain('req-signed-sts-fail-1');
    expect(logOutput).toContain(`"fileId":"${file.id.toString()}"`);
    expect(logOutput).toContain('"purpose":"preview"');
    expect(logOutput).toContain('"outcome":"failure"');
    expect(logOutput).toContain('"errorCode":"OSS_STS_FAILED"');
    expect(logOutput).toContain('"ossCode":"AccessDenied"');
    expect(logOutput).toContain('"ossRequestId":"sts-signed-url-denied-1"');
  });

  it('对象键非法等签名输入错误映射 OSS_SIGN_FAILED 且不泄露原始键/不调用 STS', async () => {
    const { cookie } = await setupUser('signed_url_bad_key_user');
    const badStorageKey = '../secret-object-marker.pdf';
    const file = await seedFile({
      originalName: '异常对象键.pdf',
      storageKey: badStorageKey,
      extension: 'pdf',
      category: FileCategory.PDF,
      mimeType: 'application/pdf',
    });

    const res = await request(app.getHttpServer())
      .get(`/api/files/${file.id.toString()}/signed-url?purpose=download`)
      .set('Cookie', cookie)
      .set('x-request-id', 'req-signed-bad-key-1');
    expect(res.status).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ code: 'OSS_SIGN_FAILED' });
    expect((res.body as { message: string }).message).toMatch(/[\u4e00-\u9fff]/);
    expect(JSON.stringify(res.body)).not.toContain('secret-object-marker');
    expect(JSON.stringify(res.body)).not.toContain(badStorageKey);
    expectNoInternalLeak(res.body);
    expect(stsFake.calls).toHaveLength(0);

    const logOutput = expectLogsSanitized([badStorageKey, 'secret-object-marker']);
    expect(logOutput).toContain('req-signed-bad-key-1');
    expect(logOutput).toContain('"outcome":"failure"');
    expect(logOutput).toContain('"errorCode":"OSS_SIGN_FAILED"');
  });
});
