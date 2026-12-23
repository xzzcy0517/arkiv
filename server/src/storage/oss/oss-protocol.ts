import { createHmac } from 'node:crypto';
import type { OssHttpMethod } from './oss-client.types';

/** 参与 V1 签名的子资源（仅资源标识类，如 uploads / uploadId；列表参数不参与签名）。 */
export interface OssSignedSubresource {
  key: string;
  value?: string;
}

export interface BuildOssSignatureInput {
  method: OssHttpMethod;
  bucket: string;
  /** 不传表示 Bucket 级操作。 */
  objectKey?: string;
  /** 仅传入参与签名的子资源（uploads/uploadId 等）；max-parts 等普通查询参数不要传入。 */
  subresources?: readonly OssSignedSubresource[];
  /** 参与签名的请求头（读取 Content-MD5、Content-Type 与 x-oss-*）。 */
  headers?: Record<string, string>;
  date: Date;
  accessKeyId: string;
  accessKeySecret: string;
}

export interface OssSignatureResult {
  /** RFC 1123 GMT 格式 Date 头值。 */
  date: string;
  stringToSign: string;
  signature: string;
  authorization: string;
}

function getHeaderIgnoreCase(headers: Record<string, string> | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return '';
}

function buildCanonicalizedOssHeaders(headers: Record<string, string> | undefined): string {
  if (!headers) return '';
  return Object.entries(headers)
    .map(([name, value]): [string, string] => [name.toLowerCase(), value.trim()])
    .filter(([name]) => name.startsWith('x-oss-'))
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([name, value]) => `${name}:${value}\n`)
    .join('');
}

/**
 * 构建 OSS V1 CanonicalizedResource：
 * - 对象操作：`/Bucket/ObjectKey`；Bucket 级操作：`/Bucket/`；
 * - 仅资源标识类子资源（如 `uploads`、`uploadId`）按名称升序参与签名；
 * - `max-parts`、`part-number-marker`、`prefix`、`key-marker`、`max-uploads` 等列表查询参数不参与签名。
 */
export function buildCanonicalizedResource(input: {
  bucket: string;
  objectKey?: string;
  subresources?: readonly OssSignedSubresource[];
}): string {
  const base =
    input.objectKey !== undefined ? `/${input.bucket}/${input.objectKey}` : `/${input.bucket}/`;
  const subresources = (input.subresources ?? [])
    .filter((item) => item.key.length > 0)
    .slice()
    .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  if (subresources.length === 0) return base;
  const query = subresources
    .map((item) => (item.value === undefined ? item.key : `${item.key}=${item.value}`))
    .join('&');
  return `${base}?${query}`;
}

/** 按 OSS V1 规则计算 Authorization 头（Authorization: OSS AccessKeyId:Signature）。 */
export function buildOssSignature(input: BuildOssSignatureInput): OssSignatureResult {
  const date = input.date.toUTCString();
  const contentMd5 = getHeaderIgnoreCase(input.headers, 'Content-MD5');
  const contentType = getHeaderIgnoreCase(input.headers, 'Content-Type');
  const canonicalizedOssHeaders = buildCanonicalizedOssHeaders(input.headers);
  const canonicalizedResource = buildCanonicalizedResource({
    bucket: input.bucket,
    ...(input.objectKey !== undefined ? { objectKey: input.objectKey } : {}),
    ...(input.subresources ? { subresources: input.subresources } : {}),
  });
  const stringToSign = `${input.method}\n${contentMd5}\n${contentType}\n${date}\n${canonicalizedOssHeaders}${canonicalizedResource}`;
  const signature = createHmac('sha1', input.accessKeySecret)
    .update(stringToSign, 'utf8')
    .digest('base64');
  return {
    date,
    stringToSign,
    signature,
    authorization: `OSS ${input.accessKeyId}:${signature}`,
  };
}

export interface BuildOssUrlSignatureInput {
  method?: 'GET' | 'HEAD';
  bucket: string;
  objectKey: string;
  /** Unix 时间戳（秒），对应签名 URL 的 Expires 参数。 */
  expires: number;
  /** 参与签名的子资源（如 response-content-disposition/response-content-type），值为未编码原始值。 */
  subresources?: readonly OssSignedSubresource[];
  accessKeySecret: string;
}

export interface OssUrlSignatureResult {
  stringToSign: string;
  signature: string;
}

/**
 * 计算 OSS V1 URL 签名：
 * `Base64(HMAC-SHA1(AccessKeySecret, METHOD\n\n\nExpires\nCanonicalizedResource))`。
 * response-* 等响应覆盖参数属于 SubResource，必须按字典序拼入 CanonicalizedResource（使用原始值）。
 */
export function buildOssUrlSignature(input: BuildOssUrlSignatureInput): OssUrlSignatureResult {
  if (!Number.isSafeInteger(input.expires) || input.expires < 0) {
    throw new RangeError('OSS 签名 URL 过期时间无效');
  }
  const method = input.method ?? 'GET';
  const canonicalizedResource = buildCanonicalizedResource({
    bucket: input.bucket,
    objectKey: input.objectKey,
    ...(input.subresources ? { subresources: input.subresources } : {}),
  });
  const stringToSign = `${method}\n\n\n${input.expires}\n${canonicalizedResource}`;
  const signature = createHmac('sha1', input.accessKeySecret)
    .update(stringToSign, 'utf8')
    .digest('base64');
  return { stringToSign, signature };
}

