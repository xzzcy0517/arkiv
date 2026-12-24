import { createHmac } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { AppConfigService } from '../../config/app-config.service';
import { ValidatedEnv, validateEnvironment } from '../../config/env.validation';
import { AliyunOssClient, type AliyunOssClientOptions } from './aliyun-oss.client';
import {
  isOssNoSuchUploadError,
  isOssObjectNotFoundError,
  isRetryableOssClientError,
  OssClientError,
} from './oss-client.errors';
import type { OssClientLogger, OssResponseHeaders } from './oss-client.types';
import type {
  OssHttpTransport,
  OssTransportBufferedResponse,
  OssTransportRequest,
  OssTransportStreamResponse,
} from './oss-http.transport';
import { escapeXmlText } from './oss-protocol';
import { createOssClientFromConfig } from './oss.module';

const DATABASE_URL = 'mysql://arkiv:local_test_password@localhost:3306/arkiv';
const BUCKET = 'arkiv-files-prod-7k2m';
const EXTERNAL_ENDPOINT = 'https://oss-cn-shenzhen.aliyuncs.com';
const INTERNAL_ENDPOINT = 'https://oss-cn-shenzhen-internal.aliyuncs.com';
const CUSTOM_DOMAIN = 'https://oss.iwujiang.cc';
const ACCESS_KEY_ID = 'LTAI5tMockAccessKeyId0x4f';
const ACCESS_KEY_SECRET = 'mockAccessKeySecretValue1234567890';
const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const FIXED_DATE = new Date(0);
const FIXED_DATE_HEADER = 'Thu, 01 Jan 1970 00:00:00 GMT';

const VALID_OSS_ENV: Record<string, string> = {
  OSS_REGION: 'oss-cn-shenzhen',
  OSS_BUCKET: BUCKET,
  OSS_ENDPOINT: EXTERNAL_ENDPOINT,
  OSS_INTERNAL_ENDPOINT: INTERNAL_ENDPOINT,
  OSS_USE_INTERNAL_ENDPOINT: 'false',
  OSS_CUSTOM_DOMAIN: CUSTOM_DOMAIN,
  OSS_ACCESS_KEY_ID: ACCESS_KEY_ID,
  OSS_ACCESS_KEY_SECRET: ACCESS_KEY_SECRET,
  OSS_ROLE_ARN: ROLE_ARN,
  OSS_UPLOAD_PREFIX: 'dev/',
  OSS_STS_DURATION_SECONDS: '3600',
  OSS_SIGNED_URL_TTL_SECONDS: '3600',
};

function createAppConfig(overrides: Record<string, string> = {}): AppConfigService {
  const env = validateEnvironment({ DATABASE_URL, ...VALID_OSS_ENV, ...overrides });
  const configService = new ConfigService<ValidatedEnv, true>(env);
  return new AppConfigService(configService);
}

function normalizeHeaders(headers: Record<string, string> = {}): OssResponseHeaders {
  const normalized: OssResponseHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    normalized[name.toLowerCase()] = value;
  }
  return normalized;
}

function buffered(
  statusCode: number,
  body: Buffer | string = '',
  headers: Record<string, string> = {},
): OssTransportBufferedResponse {
  return {
    statusCode,
    headers: normalizeHeaders(headers),
    body: typeof body === 'string' ? Buffer.from(body, 'utf8') : body,
  };
}

function streamResponse(
  statusCode: number,
  body: Buffer | string,
  headers: Record<string, string> = {},
): OssTransportStreamResponse & { abort: jest.Mock } {
  const chunk = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  let pushed = false;
  const stream = new Readable({
    read() {
      if (pushed) return;
      pushed = true;
      this.push(chunk);
      this.push(null);
    },
  });
  return {
    statusCode,
    headers: normalizeHeaders(headers),
    stream,
    abort: jest.fn(),
  };
}

type BufferedHandler = (
  request: OssTransportRequest,
) => Promise<OssTransportBufferedResponse> | OssTransportBufferedResponse;
type StreamHandler = (
  request: OssTransportRequest,
) => Promise<OssTransportStreamResponse> | OssTransportStreamResponse;

function createTransport(handlers: { request?: BufferedHandler; openStream?: StreamHandler }): {
  transport: OssHttpTransport;
  requests: OssTransportRequest[];
} {
  const requests: OssTransportRequest[] = [];
  const transport: OssHttpTransport = {
    async request(request) {
      requests.push(request);
      if (!handlers.request) throw new Error('unexpected buffered transport request');
      return handlers.request(request);
    },
    async openStream(request) {
      requests.push(request);
      if (!handlers.openStream) throw new Error('unexpected streaming transport request');
      return handlers.openStream(request);
    },
  };
  return { transport, requests };
}

function headerOf(request: OssTransportRequest, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(request.headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function expectedAuthorization(
  method: string,
  canonicalResource: string,
  dateHeader: string,
  contentType = '',
  contentMd5 = '',
): string {
  const stringToSign = `${method}\n${contentMd5}\n${contentType}\n${dateHeader}\n${canonicalResource}`;
  const signature = createHmac('sha1', ACCESS_KEY_SECRET)
    .update(stringToSign, 'utf8')
    .digest('base64');
  return `OSS ${ACCESS_KEY_ID}:${signature}`;
}

function initiateXml(objectKey: string, uploadId = 'upload-1'): string {
  return `<?xml version="1.0" encoding="UTF-8"?><InitiateMultipartUploadResult><Bucket>${BUCKET}</Bucket><Key>${escapeXmlText(objectKey)}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`;
}

function completeXml(objectKey: string, etag = '"COMPLETE-ETAG"'): string {
  return `<?xml version="1.0" encoding="UTF-8"?><CompleteMultipartUploadResult><Location>https://example.invalid/${objectKey}</Location><Bucket>${BUCKET}</Bucket><Key>${escapeXmlText(objectKey)}</Key><ETag>${escapeXmlText(etag)}</ETag></CompleteMultipartUploadResult>`;
}

function errorXml(code: string, message = 'simulated failure', requestId = 'req-error-1'): string {
  return `<Error><Code>${escapeXmlText(code)}</Code><Message>${escapeXmlText(message)}</Message><RequestId>${escapeXmlText(requestId)}</RequestId></Error>`;
}

function partBlock(partNumber: number, etag: string, size: number): string {
  return `<Part><PartNumber>${partNumber}</PartNumber><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>${escapeXmlText(etag)}</ETag><Size>${size}</Size></Part>`;
}

function listPartsXml(
  parts: Array<{ partNumber: number; etag: string; size: number }>,
  options: { isTruncated: boolean; nextMarker?: number },
): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ListPartsResult>',
    `<Bucket>${BUCKET}</Bucket><Key>dev/a.pdf</Key><UploadId>upload-1</UploadId>`,
    `<PartNumberMarker>0</PartNumberMarker><MaxParts>1000</MaxParts>`,
    `<IsTruncated>${options.isTruncated}</IsTruncated>`,
    options.nextMarker !== undefined
      ? `<NextPartNumberMarker>${options.nextMarker}</NextPartNumberMarker>`
      : '',
    ...parts.map((part) => partBlock(part.partNumber, part.etag, part.size)),
    '</ListPartsResult>',
  ].join('');
}

