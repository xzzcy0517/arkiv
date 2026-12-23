import { describe, expect, it, vi } from 'vitest';
import type { UploadCredentialsResponse, UploadInitOssInfo, UploadOssCredentials } from '../types';
import { isAbortError } from './abort';
import {
  buildOssPartRequest,
  buildOssPartStringToSign,
  buildOssPartUrl,
  DEFAULT_OSS_PART_TIMEOUT_MS,
  encodeOssObjectKeyPath,
  isOssAuthError,
  isOssRetryableError,
  isOssUploadError,
  md5HexToBase64,
  normalizeOssCustomDomain,
  normalizeOssEtag,
  OssUploadError,
  uploadOssPart,
  type OssPartData,
  type OssRequestFactory,
  type OssUploadProgressEvent,
  type OssUploadXhr,
  type OssUploadXhrUpload,
} from './oss-part-upload';

/**
 * 测试仅使用假 STS 临时凭证占位值（非真实密钥，也不是永久 AccessKey）；
 * 签名期望向量由独立 Python hmac/hashlib 与 Node crypto 分别计算核对：
 *   secret = "test-temporary-access-key-secret"
 *   StringToSign = 固定 input 下 buildOssPartRequest 返回的 stringToSign
 *   HMAC-SHA1 Base64 = "YjnS9QNhrXyvdLTR6T661Fis7t8="
 */
const TEMP_CREDENTIALS: UploadOssCredentials = {
  accessKeyId: 'STS.testTemporaryAccessKeyId',
  accessKeySecret: 'test-temporary-access-key-secret',
  securityToken: 'test-security-token-value',
  expiration: '2026-12-23T13:34:56.000Z',
};

const FIXED_DATE = new Date('2026-12-23T12:34:56.000Z');
const FIXED_DATE_HEADER = 'Wed, 23 Dec 2026 12:34:56 GMT';
const HELLO_MD5_HEX = '5d41402abc4b2a76b9719d911017c592';
const HELLO_MD5_BASE64 = 'XUFAKrxLKna5cZ2REBfFkg==';
const BUCKET = 'arkiv-files-prod-7k2m';
const CUSTOM_DOMAIN = 'https://oss.iwujiang.cc';
const OBJECT_KEY = 'arkiv/files/session-test/uuid-report.pdf';
const UPLOAD_ID = 'upload+id/with=special';
const EXPECTED_SIGNATURE = 'YjnS9QNhrXyvdLTR6T661Fis7t8=';
const EXPECTED_STRING_TO_SIGN = [
  'PUT',
  HELLO_MD5_BASE64,
  'application/octet-stream',
  FIXED_DATE_HEADER,
  `x-oss-date:${FIXED_DATE_HEADER}`,
  'x-oss-security-token:test-security-token-value',
  `/${BUCKET}/${OBJECT_KEY}?partNumber=2&uploadId=${UPLOAD_ID}`,
].join('\n');

class FakeXhrUpload implements OssUploadXhrUpload {
  onprogress: ((event: OssUploadProgressEvent) => void) | null = null;
}

class FakeXhr implements OssUploadXhr {
  withCredentials = true;
  timeout = -1;
  upload: FakeXhrUpload | null = new FakeXhrUpload();
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = '';

  method: string | null = null;
  url: string | null = null;
  asyncFlag: boolean | null = null;
  headers: Record<string, string> = {};
  headerCalls: Array<[string, string]> = [];
  body: OssPartData | undefined;
  sent = false;
  abortCalls = 0;
  responseHeaders: Record<string, string> = {};

  open(method: string, url: string, asyncFlag = true): void {
    this.method = method;
    this.url = url;
    this.asyncFlag = asyncFlag;
  }

  setRequestHeader(name: string, value: string): void {
    this.headerCalls.push([name, value]);
    this.headers[name.toLowerCase()] = value;
  }

  send(body: OssPartData): void {
    this.sent = true;
    this.body = body;
  }