/** RFC 3986 查询参数编码（空格编码为 %20，额外编码 `!'()*`）。 */
export function encodeOssQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** RFC 3986 风格路径段编码（保留 `/` 分隔符，额外编码 `!'()*`）。 */
export function encodeOssObjectKeyPath(objectKey: string): string {
  return objectKey
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(
        /[!'()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/');
}

export interface OssQueryEntry {
  name: string;
  /** 不传表示无值参数（如 `uploads`）。 */
  value?: string;
}

/** 构建查询串（不含 `?`），使用 encodeURIComponent 对值编码。 */
export function buildOssQuery(entries: readonly OssQueryEntry[]): string {
  return entries
    .map((entry) =>
      entry.value === undefined
        ? encodeURIComponent(entry.name)
        : `${encodeURIComponent(entry.name)}=${encodeURIComponent(entry.value)}`,
    )
    .join('&');
}

export interface BuildOssRequestUrlInput {
  endpoint: string;
  bucket: string;
  /** 不传表示 Bucket 级操作。 */
  objectKey?: string;
  /** 已编码的查询串（不含 `?`）。 */
  query?: string;
}

/**
 * 构建服务端 OSS 请求 URL：虚拟主机风格 `<bucket>.<endpoint-host>`。
 * Endpoint 已在配置层完成内外网选择；浏览器直传/签名 URL 不使用本函数。
 */
export function buildOssRequestUrl(input: BuildOssRequestUrlInput): URL {
  let url: URL;
  try {
    url = new URL(input.endpoint);
  } catch {
    throw new Error('OSS Endpoint 配置无效');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('OSS Endpoint 协议无效');
  }
  const hostname = url.hostname.toLowerCase();
  const bucketPrefix = `${input.bucket.toLowerCase()}.`;
  if (!hostname.startsWith(bucketPrefix)) {
    url.hostname = `${input.bucket}.${url.hostname}`;
  }
  url.pathname =
    input.objectKey !== undefined ? `/${encodeOssObjectKeyPath(input.objectKey)}` : '/';
  url.search = input.query ? `?${input.query}` : '';
  url.hash = '';
  return url;
}

/** 对象键安全校验：非空、不以 `/` 开头、无控制字符/路径穿越、无 `?`/`#`、UTF-8 长度 ≤ 1023。 */
export function isValidOssObjectKey(objectKey: unknown): objectKey is string {
  if (typeof objectKey !== 'string' || objectKey.length === 0) return false;
  if (objectKey.startsWith('/') || objectKey.includes('?') || objectKey.includes('#')) {
    return false;
  }
  for (let index = 0; index < objectKey.length; index += 1) {
    const code = objectKey.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  const segments = objectKey.split('/');
  if (segments.some((segment) => segment === '.' || segment === '..')) return false;
  return Buffer.byteLength(objectKey, 'utf8') <= 1023;
}

/** uploadId 基本校验：非空、无控制字符、长度受限。 */
export function isValidOssUploadId(uploadId: unknown): uploadId is string {
  if (typeof uploadId !== 'string' || uploadId.length === 0 || uploadId.length > 512) {
    return false;
  }
  for (let index = 0; index < uploadId.length; index += 1) {
    const code = uploadId.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

/** 规范化 ETag：去首尾空白、去包裹双引号、转小写（与对账比较规则一致）。 */
export function normalizeOssEtag(etag: string): string {
  return etag.trim().replace(/^"+/, '').replace(/"+$/, '').trim().toLowerCase();
}

/** XML 文本转义（用于 CompleteMultipartUpload 请求体）。 */
export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 解码常见 XML 实体与数字字符引用。 */
export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    switch (entity.toLowerCase()) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const isHex = entity.toLowerCase().startsWith('#x');
        const codePoint = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
          return match;
        }
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return match;
        }
      }
    }
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function xmlElementPattern(tag: string, global: boolean): RegExp {
  const escaped = escapeRegExp(tag);
  return new RegExp(
    `<${escaped}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)<\\/${escaped}\\s*>)`,
    global ? 'g' : '',
  );
}

/** 提取单个 XML 元素内部原始文本；元素不存在返回 undefined，自闭合元素返回空串。 */
export function extractXmlElement(xml: string, tag: string): string | undefined {
  const match = xmlElementPattern(tag, false).exec(xml);
  if (!match) return undefined;
  return match[1] ?? '';
}

/** 提取全部同名 XML 元素内部原始文本（如 `<Part>...</Part>`）。 */
export function extractXmlElements(xml: string, tag: string): string[] {
  const pattern = xmlElementPattern(tag, true);
  const results: string[] = [];
  let match = pattern.exec(xml);
  while (match) {
    results.push(match[1] ?? '');
    match = pattern.exec(xml);
  }
  return results;
}

/** 提取并解码 XML 标量文本（去首尾空白）。 */
export function extractXmlText(xml: string, tag: string): string | undefined {
  const raw = extractXmlElement(xml, tag);
  if (raw === undefined) return undefined;
  return decodeXmlEntities(raw).trim();
}

export interface ParsedOssErrorXml {
  code?: string;
  message?: string;
  requestId?: string;
}

/** 解析 OSS/STS XML 错误体（仅提取安全的 Code/Message/RequestId，不保留原始响应）。 */
export function parseOssErrorXml(xml: string): ParsedOssErrorXml | undefined {
  if (!xml || !/<Error[\s>]/i.test(xml)) return undefined;
  const code = extractXmlText(xml, 'Code');
  const message = extractXmlText(xml, 'Message');
  const requestId = extractXmlText(xml, 'RequestId');
  if (code === undefined && message === undefined && requestId === undefined) return undefined;
  return {
    ...(code ? { code } : {}),
    ...(message ? { message: message.slice(0, 1024) } : {}),
    ...(requestId ? { requestId } : {}),
  };
}