function uploadBlock(key: string, uploadId: string): string {
  return `<Upload><Key>${escapeXmlText(key)}</Key><UploadId>${escapeXmlText(uploadId)}</UploadId><Initiated>2026-01-01T00:00:00.000Z</Initiated><StorageClass>Standard</StorageClass></Upload>`;
}

function listUploadsXml(options: {
  uploads: Array<{ key: string; uploadId: string }>;
  isTruncated: boolean;
  nextKeyMarker?: string;
  nextUploadIdMarker?: string;
}): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ListMultipartUploadsResult>',
    `<Bucket>${BUCKET}</Bucket><MaxUploads>1000</MaxUploads>`,
    `<IsTruncated>${options.isTruncated}</IsTruncated>`,
    options.nextKeyMarker
      ? `<NextKeyMarker>${escapeXmlText(options.nextKeyMarker)}</NextKeyMarker>`
      : '',
    options.nextUploadIdMarker
      ? `<NextUploadIdMarker>${escapeXmlText(options.nextUploadIdMarker)}</NextUploadIdMarker>`
      : '',
    ...options.uploads.map((upload) => uploadBlock(upload.key, upload.uploadId)),
    '</ListMultipartUploadsResult>',
  ].join('');
}

function headOk(overrides: Record<string, string> = {}): OssTransportBufferedResponse {
  return buffered(200, '', {
    'content-length': '321',
    'content-type': 'application/pdf',
    etag: '"HEAD-ETAG"',
    'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT',
    'x-oss-hash-crc64ecma': '12345678901234567890',
    'x-oss-request-id': 'req-head-1',
    ...overrides,
  });
}

type LogMethod = (fields: Record<string, unknown>, message: string) => void;

function createCapturingLogger(): {
  logger: OssClientLogger;
  debug: jest.Mock<void, Parameters<LogMethod>>;
  info: jest.Mock<void, Parameters<LogMethod>>;
  warn: jest.Mock<void, Parameters<LogMethod>>;
  error: jest.Mock<void, Parameters<LogMethod>>;
} {
  const debug = jest.fn<void, Parameters<LogMethod>>();
  const info = jest.fn<void, Parameters<LogMethod>>();
  const warn = jest.fn<void, Parameters<LogMethod>>();
  const error = jest.fn<void, Parameters<LogMethod>>();
  return { logger: { debug, info, warn, error }, debug, info, warn, error };
}

function createClient(
  transport: OssHttpTransport,
  overrides: Partial<AliyunOssClientOptions> = {},
): AliyunOssClient {
  return new AliyunOssClient({
    bucket: BUCKET,
    endpoint: EXTERNAL_ENDPOINT,
    accessKeyId: ACCESS_KEY_ID,
    accessKeySecret: ACCESS_KEY_SECRET,
    transport,
    now: () => new Date(FIXED_DATE.getTime()),
    sleep: () => Promise.resolve(),
    random: () => 0,
    ...overrides,
  });
}

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString('utf8');
}