  abort(): void {
    this.abortCalls += 1;
    this.onabort?.();
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders[name.toLowerCase()] ?? null;
  }

  emitProgress(loaded: number, total: number): void {
    this.upload?.onprogress?.({ loaded, total });
  }

  respond(status: number, body = '', headers: Record<string, string> = {}): void {
    this.status = status;
    this.responseText = body;
    this.responseHeaders = Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
    );
    this.onload?.();
  }

  failNetwork(): void {
    this.onerror?.();
  }

  emitTimeout(): void {
    this.ontimeout?.();
  }

  emitUnexpectedAbort(): void {
    this.onabort?.();
  }
}

function createFactory(): {
  factory: ReturnType<typeof vi.fn<OssRequestFactory>>;
  instances: FakeXhr[];
} {
  const instances: FakeXhr[] = [];
  const factory = vi.fn<OssRequestFactory>(() => {
    const xhr = new FakeXhr();
    instances.push(xhr);
    return xhr;
  });
  return { factory, instances };
}

function baseInput() {
  return {
    bucket: BUCKET,
    customDomain: CUSTOM_DOMAIN,
    objectKey: OBJECT_KEY,
    uploadId: UPLOAD_ID,
    partNumber: 2,
    md5Hex: HELLO_MD5_HEX,
    credentials: TEMP_CREDENTIALS,
    now: () => FIXED_DATE,
  };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('等待 mock XHR 发出请求超时');
}

describe('OSS 分片直传 URL 与请求签名', () => {
  it('按 OSS V1 + x-oss-date + STS 规则生成固定测试向量的签名与请求头', async () => {
    const request = await buildOssPartRequest(baseInput());

    expect(request.method).toBe('PUT');
    expect(request.url).toBe(
      `${CUSTOM_DOMAIN}/${OBJECT_KEY}?partNumber=2&uploadId=upload%2Bid%2Fwith%3Dspecial`,
    );
    expect(request.url).not.toContain('aliyuncs.com');
    expect(request.url).not.toContain('/api');
    expect(request.date).toBe(FIXED_DATE_HEADER);
    expect(request.contentMd5Base64).toBe(HELLO_MD5_BASE64);
    expect(request.stringToSign).toBe(EXPECTED_STRING_TO_SIGN);
    expect(request.signature).toBe(EXPECTED_SIGNATURE);
    expect(request.authorization).toBe(`OSS STS.testTemporaryAccessKeyId:${EXPECTED_SIGNATURE}`);
    expect(request.headers).toEqual({
      Authorization: `OSS STS.testTemporaryAccessKeyId:${EXPECTED_SIGNATURE}`,
      'Content-MD5': HELLO_MD5_BASE64,
      'Content-Type': 'application/octet-stream',
      'x-oss-date': FIXED_DATE_HEADER,
      'x-oss-security-token': 'test-security-token-value',
    });
    expect(request.headers.Date).toBeUndefined();
    expect(request.headers.Cookie).toBeUndefined();

    // 永久密钥不会出现在签名/请求中；测试仅使用 STS 临时凭证占位值
    expect(JSON.stringify(request.headers)).not.toContain(TEMP_CREDENTIALS.accessKeySecret);
    expect(request.stringToSign).not.toContain(TEMP_CREDENTIALS.accessKeySecret);
    expect(request.stringToSign).not.toContain('LTAI');
    expect(request.url).not.toContain('accessKey');
    expect(request.url).not.toContain('securityToken');
  });

  it('直接从 init.oss / 续期响应读取 bucket 字段构建签名（缺失时校验失败）', async () => {
    const initOss: UploadInitOssInfo = {
      uploadId: UPLOAD_ID,
      objectKey: OBJECT_KEY,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      chunkSize: 5,
      totalChunks: 2,
      credentials: TEMP_CREDENTIALS,
    };
    const credentialsResponse: UploadCredentialsResponse = {
      storageType: 'OSS',
      uploadId: UPLOAD_ID,
      objectKey: OBJECT_KEY,
      bucket: BUCKET,
      customDomain: CUSTOM_DOMAIN,
      credentials: TEMP_CREDENTIALS,
      expiresAt: TEMP_CREDENTIALS.expiration,
    };
    for (const source of [initOss, credentialsResponse]) {
      const request = await buildOssPartRequest({
        bucket: source.bucket,
        customDomain: source.customDomain,
        objectKey: source.objectKey,
        uploadId: source.uploadId ?? '',
        partNumber: 1,
        md5Hex: HELLO_MD5_HEX,
        credentials: source.credentials,
        now: () => FIXED_DATE,
      });
      expect(request.stringToSign).toContain(
        `/${BUCKET}/${OBJECT_KEY}?partNumber=1&uploadId=${UPLOAD_ID}`,
      );
    }
    await expect(
      buildOssPartRequest({ ...baseInput(), bucket: undefined as unknown as string }),
    ).rejects.toMatchObject({ category: 'invalid' });
  });

  it('CanonicalizedResource 使用真实 Bucket 名、原始 objectKey 与原始子资源值（含特殊字符）', () => {
    const stringToSign = buildOssPartStringToSign({
      bucket: BUCKET,
      objectKey: 'arkiv/files/目录 1/报告 (终版)+!*.pdf',
      uploadId: UPLOAD_ID,
      partNumber: 7,
      contentMd5Base64: HELLO_MD5_BASE64,
      contentType: 'application/pdf',
      date: FIXED_DATE_HEADER,
      securityToken: 'test-security-token-value',
    });
    expect(stringToSign).toBe(
      [
        'PUT',
        HELLO_MD5_BASE64,
        'application/pdf',
        FIXED_DATE_HEADER,
        `x-oss-date:${FIXED_DATE_HEADER}`,
        'x-oss-security-token:test-security-token-value',
        `/${BUCKET}/arkiv/files/目录 1/报告 (终版)+!*.pdf?partNumber=7&uploadId=${UPLOAD_ID}`,
      ].join('\n'),
    );
  });

  it('请求 URL 对 objectKey 按段做 RFC 3986 编码，签名仍使用未编码原始路径', async () => {
    const objectKey = 'arkiv/files/目录 1/报告 (终版)+!*.pdf';
    const url = buildOssPartUrl({
      customDomain: `${CUSTOM_DOMAIN}/`,
      objectKey,
      uploadId: UPLOAD_ID,
      partNumber: 1,
    });
    expect(url).toBe(
      `${CUSTOM_DOMAIN}/arkiv/files/%E7%9B%AE%E5%BD%95%201/%E6%8A%A5%E5%91%8A%20%28%E7%BB%88%E7%89%88%29%2B%21%2A.pdf` +
        '?partNumber=1&uploadId=upload%2Bid%2Fwith%3Dspecial',
    );
    expect(encodeOssObjectKeyPath(objectKey)).toBe(
      'arkiv/files/%E7%9B%AE%E5%BD%95%201/%E6%8A%A5%E5%91%8A%20%28%E7%BB%88%E7%89%88%29%2B%21%2A.pdf',
    );
    const request = await buildOssPartRequest({ ...baseInput(), objectKey, partNumber: 1 });
    expect(request.stringToSign).toContain(
      `/${BUCKET}/${objectKey}?partNumber=1&uploadId=${UPLOAD_ID}`,
    );
    expect(request.url).toContain('%E6%8A%A5%E5%91%8A%20%28%E7%BB%88%E7%89%88%29');
    expect(request.url.startsWith('https://oss.iwujiang.cc/')).toBe(true);
  });

  it('partNumber 使用 1 起始且与 URL/签名一致（chunkIndex + 1 映射）', async () => {
    const first = await buildOssPartRequest({ ...baseInput(), partNumber: 1 });
    const third = await buildOssPartRequest({ ...baseInput(), partNumber: 3 });
    expect(first.url).toContain('?partNumber=1&uploadId=');
    expect(first.stringToSign).toContain('?partNumber=1&uploadId=');
    expect(third.url).toContain('?partNumber=3&uploadId=');
    expect(third.stringToSign).toContain('?partNumber=3&uploadId=');
  });

  it('Content-MD5 使用 MD5 摘要原始字节的 Base64，而不是 hex 字符串的 Base64', () => {
    expect(md5HexToBase64(HELLO_MD5_HEX)).toBe(HELLO_MD5_BASE64);
    expect(md5HexToBase64(HELLO_MD5_HEX.toUpperCase())).toBe(HELLO_MD5_BASE64);
    expect(md5HexToBase64('d41d8cd98f00b204e9800998ecf8427e')).toBe('1B2M2Y8AsgTpgAmY7PhCfg==');
    expect(() => md5HexToBase64('not-an-md5')).toThrow(OssUploadError);
    expect(() => md5HexToBase64('a'.repeat(31))).toThrow(OssUploadError);
    expect(() => md5HexToBase64(`${'a'.repeat(32)}0`)).toThrow(OssUploadError);
  });

  it('支持覆盖 Content-Type 且其原样参与请求头与签名', async () => {
    const request = await buildOssPartRequest({ ...baseInput(), contentType: 'application/pdf' });
    expect(request.headers['Content-Type']).toBe('application/pdf');
    expect(request.stringToSign.split('\n')[2]).toBe('application/pdf');
    await expect(
      buildOssPartRequest({ ...baseInput(), contentType: '  application/pdf  ' }),
    ).resolves.toMatchObject({
      headers: { 'Content-Type': 'application/pdf' },
    });
  });

  it('自定义域名规范化：允许结尾斜杠，拒绝 HTTP/默认域名/路径/查询参数', () => {
    expect(normalizeOssCustomDomain('https://oss.iwujiang.cc/')).toBe(CUSTOM_DOMAIN);
    expect(() => normalizeOssCustomDomain('http://oss.iwujiang.cc')).toThrow(/HTTPS/);
    expect(() =>
      normalizeOssCustomDomain('https://arkiv-files-prod-7k2m.oss-cn-shenzhen.aliyuncs.com'),
    ).toThrow(/默认域名/);
    expect(() => normalizeOssCustomDomain('https://aliyuncs.com')).toThrow(/默认域名/);
    expect(() => normalizeOssCustomDomain('https://oss.iwujiang.cc/path')).toThrow(/路径/);
    expect(() => normalizeOssCustomDomain('https://oss.iwujiang.cc?x=1')).toThrow(OssUploadError);
  });

  it('拒绝非法入参且不发起任何请求（含非 STS 永久密钥形态）', async () => {
    const { factory, instances } = createFactory();
    const cases: Array<Record<string, unknown>> = [
      { bucket: 'Bad_Bucket' },
      { bucket: '' },
      { bucket: undefined },
      { customDomain: 'http://oss.iwujiang.cc' },
      { customDomain: 'https://bucket.oss-cn-shenzhen.aliyuncs.com' },
      { customDomain: 'https://oss.iwujiang.cc/path' },
      { objectKey: '/leading-slash' },
      { objectKey: 'arkiv/../escape' },
      { objectKey: 'arkiv//double' },
      { objectKey: 'arkiv/file?query' },
      { objectKey: 'arkiv/file#hash' },
      { objectKey: 'arkiv/file\\backslash' },
      { objectKey: 'arkiv/file\u0000name' },
      { uploadId: '' },
      { uploadId: 'bad id' },
      { uploadId: 'bad\nid' },
      { partNumber: 0 },
      { partNumber: 10001 },
      { partNumber: 1.5 },
      { md5Hex: 'zzzz' },
      { contentType: 'application/pdf\r\nX-Injected: 1' },
      { timeoutMs: -1 },
      { timeoutMs: 1.5 },
      {
        credentials: {
          ...TEMP_CREDENTIALS,
          accessKeyId: 'test-non-sts-access-key-id',
        },
      },
      {
        credentials: {
          ...TEMP_CREDENTIALS,
          accessKeySecret: 'secret-with\nnewline',
        },
      },
      {
        credentials: {
          ...TEMP_CREDENTIALS,
          securityToken: 'token\ninjected',
        },
      },
      {
        credentials: {
          ...TEMP_CREDENTIALS,
          expiration: 'not-a-date',
        },
      },
    ];
    for (const override of cases) {
      await expect(
        uploadOssPart({
          ...baseInput(),
          ...(override as Partial<ReturnType<typeof baseInput>>),
          data: new Blob(['hello']),
          requestFactory: factory,
        }),
      ).rejects.toMatchObject({ name: 'OssUploadError', category: 'invalid' });
    }
    expect(instances).toHaveLength(0);
    expect(factory).not.toHaveBeenCalled();
  });
});