describe('AliyunOssClient（服务端 OSS 客户端封装）', () => {
  describe('Endpoint 选择与配置', () => {
    it('默认使用 OSS_ENDPOINT（外网），不使用浏览器自定义域名', async () => {
      const config = createAppConfig();
      const { transport, requests } = createTransport({
        request: () => headOk(),
      });
      const client = createOssClientFromConfig(config, {
        transport,
        now: () => new Date(FIXED_DATE.getTime()),
      });

      const result = await client.headObject({ objectKey: 'dev/a.pdf' });

      expect(requests).toHaveLength(1);
      expect(requests[0].url.hostname).toBe(`${BUCKET}.oss-cn-shenzhen.aliyuncs.com`);
      expect(requests[0].url.hostname).not.toBe(new URL(CUSTOM_DOMAIN).hostname);
      expect(requests[0].url.protocol).toBe('https:');
      expect(result).toMatchObject({
        objectKey: 'dev/a.pdf',
        contentLength: 321,
        contentType: 'application/pdf',
        etag: '"HEAD-ETAG"',
        hashCrc64Ecma: '12345678901234567890',
        requestId: 'req-head-1',
      });
    });

    it('OSS_USE_INTERNAL_ENDPOINT=true 时使用内网 Endpoint', async () => {
      const config = createAppConfig({ OSS_USE_INTERNAL_ENDPOINT: 'true' });
      const { transport, requests } = createTransport({
        request: () => headOk(),
      });
      const client = createOssClientFromConfig(config, {
        transport,
        now: () => new Date(FIXED_DATE.getTime()),
      });

      await client.headObject({ objectKey: 'dev/a.pdf' });

      expect(requests[0].url.hostname).toBe(`${BUCKET}.oss-cn-shenzhen-internal.aliyuncs.com`);
    });

    it('开启内网但缺少内网 Endpoint 时不发请求并抛出 STORAGE_NOT_CONFIGURED', async () => {
      const config = createAppConfig({
        OSS_USE_INTERNAL_ENDPOINT: 'true',
        OSS_INTERNAL_ENDPOINT: '',
      });
      const { transport, requests } = createTransport({
        request: () => headOk(),
      });
      const client = createOssClientFromConfig(config, { transport });

      const error = await client
        .headObject({ objectKey: 'dev/a.pdf' })
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect((error as AppException).getStatus()).toBe(503);
      expect(requests).toHaveLength(0);
    });

    it('本地模式未配置 OSS 时创建客户端不报错，调用操作抛 STORAGE_NOT_CONFIGURED 且无网络请求', async () => {
      const env = validateEnvironment({ DATABASE_URL });
      const config = new AppConfigService(new ConfigService<ValidatedEnv, true>(env));
      const { transport, requests } = createTransport({
        request: () => headOk(),
      });
      const client = createOssClientFromConfig(config, { transport });

      const error = await client
        .initiateMultipartUpload({ objectKey: 'dev/a.pdf', contentType: 'application/pdf' })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({ code: ErrorCode.STORAGE_NOT_CONFIGURED });
      expect((error as AppException).getStatus()).toBe(503);
      expect(requests).toHaveLength(0);
    });
  });

  describe('请求构造与 V1 签名', () => {
    it('initiateMultipartUpload 使用 POST ?uploads、对象 Content-Type 与正确签名', async () => {
      const objectKey = 'dev/files/session-1/report.pdf';
      const { transport, requests } = createTransport({
        request: () =>
          buffered(200, initiateXml(objectKey, 'upload-xyz'), {
            'x-oss-request-id': 'req-init-1',
          }),
      });
      const client = createClient(transport);

      const result = await client.initiateMultipartUpload({
        objectKey,
        contentType: 'application/pdf',
      });

      expect(result).toEqual({
        bucket: BUCKET,
        objectKey,
        uploadId: 'upload-xyz',
        requestId: 'req-init-1',
      });
      expect(requests).toHaveLength(1);
      const request = requests[0];
      expect(request.method).toBe('POST');
      expect(request.url.origin).toBe(`https://${BUCKET}.oss-cn-shenzhen.aliyuncs.com`);
      expect(request.url.pathname).toBe('/dev/files/session-1/report.pdf');
      expect(request.url.search).toBe('?uploads');
      expect(headerOf(request, 'Content-Type')).toBe('application/pdf');
      expect(headerOf(request, 'Content-Length')).toBe('0');
      expect(headerOf(request, 'Date')).toBe(FIXED_DATE_HEADER);
      expect(headerOf(request, 'Authorization')).toBe(
        expectedAuthorization(
          'POST',
          `/${BUCKET}/dev/files/session-1/report.pdf?uploads`,
          FIXED_DATE_HEADER,
          'application/pdf',
        ),
      );
      expect(request.body).toBeUndefined();
    });

    it('putObject 发送二进制内容、Content-Type/Length 与返回头元数据', async () => {
      const { transport, requests } = createTransport({
        request: () =>
          buffered(200, '', {
            etag: '"PUT-ETAG"',
            'x-oss-hash-crc64ecma': '9876543210',
            'x-oss-request-id': 'req-put-1',
          }),
      });
      const client = createClient(transport);

      const result = await client.putObject({
        objectKey: 'dev/probe-1.bin',
        body: Buffer.from('probe-content', 'utf8'),
        contentType: 'application/octet-stream',
      });

      expect(result).toEqual({
        etag: '"PUT-ETAG"',
        hashCrc64Ecma: '9876543210',
        requestId: 'req-put-1',
      });
      const request = requests[0];
      expect(request.method).toBe('PUT');
      expect(request.url.pathname).toBe('/dev/probe-1.bin');
      expect(request.url.search).toBe('');
      expect(headerOf(request, 'Content-Type')).toBe('application/octet-stream');
      expect(headerOf(request, 'Content-Length')).toBe(String('probe-content'.length));
      expect(request.body?.toString('utf8')).toBe('probe-content');
      expect(headerOf(request, 'Authorization')).toBe(
        expectedAuthorization(
          'PUT',
          `/${BUCKET}/dev/probe-1.bin`,
          FIXED_DATE_HEADER,
          'application/octet-stream',
        ),
      );
    });

    it('completeMultipartUpload 按分片升序生成 XML 并携带 uploadId 子资源签名', async () => {
      const objectKey = 'dev/multi.bin';
      const { transport, requests } = createTransport({
        request: () =>
          buffered(200, completeXml(objectKey, '"DONE-ETAG"'), {
            'x-oss-hash-crc64ecma': '555',
            'x-oss-request-id': 'req-complete-1',
          }),
      });
      const client = createClient(transport);

      const result = await client.completeMultipartUpload({
        objectKey,
        uploadId: 'upload+1',
        parts: [
          { partNumber: 2, etag: '"ETAG-2"' },
          { partNumber: 1, etag: '"ETAG-1"' },
        ],
      });

      expect(result).toEqual({
        bucket: BUCKET,
        objectKey,
        etag: '"DONE-ETAG"',
        location: `https://example.invalid/${objectKey}`,
        hashCrc64Ecma: '555',
        requestId: 'req-complete-1',
      });
      const request = requests[0];
      expect(request.method).toBe('POST');
      expect(request.url.searchParams.get('uploadId')).toBe('upload+1');
      expect(headerOf(request, 'Content-Type')).toBe('application/xml');
      expect(headerOf(request, 'Authorization')).toBe(
        expectedAuthorization(
          'POST',
          `/${BUCKET}/${objectKey}?uploadId=upload+1`,
          FIXED_DATE_HEADER,
          'application/xml',
        ),
      );
      const body = request.body?.toString('utf8') ?? '';
      expect(body).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(body.indexOf('<PartNumber>1</PartNumber>')).toBeLessThan(
        body.indexOf('<PartNumber>2</PartNumber>'),
      );
      expect(body).toContain('<ETag>&quot;ETAG-1&quot;</ETag>');
      expect(body).toContain('<ETag>&quot;ETAG-2&quot;</ETag>');
    });

    it('abortMultipartUpload 与 deleteObject 使用 DELETE 且签名子资源正确', async () => {
      const { transport, requests } = createTransport({
        request: (request) => {
          if (request.url.searchParams.has('uploadId')) return buffered(204);
          return buffered(204);
        },
      });
      const client = createClient(transport);

      await client.abortMultipartUpload({ objectKey: 'dev/a.pdf', uploadId: 'upload-1' });
      await client.deleteObject({ objectKey: 'dev/a.pdf' });

      expect(requests).toHaveLength(2);
      expect(requests[0].method).toBe('DELETE');
      expect(requests[0].url.searchParams.get('uploadId')).toBe('upload-1');
      expect(headerOf(requests[0], 'Authorization')).toBe(
        expectedAuthorization(
          'DELETE',
          `/${BUCKET}/dev/a.pdf?uploadId=upload-1`,
          FIXED_DATE_HEADER,
        ),
      );
      expect(requests[1].method).toBe('DELETE');
      expect(requests[1].url.pathname).toBe('/dev/a.pdf');
      expect(requests[1].url.search).toBe('');
      expect(headerOf(requests[1], 'Authorization')).toBe(
        expectedAuthorization('DELETE', `/${BUCKET}/dev/a.pdf`, FIXED_DATE_HEADER),
      );
    });

    it('listMultipartUploads 查询参数完整且签名资源仅为 /bucket/?uploads', async () => {
      const { transport, requests } = createTransport({
        request: () =>
          buffered(
            200,
            listUploadsXml({
              uploads: [
                { key: 'dev/a.pdf', uploadId: 'u1' },
                { key: 'dev/b.pdf', uploadId: 'u2' },
              ],
              isTruncated: true,
              nextKeyMarker: 'dev/b.pdf',
              nextUploadIdMarker: 'u2',
            }),
            { 'x-oss-request-id': 'req-list-mpu' },
          ),
      });
      const client = createClient(transport);

      const result = await client.listMultipartUploads({
        prefix: 'dev/',
        keyMarker: 'dev/prev.pdf',
        uploadIdMarker: 'u0',
        maxUploads: 2,
      });

      expect(result).toEqual({
        uploads: [
          {
            key: 'dev/a.pdf',
            uploadId: 'u1',
            initiated: '2026-01-01T00:00:00.000Z',
          },
          {
            key: 'dev/b.pdf',
            uploadId: 'u2',
            initiated: '2026-01-01T00:00:00.000Z',
          },
        ],
        isTruncated: true,
        nextKeyMarker: 'dev/b.pdf',
        nextUploadIdMarker: 'u2',
        maxUploads: 2,
      });
      const request = requests[0];
      expect(request.method).toBe('GET');
      expect(request.url.pathname).toBe('/');
      expect(request.url.searchParams.has('uploads')).toBe(true);
      expect(request.url.searchParams.get('prefix')).toBe('dev/');
      expect(request.url.searchParams.get('key-marker')).toBe('dev/prev.pdf');
      expect(request.url.searchParams.get('upload-id-marker')).toBe('u0');
      expect(request.url.searchParams.get('max-uploads')).toBe('2');
      // 签名资源只包含子资源 uploads，不包含 prefix/key-marker/max-uploads 等普通查询参数
      expect(headerOf(request, 'Authorization')).toBe(
        expectedAuthorization('GET', `/${BUCKET}/?uploads`, FIXED_DATE_HEADER),
      );
    });

    it('getObject 支持 Range 流式响应并忽略 Range 头签名', async () => {
      const response = streamResponse(206, '0123456789', {
        'content-length': '10',
        'content-range': 'bytes 10-19/100',
        'content-type': 'image/png',
        etag: '"ETAG-IMG"',
        'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT',
        'x-oss-hash-crc64ecma': '777',
        'x-oss-request-id': 'req-get-1',
      });
      const { transport, requests } = createTransport({
        openStream: () => response,
      });
      const client = createClient(transport);

      const result = await client.getObject({
        objectKey: 'dev/image.png',
        range: { start: 10, end: 19 },
      });

      expect(result.statusCode).toBe(206);
      expect(result.contentLength).toBe(10);
      expect(result.contentType).toBe('image/png');
      expect(result.etag).toBe('"ETAG-IMG"');
      expect(result.contentRange).toBe('bytes 10-19/100');
      expect(result.hashCrc64Ecma).toBe('777');
      expect(result.requestId).toBe('req-get-1');
      expect(await readAll(result.stream)).toBe('0123456789');
      expect(response.abort.mock.calls).toHaveLength(0);
      const request = requests[0];
      expect(request.method).toBe('GET');
      expect(headerOf(request, 'Range')).toBe('bytes=10-19');
      expect(headerOf(request, 'Authorization')).toBe(
        expectedAuthorization('GET', `/${BUCKET}/dev/image.png`, FIXED_DATE_HEADER),
      );
    });

    it('getObject 拒绝非法 Range 且不发请求', async () => {
      const { transport, requests } = createTransport({
        openStream: () => streamResponse(200, ''),
      });
      const client = createClient(transport);

      for (const range of [{ start: -1 }, { start: 5, end: 4 }, { start: 1.5 }]) {
        await expect(client.getObject({ objectKey: 'dev/a.pdf', range })).rejects.toMatchObject({
          code: ErrorCode.OSS_UPLOAD_FAILED,
        });
      }
      expect(requests).toHaveLength(0);
    });
  });

  describe('ListParts 分页聚合', () => {
    it('超过 1000 片时按 NextPartNumberMarker 翻页并聚合全部 1001 片', async () => {
      const pageOneParts = Array.from({ length: 1000 }, (_, index) => ({
        partNumber: index + 1,
        etag: `"ETAG-${index + 1}"`,
        size: 1024,
      }));
      const pageTwoParts = [{ partNumber: 1001, etag: '"ETAG-1001"', size: 512 }];
      const { transport, requests } = createTransport({
        request: (request) => {
          const marker = request.url.searchParams.get('part-number-marker');
          if (marker === null) {
            return buffered(
              200,
              listPartsXml(pageOneParts, { isTruncated: true, nextMarker: 1000 }),
            );
          }
          expect(marker).toBe('1000');
          return buffered(200, listPartsXml(pageTwoParts, { isTruncated: false }));
        },
      });
      const client = createClient(transport);

      const result = await client.listParts({ objectKey: 'dev/a.pdf', uploadId: 'upload-1' });

      expect(result.bucket).toBe(BUCKET);
      expect(result.objectKey).toBe('dev/a.pdf');
      expect(result.uploadId).toBe('upload-1');
      expect(result.parts).toHaveLength(1001);
      expect(result.parts[0]).toMatchObject({
        partNumber: 1,
        etag: '"ETAG-1"',
        size: 1024,
        lastModified: '2026-01-01T00:00:00.000Z',
      });
      expect(result.parts[1000]).toMatchObject({
        partNumber: 1001,
        etag: '"ETAG-1001"',
        size: 512,
      });
      expect(requests).toHaveLength(2);
      expect(requests[0].url.searchParams.get('max-parts')).toBe('1000');
      expect(requests[0].url.searchParams.has('part-number-marker')).toBe(false);
      expect(requests[1].url.searchParams.get('max-parts')).toBe('1000');
      expect(requests[1].url.searchParams.get('part-number-marker')).toBe('1000');
      for (const request of requests) {
        expect(headerOf(request, 'Authorization')).toBe(
          expectedAuthorization('GET', `/${BUCKET}/dev/a.pdf?uploadId=upload-1`, FIXED_DATE_HEADER),
        );
      }
    });

    it('分页 Marker 不前进时终止并抛出不可重试的响应格式错误（不无限循环）', async () => {
      const { transport, requests } = createTransport({
        request: (request) => {
          const marker = request.url.searchParams.get('part-number-marker');
          const partNumber = marker === null ? 1 : Number(marker) + 1;
          return buffered(
            200,
            listPartsXml([{ partNumber, etag: `"ETAG-${partNumber}"`, size: 10 }], {
              isTruncated: true,
              nextMarker: 1000,
            }),
          );
        },
      });
      const client = createClient(transport);

      const error = await client
        .listParts({ objectKey: 'dev/a.pdf', uploadId: 'upload-1' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(OssClientError);
      expect(error).toMatchObject({
        operation: 'listParts',
        code: ErrorCode.OSS_UPLOAD_FAILED,
        retryable: false,
      });
      expect(requests).toHaveLength(2);
    });
  });

  describe('错误归一化与幂等语义', () => {
    it('ListParts NoSuchUpload 映射为 OSS_UPLOAD_FAILED 并保留安全分类信息', async () => {
      const { transport, requests } = createTransport({
        request: () =>
          buffered(404, errorXml('NoSuchUpload', 'upload missing', 'req-no-such-1'), {
            'x-oss-request-id': 'req-no-such-1',
          }),
      });
      const client = createClient(transport);

      const error = await client
        .listParts({ objectKey: 'dev/a.pdf', uploadId: 'missing-upload' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(OssClientError);
      expect(error).toMatchObject({
        operation: 'listParts',
        code: ErrorCode.OSS_UPLOAD_FAILED,
        ossCode: 'NoSuchUpload',
        requestId: 'req-no-such-1',
        retryable: false,
      });
      expect((error as AppException).getStatus()).toBe(502);
      expect(isOssNoSuchUploadError(error)).toBe(true);
      expect(isRetryableOssClientError(error)).toBe(false);
      const appError = error as OssClientError;
      expect(appError.message).toMatch(/[\u4e00-\u9fff]/);
      expect(appError.message).toContain('错误码：NoSuchUpload');
      expect(appError.message).toContain('RequestId：req-no-such-1');
      expect(appError.details).toEqual({ ossCode: 'NoSuchUpload', requestId: 'req-no-such-1' });
      expect(requests).toHaveLength(1);
    });

    it('CompleteMultipartUpload NoSuchUpload 映射为 OSS_COMPLETE_FAILED', async () => {
      const { transport } = createTransport({
        request: () => buffered(404, errorXml('NoSuchUpload', 'missing', 'req-complete-404')),
      });
      const client = createClient(transport);

      const error = await client
        .completeMultipartUpload({
          objectKey: 'dev/a.pdf',
          uploadId: 'missing-upload',
          parts: [{ partNumber: 1, etag: '"ETAG-1"' }],
        })
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({
        operation: 'completeMultipartUpload',
        code: ErrorCode.OSS_COMPLETE_FAILED,
        ossCode: 'NoSuchUpload',
        requestId: 'req-complete-404',
      });
      expect((error as AppException).getStatus()).toBe(502);
      expect(isOssNoSuchUploadError(error)).toBe(true);
    });

    it('CompleteMultipartUpload HTTP 200 内嵌错误按 ossCode 判定 retryable 且不自动重试', async () => {
      const cases: Array<{ code: string; retryable: boolean }> = [
        { code: 'NoSuchUpload', retryable: false },
        { code: 'InvalidPart', retryable: false },
        { code: 'AccessDenied', retryable: false },
        { code: 'InternalError', retryable: true },
        { code: 'ServiceUnavailable', retryable: true },
      ];

      for (const scenario of cases) {
        const requestId = `req-complete-embedded-${scenario.code}`;
        const { transport, requests } = createTransport({
          request: () =>
            buffered(200, errorXml(scenario.code, 'embedded complete failure', requestId)),
        });
        const client = createClient(transport);

        const error = await client
          .completeMultipartUpload({
            objectKey: 'dev/a.pdf',
            uploadId: 'upload-1',
            parts: [{ partNumber: 1, etag: '"ETAG-1"' }],
          })
          .catch((caught: unknown) => caught);

        expect({ code: scenario.code, error }).toMatchObject({
          code: scenario.code,
          error: {
            operation: 'completeMultipartUpload',
            code: ErrorCode.OSS_COMPLETE_FAILED,
            ossCode: scenario.code,
            requestId,
            retryable: scenario.retryable,
          },
        });
        expect((error as AppException).getStatus()).toBe(502);
        expect(requests).toHaveLength(1);
      }
    });

    it('HeadObject 404 返回 null；403 AccessDenied 抛归一化错误且不重试', async () => {
      const { transport, requests } = createTransport({
        request: (request) => {
          if (request.url.pathname === '/dev/missing.pdf') {
            return buffered(404, '', {
              'x-oss-ec': 'NoSuchKey',
              'x-oss-request-id': 'req-head-404',
            });
          }
          return buffered(403, errorXml('AccessDenied', 'denied', 'req-head-403'));
        },
      });
      const client = createClient(transport);

      await expect(client.headObject({ objectKey: 'dev/missing.pdf' })).resolves.toBeNull();
      const error = await client
        .headObject({ objectKey: 'dev/denied.pdf' })
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        operation: 'headObject',
        code: ErrorCode.OSS_UPLOAD_FAILED,
        ossCode: 'AccessDenied',
        requestId: 'req-head-403',
        retryable: false,
      });
      expect(requests).toHaveLength(2);
    });

    it('HeadObject 真实 OSS 404/403 无响应体时解析 x-oss-err 头（Base64 XML）', async () => {
      const encodeErr = (code: string, requestId: string): string =>
        Buffer.from(errorXml(code, 'head error', requestId), 'utf8').toString('base64');
      const { transport, requests } = createTransport({
        request: (request) => {
          if (request.url.pathname === '/dev/missing-real.pdf') {
            return buffered(404, '', {
              'x-oss-ec': '0026-00000001',
              'x-oss-err': encodeErr('NoSuchKey', 'req-head-real-404'),
              'x-oss-request-id': 'req-head-real-404',
            });
          }
          return buffered(403, '', {
            'x-oss-ec': '0003-00000002',
            'x-oss-err': encodeErr('AccessDenied', 'req-head-real-403'),
            'x-oss-request-id': 'req-head-real-403',
          });
        },
      });
      const client = createClient(transport);

      await expect(client.headObject({ objectKey: 'dev/missing-real.pdf' })).resolves.toBeNull();
      const error = await client
        .headObject({ objectKey: 'dev/denied-real.pdf' })
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        operation: 'headObject',
        code: ErrorCode.OSS_UPLOAD_FAILED,
        ossCode: 'AccessDenied',
        requestId: 'req-head-real-403',
        retryable: false,
      });
      expect((error as AppException).message).toContain('AccessDenied');
      expect(requests).toHaveLength(2);
    });

    it('DeleteObject/AbortMultipartUpload 对不存在对象/上传任务幂等成功', async () => {
      const { transport, requests } = createTransport({
        request: (request) => {
          if (request.method === 'DELETE' && request.url.searchParams.has('uploadId')) {
            return buffered(404, errorXml('NoSuchUpload', 'missing', 'req-abort-404'));
          }
          return buffered(404, errorXml('NoSuchKey', 'missing', 'req-delete-404'));
        },
      });
      const client = createClient(transport);

      await expect(client.deleteObject({ objectKey: 'dev/missing.pdf' })).resolves.toBeUndefined();
      await expect(
        client.abortMultipartUpload({ objectKey: 'dev/missing.pdf', uploadId: 'missing-upload' }),
      ).resolves.toBeUndefined();
      expect(requests).toHaveLength(2);
    });

    it('GetObject 对象缺失映射为 OSS_OBJECT_NOT_FOUND / 404', async () => {
      const response = streamResponse(404, errorXml('NoSuchKey', 'missing key', 'req-get-404'), {
        'x-oss-request-id': 'req-get-404',
      });
      const { transport, requests } = createTransport({
        openStream: () => response,
      });
      const client = createClient(transport);

      const error = await client
        .getObject({ objectKey: 'dev/missing.pdf' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(OssClientError);
      expect(error).toMatchObject({
        operation: 'getObject',
        code: ErrorCode.OSS_OBJECT_NOT_FOUND,
        ossCode: 'NoSuchKey',
        requestId: 'req-get-404',
        retryable: false,
      });
      expect((error as AppException).getStatus()).toBe(404);
      expect(isOssObjectNotFoundError(error)).toBe(true);
      expect(requests).toHaveLength(1);
    });

    it('底层错误含密钥/签名/Authorization 时错误响应与日志均脱敏', async () => {
      const secrets = [
        ACCESS_KEY_ID,
        ACCESS_KEY_SECRET,
        'mockSignatureValue123',
        'mockAuthorizationValue',
        'CAISmockSecurityToken',
      ];
      const sensitiveMessage = [
        'request failed',
        `AccessKeyId=${ACCESS_KEY_ID}`,
        `AccessKeySecret=${ACCESS_KEY_SECRET}`,
        'Signature=mockSignatureValue123',
        'Authorization: OSS mockAuthorizationValue',
        'SecurityToken=CAISmockSecurityToken',
      ].join('; ');
      const { transport } = createTransport({
        request: () =>
          buffered(403, errorXml('AccessDenied', sensitiveMessage, 'req-safe-1'), {
            'x-oss-request-id': 'req-safe-1',
          }),
      });
      const { logger, error: logError } = createCapturingLogger();
      const client = createClient(transport, { logger });

      const error = await client
        .listParts({ objectKey: 'dev/secret.pdf', uploadId: 'upload-1' })
        .catch((caught: unknown) => caught);

      const appError = error as OssClientError;
      expect(appError).toMatchObject({
        code: ErrorCode.OSS_UPLOAD_FAILED,
        ossCode: 'AccessDenied',
        requestId: 'req-safe-1',
        retryable: false,
      });
      expect(appError.details).toEqual({ ossCode: 'AccessDenied', requestId: 'req-safe-1' });
      const serializedError = JSON.stringify({
        message: appError.message,
        details: appError.details,
      });
      const serializedLog = JSON.stringify(logError.mock.calls);
      for (const secret of secrets) {
        expect(serializedError).not.toContain(secret);
        expect(serializedLog).not.toContain(secret);
      }
      expect(serializedLog).toContain('AccessDenied');
      expect(serializedLog).toContain('req-safe-1');
    });
  });

  describe('超时、有限重试与并发隔离', () => {
    it('可重试的 503 在有限重试内成功，并记录退避重试日志', async () => {
      let calls = 0;
      const { transport, requests } = createTransport({
        request: () => {
          calls += 1;
          if (calls === 1) {
            return buffered(503, errorXml('ServiceUnavailable', 'busy', 'req-503-1'), {
              'x-oss-request-id': 'req-503-1',
            });
          }
          return headOk({ 'x-oss-request-id': 'req-503-retry-ok' });
        },
      });
      const sleep = jest.fn<Promise<void>, [number]>(() => Promise.resolve());
      const { logger, warn, debug } = createCapturingLogger();
      const client = createClient(transport, {
        logger,
        sleep,
        retryBaseDelayMs: 5,
        retryMaxDelayMs: 20,
      });

      const result = await client.headObject({ objectKey: 'dev/retry.pdf' });

      expect(result?.requestId).toBe('req-503-retry-ok');
      expect(requests).toHaveLength(2);
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(sleep).toHaveBeenCalledWith(5);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatchObject({
        operation: 'headObject',
        outcome: 'retry',
        attempt: 1,
        maxAttempts: 3,
        ossCode: 'ServiceUnavailable',
        requestId: 'req-503-1',
        retryDelayMs: 5,
      });
      expect(debug).toHaveBeenCalledWith(
        expect.objectContaining({ operation: 'headObject', outcome: 'success', attempt: 2 }),
        'OSS 请求完成',
      );
    });

    it('不可重试的 403 仅请求一次', async () => {
      const { transport, requests } = createTransport({
        request: () => buffered(403, errorXml('AccessDenied', 'denied', 'req-403-1')),
      });
      const sleep = jest.fn<Promise<void>, [number]>(() => Promise.resolve());
      const client = createClient(transport, { sleep });

      await expect(client.headObject({ objectKey: 'dev/a.pdf' })).rejects.toMatchObject({
        code: ErrorCode.OSS_UPLOAD_FAILED,
        ossCode: 'AccessDenied',
      });
      expect(requests).toHaveLength(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it('请求超时按 maxRetries 有限重试（总尝试 3 次）并返回可重试错误', async () => {
      const { transport, requests } = createTransport({
        request: () => new Promise<OssTransportBufferedResponse>(() => undefined),
      });
      const sleep = jest.fn<Promise<void>, [number]>(() => Promise.resolve());
      const { logger, warn, error } = createCapturingLogger();
      const client = createClient(transport, {
        logger,
        sleep,
        timeoutMs: 15,
        maxRetries: 2,
        retryBaseDelayMs: 1,
        retryMaxDelayMs: 2,
      });

      const caught = await client
        .headObject({ objectKey: 'dev/timeout.pdf' })
        .catch((caughtError: unknown) => caughtError);

      expect(caught).toBeInstanceOf(OssClientError);
      expect(caught).toMatchObject({
        operation: 'headObject',
        code: ErrorCode.OSS_UPLOAD_FAILED,
        retryable: true,
      });
      expect((caught as OssClientError).details).toBeUndefined();
      expect(requests).toHaveLength(3);
      expect(sleep).toHaveBeenCalledTimes(2);
      expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([1, 2]);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0][0]).toMatchObject({
        outcome: 'failure',
        attempt: 3,
        maxAttempts: 3,
        retryable: true,
      });
    });

    it('CompleteMultipartUpload 超时不自动重试（保留 retryable 供调用方 HeadObject 核对）', async () => {
      const { transport, requests } = createTransport({
        request: () => new Promise<OssTransportBufferedResponse>(() => undefined),
      });
      const sleep = jest.fn<Promise<void>, [number]>(() => Promise.resolve());
      const client = createClient(transport, {
        sleep,
        timeoutMs: 10,
        maxRetries: 2,
        retryBaseDelayMs: 1,
        retryMaxDelayMs: 2,
      });

      const caught = await client
        .completeMultipartUpload({
          objectKey: 'dev/a.pdf',
          uploadId: 'upload-1',
          parts: [{ partNumber: 1, etag: '"ETAG-1"' }],
        })
        .catch((caughtError: unknown) => caughtError);

      expect(caught).toMatchObject({
        operation: 'completeMultipartUpload',
        code: ErrorCode.OSS_COMPLETE_FAILED,
        retryable: true,
      });
      expect(requests).toHaveLength(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it('单个慢请求不阻塞其他请求', async () => {
      let releaseSlow!: () => void;
      const slowGate = new Promise<void>((resolve) => {
        releaseSlow = resolve;
      });
      const order: string[] = [];
      const { transport, requests } = createTransport({
        request: async (request) => {
          if (request.url.pathname.includes('slow')) {
            await slowGate;
            order.push('slow');
            return headOk({ 'x-oss-request-id': 'req-slow' });
          }
          order.push('fast');
          return headOk({ 'x-oss-request-id': 'req-fast' });
        },
      });
      const client = createClient(transport, { timeoutMs: 2000 });

      const slowPromise = client.headObject({ objectKey: 'dev/slow.pdf' });
      const fastPromise = client.headObject({ objectKey: 'dev/fast.pdf' });
      const fastResult = await fastPromise;

      expect(fastResult?.requestId).toBe('req-fast');
      expect(order).toEqual(['fast']);
      releaseSlow();
      const slowResult = await slowPromise;
      expect(slowResult?.requestId).toBe('req-slow');
      expect(order).toEqual(['fast', 'slow']);
      expect(requests).toHaveLength(2);
    });

    it('流式请求遇到可重试 503 时重试后返回对象流', async () => {
      let calls = 0;
      const { transport, requests } = createTransport({
        openStream: () => {
          calls += 1;
          if (calls === 1) {
            return streamResponse(503, errorXml('ServiceUnavailable', 'busy', 'req-stream-503'));
          }
          return streamResponse(200, 'hello-stream', {
            'content-length': '12',
            'content-type': 'image/svg+xml',
            'x-oss-request-id': 'req-stream-ok',
          });
        },
      });
      const sleep = jest.fn<Promise<void>, [number]>(() => Promise.resolve());
      const client = createClient(transport, { sleep });

      const result = await client.getObject({ objectKey: 'dev/icon.svg' });

      expect(requests).toHaveLength(2);
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(result.statusCode).toBe(200);
      expect(result.contentType).toBe('image/svg+xml');
      expect(result.requestId).toBe('req-stream-ok');
      expect(await readAll(result.stream)).toBe('hello-stream');
    });

    it('getObject 响应流空闲超时后销毁流、中止底层请求并记录脱敏日志', async () => {
      const source = new Readable({ read() {} });
      const abort = jest.fn();
      const { transport } = createTransport({
        openStream: () => ({
          statusCode: 200,
          headers: normalizeHeaders({
            'content-length': '100',
            'x-oss-request-id': 'req-idle-1',
          }),
          stream: source,
          abort,
        }),
      });
      const { logger, warn } = createCapturingLogger();
      const client = createClient(transport, {
        logger,
        timeoutMs: 1000,
        streamIdleTimeoutMs: 30,
      });

      const result = await client.getObject({ objectKey: 'dev/idle.svg' });
      const errorPromise = new Promise<Error>((resolve) => {
        result.stream.once('error', resolve);
      });
      result.stream.resume();
      const error = await errorPromise;

      expect(error.message).toMatch(/timed out after 30ms/i);
      expect(result.stream.destroyed).toBe(true);
      expect(source.destroyed).toBe(true);
      expect(abort).toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: 'getObject',
          outcome: 'idle_timeout',
          idleTimeoutMs: 30,
          storageType: 'OSS',
        }),
        expect.any(String),
      );
    });

    it('getObject 流被消费方提前销毁时销毁底层流并中止请求', async () => {
      const source = new PassThrough();
      const abort = jest.fn();
      const { transport } = createTransport({
        openStream: () => ({
          statusCode: 200,
          headers: normalizeHeaders({ 'content-length': '100' }),
          stream: source,
          abort,
        }),
      });
      const client = createClient(transport, { timeoutMs: 1000, streamIdleTimeoutMs: 500 });

      const result = await client.getObject({ objectKey: 'dev/early.svg' });
      const dataPromise = new Promise<Buffer>((resolve) => {
        result.stream.once('data', (chunk: Buffer) => resolve(chunk));
      });
      source.write('part-1');
      expect((await dataPromise).toString('utf8')).toBe('part-1');

      const closed = new Promise<void>((resolve) => {
        result.stream.once('close', () => resolve());
      });
      result.stream.destroy();
      await closed;

      expect(source.destroyed).toBe(true);
      expect(abort).toHaveBeenCalled();
    });
  });

  describe('日志脱敏与可观测字段', () => {
    it('日志包含安全操作字段且不含密钥、签名、请求头或请求体', async () => {
      const sensitiveBodyMessage = [
        `AccessKeyId=${ACCESS_KEY_ID}`,
        `AccessKeySecret=${ACCESS_KEY_SECRET}`,
        'Signature=signature-leak-marker',
        'Authorization: OSS authorization-leak-marker',
      ].join(' ');
      let headCalls = 0;
      const { transport } = createTransport({
        request: (request) => {
          if (request.url.pathname.endsWith('/init.pdf')) {
            return buffered(200, initiateXml('dev/init.pdf', 'upload-log-1'));
          }
          if (request.method === 'HEAD') {
            headCalls += 1;
            if (headCalls === 1) {
              return buffered(
                503,
                errorXml('ServiceUnavailable', sensitiveBodyMessage, 'req-log-503'),
              );
            }
            return headOk({ 'x-oss-request-id': 'req-log-head-ok' });
          }
          if (request.url.searchParams.has('uploadId')) {
            return buffered(
              404,
              errorXml('NoSuchUpload', sensitiveBodyMessage, 'req-log-complete'),
            );
          }
          return buffered(500, errorXml('InternalError', sensitiveBodyMessage, 'req-log-500'));
        },
      });
      const { logger, debug, info, warn, error } = createCapturingLogger();
      const client = createClient(transport, {
        logger,
        sleep: () => Promise.resolve(),
        retryBaseDelayMs: 1,
        retryMaxDelayMs: 2,
      });

      await client.initiateMultipartUpload({
        objectKey: 'dev/init.pdf',
        contentType: 'application/pdf',
      });
      await client.headObject({ objectKey: 'dev/retry.pdf' });
      await expect(
        client.completeMultipartUpload({
          objectKey: 'dev/complete.pdf',
          uploadId: 'upload-1',
          parts: [{ partNumber: 1, etag: 'body-etag-leak-marker' }],
        }),
      ).rejects.toBeInstanceOf(OssClientError);

      const allCalls = [
        ...debug.mock.calls,
        ...info.mock.calls,
        ...warn.mock.calls,
        ...error.mock.calls,
      ];
      const serialized = JSON.stringify(allCalls);
      for (const forbidden of [
        ACCESS_KEY_ID,
        ACCESS_KEY_SECRET,
        'signature-leak-marker',
        'authorization-leak-marker',
        'body-etag-leak-marker',
        'Authorization: OSS',
        'authorization-leak-marker',
        'x-oss-security-token',
        'Cookie:',
        'Content-Type:',
        '<CompleteMultipartUpload',
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
      // 敏感值被 0.3 归一化脱敏为占位符，不保留原始请求头/密钥
      expect(serialized).toContain('[REDACTED]');
      // 允许且需要的安全排查字段
      expect(serialized).toContain('"operation":"initiateMultipartUpload"');
      expect(serialized).toContain('"operation":"headObject"');
      expect(serialized).toContain('"outcome":"retry"');
      expect(serialized).toContain('"outcome":"success"');
      expect(serialized).toContain('"objectKey":"dev/retry.pdf"');
      expect(serialized).toContain('"requestId":"req-log-503"');
      expect(serialized).toContain('"durationMs"');
      expect(serialized).toContain('ServiceUnavailable');
      expect(warn).toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });
});