describe('uploadOssPart 直传请求、进度、ETag 与中止', () => {
  it('使用自定义域名 PUT 直传，设置正确请求头、关闭 Cookie、上报进度并解析规范化 ETag', async () => {
    const { factory, instances } = createFactory();
    const progress = vi.fn();
    const blob = new Blob(['hello']);
    const promise = uploadOssPart({
      ...baseInput(),
      data: blob,
      onProgress: progress,
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    const xhr = instances[0]!;

    expect(xhr.method).toBe('PUT');
    expect(xhr.asyncFlag).toBe(true);
    expect(xhr.url).toBe(
      `${CUSTOM_DOMAIN}/${OBJECT_KEY}?partNumber=2&uploadId=upload%2Bid%2Fwith%3Dspecial`,
    );
    expect(xhr.url).not.toContain('aliyuncs.com');
    expect(xhr.url).not.toContain('/api');
    expect(xhr.withCredentials).toBe(false);
    expect(xhr.timeout).toBe(DEFAULT_OSS_PART_TIMEOUT_MS);
    expect(xhr.body).toBe(blob);
    expect(xhr.headers.authorization).toBe(
      `OSS STS.testTemporaryAccessKeyId:${EXPECTED_SIGNATURE}`,
    );
    expect(xhr.headers['content-md5']).toBe(HELLO_MD5_BASE64);
    expect(xhr.headers['content-type']).toBe('application/octet-stream');
    expect(xhr.headers['x-oss-date']).toBe(FIXED_DATE_HEADER);
    expect(xhr.headers['x-oss-security-token']).toBe('test-security-token-value');
    expect(xhr.headers.date).toBeUndefined();
    expect(xhr.headers.cookie).toBeUndefined();
    expect(xhr.headerCalls.some(([name]) => name.toLowerCase() === 'authorization')).toBe(true);
    expect(JSON.stringify(xhr.headers)).not.toContain(TEMP_CREDENTIALS.accessKeySecret);

    xhr.emitProgress(2, 5);
    xhr.emitProgress(5, 5);
    expect(progress).toHaveBeenNthCalledWith(1, 2, 5);
    expect(progress).toHaveBeenNthCalledWith(2, 5, 5);

    xhr.respond(200, '', {
      ETag: `"${HELLO_MD5_HEX.toUpperCase()}"`,
      'x-oss-request-id': 'req-success-1',
    });
    await expect(promise).resolves.toEqual({
      etag: HELLO_MD5_HEX,
      httpStatus: 200,
      requestId: 'req-success-1',
    });
    expect(xhr.abortCalls).toBe(0);

    // 成功清理后迟到的进度事件不再上报
    xhr.emitProgress(5, 5);
    expect(progress).toHaveBeenCalledTimes(2);
  });

  it('进度事件 total 为 0 时回退到分片字节数，超时时间可由配置覆盖', async () => {
    const { factory, instances } = createFactory();
    const progress = vi.fn();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      timeoutMs: 4321,
      onProgress: progress,
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    const xhr = instances[0]!;
    expect(xhr.timeout).toBe(4321);
    xhr.emitProgress(3, 0);
    expect(progress).toHaveBeenCalledWith(3, 5);
    xhr.respond(200, '', { ETag: `"${HELLO_MD5_HEX}"` });
    await expect(promise).resolves.toMatchObject({ etag: HELLO_MD5_HEX });
  });

  it('规范化 ETag：去空白/引号并转小写', () => {
    expect(normalizeOssEtag(` "${HELLO_MD5_HEX.toUpperCase()}" `)).toBe(HELLO_MD5_HEX);
    expect(normalizeOssEtag(HELLO_MD5_HEX)).toBe(HELLO_MD5_HEX);
    expect(normalizeOssEtag('"ABC"')).toBe('abc');
  });

  it('2xx 但缺失或非法 ETag 时归类为 protocol 错误且不当作成功', async () => {
    const headerCases: Array<Record<string, string>> = [
      {},
      { ETag: '"not-a-md5-etag"' },
      { ETag: '""' },
    ];
    for (const headers of headerCases) {
      const { factory, instances } = createFactory();
      const promise = uploadOssPart({
        ...baseInput(),
        data: new Blob(['hello']),
        requestFactory: factory,
      });
      await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
      instances[0]!.respond(200, '', headers);
      await expect(promise).rejects.toMatchObject({
        name: 'OssUploadError',
        category: 'protocol',
        httpStatus: 200,
        retryable: false,
      });
    }
  });

  it('2xx 响应无 ETag 时错误不含任何凭证或请求头内容', async () => {
    const { factory, instances } = createFactory();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    instances[0]!.respond(200, '', {});
    let caught: unknown;
    try {
      await promise;
    } catch (error) {
      caught = error;
    }
    expect(isOssUploadError(caught)).toBe(true);
    const serialized = `${String(caught)} ${JSON.stringify(caught)}`;
    expect(serialized).not.toContain(TEMP_CREDENTIALS.accessKeySecret);
    expect(serialized).not.toContain(TEMP_CREDENTIALS.securityToken);
    expect(serialized).not.toContain('Authorization');
    expect(serialized).not.toContain(EXPECTED_SIGNATURE);
  });

  it('signal 已中止时不签名、不创建/发送 XHR，直接以 AbortError 拒绝', async () => {
    const { factory, instances } = createFactory();
    const controller = new AbortController();
    controller.abort();
    let caught: unknown;
    try {
      await uploadOssPart({
        ...baseInput(),
        data: new Blob(['hello']),
        signal: controller.signal,
        requestFactory: factory,
      });
    } catch (error) {
      caught = error;
    }
    expect(isAbortError(caught)).toBe(true);
    expect((caught as Error).name).toBe('AbortError');
    expect(instances).toHaveLength(0);
    expect(factory).not.toHaveBeenCalled();
  });

  it('在途请求中止：调用 xhr.abort 并以 AbortError 拒绝，后续响应被忽略且不误调用 abort', async () => {
    const { factory, instances } = createFactory();
    const controller = new AbortController();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      signal: controller.signal,
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    const xhr = instances[0]!;
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(xhr.abortCalls).toBe(1);
    expect(xhr.onload).toBeNull();
    expect(xhr.onerror).toBeNull();
    expect(xhr.ontimeout).toBeNull();
    expect(xhr.onabort).toBeNull();

    // 迟到的成功/失败事件不会再影响已拒绝的 Promise
    xhr.status = 200;
    xhr.responseHeaders = { etag: `"${HELLO_MD5_HEX}"` };
    expect(() => xhr.respond(200, '', { ETag: `"${HELLO_MD5_HEX}"` })).not.toThrow();
    expect(xhr.abortCalls).toBe(1);
  });

  it('底层意外触发 onabort 时以 AbortError 拒绝', async () => {
    const { factory, instances } = createFactory();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    instances[0]!.emitUnexpectedAbort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('成功后解除 signal 监听：之后 abort 不会再调用底层 xhr.abort', async () => {
    const { factory, instances } = createFactory();
    const controller = new AbortController();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      signal: controller.signal,
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    const xhr = instances[0]!;
    xhr.respond(200, '', { ETag: `"${HELLO_MD5_HEX}"` });
    await expect(promise).resolves.toMatchObject({ etag: HELLO_MD5_HEX });
    controller.abort();
    expect(xhr.abortCalls).toBe(0);
  });
});

describe('uploadOssPart 错误分类（鉴权/OSS 业务/网络/超时）', () => {
  async function runWithResponse(
    status: number,
    body: string,
    headers: Record<string, string> = {},
  ): Promise<unknown> {
    const { factory, instances } = createFactory();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    instances[0]!.respond(status, body, headers);
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error('预期请求失败');
  }

  it('403 SecurityTokenExpired 归类为 auth，可刷新凭证且不重试，错误不泄露响应体/凭证', async () => {
    const secretMarker = 'marker-not-to-leak';
    const body =
      `<Error><Code>SecurityTokenExpired</Code>` +
      `<Message>Authorization: OSS STS.testTemporaryAccessKeyId:${EXPECTED_SIGNATURE} ${secretMarker}</Message>` +
      `<RequestId>rid-403-secret</RequestId></Error>`;
    const error = await runWithResponse(403, body);
    expect(isOssUploadError(error)).toBe(true);
    expect(isOssAuthError(error)).toBe(true);
    expect(isOssRetryableError(error)).toBe(false);
    expect(error).toMatchObject({
      category: 'auth',
      httpStatus: 403,
      ossCode: 'SecurityTokenExpired',
      requestId: 'rid-403-secret',
      retryable: false,
      requiresCredentialRefresh: true,
    });
    expect((error as Error).message).toContain('鉴权失败或临时凭证已过期');
    const serialized = `${String(error)} ${JSON.stringify(error)}`;
    expect(serialized).not.toContain(secretMarker);
    expect(serialized).not.toContain(EXPECTED_SIGNATURE);
    expect(serialized).not.toContain(TEMP_CREDENTIALS.accessKeySecret);
    expect(serialized).not.toContain(TEMP_CREDENTIALS.securityToken);
  });

  it('403 无 XML 错误码仍归类为 auth，并可从响应头读取 requestId', async () => {
    const error = await runWithResponse(403, 'Forbidden', {
      'x-oss-request-id': 'rid-header-403',
    });
    expect(error).toMatchObject({
      category: 'auth',
      httpStatus: 403,
      requestId: 'rid-header-403',
      retryable: false,
      requiresCredentialRefresh: true,
    });
    expect((error as OssUploadError).ossCode).toBeUndefined();
  });

  it('401 归类为 auth；非 403 的鉴权错误码同样归类为 auth', async () => {
    const unauthorized = await runWithResponse(401, '');
    expect(unauthorized).toMatchObject({
      category: 'auth',
      httpStatus: 401,
      requiresCredentialRefresh: true,
      retryable: false,
    });
    const invalidToken = await runWithResponse(
      400,
      '<Error><Code>InvalidSecurityToken.Malformed</Code><RequestId>rid-token</RequestId></Error>',
    );
    expect(invalidToken).toMatchObject({
      category: 'auth',
      httpStatus: 400,
      ossCode: 'InvalidSecurityToken.Malformed',
      requiresCredentialRefresh: true,
      retryable: false,
    });
  });

  it('404 NoSuchUpload 归类为 oss 业务错误且不可重试（不触发凭证刷新）', async () => {
    const error = await runWithResponse(
      404,
      '<Error><Code>NoSuchUpload</Code><Message>The specified upload does not exist.</Message><RequestId>rid-404</RequestId></Error>',
    );
    expect(error).toMatchObject({
      category: 'oss',
      httpStatus: 404,
      ossCode: 'NoSuchUpload',
      requestId: 'rid-404',
      retryable: false,
      requiresCredentialRefresh: false,
    });
    expect((error as Error).message).toContain('OSS 分片上传失败');
    expect((error as Error).message).toContain('NoSuchUpload');
  });

  it('5xx / SlowDown / RequestTimeout 归类为 oss 且可重试；4xx 普通错误不可重试', async () => {
    const internal = await runWithResponse(
      500,
      '<Error><Code>InternalError</Code><RequestId>rid-500</RequestId></Error>',
    );
    expect(internal).toMatchObject({
      category: 'oss',
      httpStatus: 500,
      ossCode: 'InternalError',
      retryable: true,
      requiresCredentialRefresh: false,
    });
    const slowDown = await runWithResponse(503, '<Error><Code>SlowDown</Code></Error>');
    expect(slowDown).toMatchObject({ category: 'oss', httpStatus: 503, retryable: true });
    const timeout = await runWithResponse(400, '<Error><Code>RequestTimeout</Code></Error>');
    expect(timeout).toMatchObject({ category: 'oss', httpStatus: 400, retryable: true });
    const invalidArgument = await runWithResponse(
      400,
      '<Error><Code>InvalidArgument</Code><RequestId>rid-400</RequestId></Error>',
    );
    expect(invalidArgument).toMatchObject({
      category: 'oss',
      httpStatus: 400,
      ossCode: 'InvalidArgument',
      retryable: false,
    });
  });

  it('无 XML 的 4xx 响应仍归类为 oss（无 ossCode），响应 XML 缺 RequestId 时回退响应头', async () => {
    const noXml = await runWithResponse(400, 'Bad Request');
    expect(noXml).toMatchObject({
      category: 'oss',
      httpStatus: 400,
      retryable: false,
      requiresCredentialRefresh: false,
    });
    expect((noXml as OssUploadError).ossCode).toBeUndefined();
    const headerFallback = await runWithResponse(
      400,
      '<Error><Code>InvalidArgument</Code></Error>',
      { 'x-oss-request-id': 'rid-from-header' },
    );
    expect(headerFallback).toMatchObject({ requestId: 'rid-from-header' });
  });

  it('非法/超长 OSS 错误码与响应头不会被写入错误对象', async () => {
    const error = await runWithResponse(
      400,
      `<Error><Code>bad code${'x'.repeat(200)}</Code><RequestId>bad id!</RequestId></Error>`,
      { 'x-oss-request-id': 'bad id!' },
    );
    expect(error).toMatchObject({ category: 'oss', httpStatus: 400 });
    expect((error as OssUploadError).ossCode).toBeUndefined();
    expect((error as OssUploadError).requestId).toBeUndefined();
  });

  it('网络错误归类为 network 且可重试', async () => {
    const { factory, instances } = createFactory();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    instances[0]!.status = 0;
    instances[0]!.failNetwork();
    const caught = await promise.catch((error: unknown) => error);
    expect(caught).toMatchObject({
      name: 'OssUploadError',
      category: 'network',
      httpStatus: 0,
      retryable: true,
      requiresCredentialRefresh: false,
    });
    expect(isOssRetryableError(caught)).toBe(true);
  });

  it('超时归类为 timeout 且可重试', async () => {
    const { factory, instances } = createFactory();
    const promise = uploadOssPart({
      ...baseInput(),
      data: new Blob(['hello']),
      timeoutMs: 50,
      requestFactory: factory,
    });
    await waitUntil(() => instances.length === 1 && instances[0]?.sent === true);
    const xhr = instances[0]!;
    expect(xhr.timeout).toBe(50);
    xhr.emitTimeout();
    await expect(promise).rejects.toMatchObject({
      name: 'OssUploadError',
      category: 'timeout',
      httpStatus: 0,
      retryable: true,
      requiresCredentialRefresh: false,
    });
  });
});
