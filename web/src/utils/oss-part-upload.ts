import type { UploadOssCredentials } from '../types';
import { createAbortError } from './abort';

/**
 * 浏览器使用 STS 临时凭证直传 OSS 分片（UploadPart）的请求模块。
 *
 * 签名遵循阿里云 OSS V1 Header 签名规则（Authorization: OSS <AccessKeyId>:<Signature>）：
 * 参考官方文档「在 Header 中包含 V1 签名」：https://help.aliyun.com/zh/oss/include-signatures-in-the-authorization-header
 * - StringToSign = PUT\nContent-MD5\nContent-Type\nDate\nCanonicalizedOSSHeaders + CanonicalizedResource；
 * - 浏览器禁止脚本设置 `Date` 请求头，因此使用 OSS 支持的 `x-oss-date`（与 `Date` 等价且优先），
 *   它同时作为 StringToSign 的 Date 行，并作为 `x-oss-*` 头进入 CanonicalizedOSSHeaders；
 * - STS 临时凭证的 `x-oss-security-token` 同样以 `x-oss-*` 头参与签名；
 * - CanonicalizedResource 必须以真实 Bucket 名开头：`/<bucket>/<objectKey>?partNumber=..&uploadId=..`，
 *   即使请求 Host 是自定义域名（CNAME）也必须包含 Bucket 名（已按官方文档与真实 OSS 校验）；
 * - 签名/请求 URL 中的 objectKey 保留原始路径（不 URL 编码），发送请求的 URL 路径按段编码；
 * - 请求直接发往 HTTPS 自定义域名，不经过 `/api` 或 Nginx，不使用 XHR Cookie（withCredentials=false），
 *   也不使用 Bucket 默认 `*.aliyuncs.com` 域名。
 */

export const OSS_PART_CONTENT_TYPE = 'application/octet-stream';
export const DEFAULT_OSS_PART_TIMEOUT_MS = 120_000;
export const MAX_OSS_PART_NUMBER = 10_000;
const MAX_OSS_BUCKET_LENGTH = 63;
const MAX_OSS_UPLOAD_ID_LENGTH = 512;
const MAX_OSS_OBJECT_KEY_BYTES = 1023;
const MAX_ERROR_RESPONSE_LENGTH = 64 * 1024;

const OSS_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const MD5_HEX_PATTERN = /^[0-9a-fA-F]{32}$/;
const MD5_BASE64_PATTERN = /^[A-Za-z0-9+/]{22}==$/;
const ETAG_PATTERN = /^[0-9a-f]{32}$/;
const OSS_ERROR_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,127}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** OSS 鉴权类错误码（多数同时返回 403；个别网关/STS 错误码可能返回其他 4xx）。 */
const OSS_AUTH_ERROR_CODES: ReadonlySet<string> = new Set([
  'AccessDenied',
  'InvalidAccessKeyId',
  'InvalidAccessKeyId.Inactive',
  'InvalidAccessKeyId.NotFound',
  'InvalidSecurityToken',
  'RequestExpired',
  'RequestTimeTooSkewed',
  'SecurityTokenExpired',
  'SignatureDoesNotMatch',
]);

export type OssUploadErrorCategory =
  'auth' | 'network' | 'timeout' | 'oss' | 'protocol' | 'invalid';

export interface OssUploadErrorOptions {
  httpStatus?: number;
  ossCode?: string;
  requestId?: string;
  retryable?: boolean;
  requiresCredentialRefresh?: boolean;
}

/**
 * OSS 直传错误：分类后可安全展示/可重试判断；绝不包含凭证、Authorization、签名或原始响应体。
 */
export class OssUploadError extends Error {
  readonly category: OssUploadErrorCategory;
  readonly httpStatus: number;
  readonly ossCode?: string;
  readonly requestId?: string;
  readonly retryable: boolean;
  readonly requiresCredentialRefresh: boolean;

  constructor(
    category: OssUploadErrorCategory,
    message: string,
    options: OssUploadErrorOptions = {},
  ) {
    super(message);
    this.name = 'OssUploadError';
    this.category = category;
    this.httpStatus = options.httpStatus ?? 0;
    if (options.ossCode !== undefined) {
      this.ossCode = options.ossCode;
    }
    if (options.requestId !== undefined) {
      this.requestId = options.requestId;
    }
    this.retryable = options.retryable ?? false;
    this.requiresCredentialRefresh = options.requiresCredentialRefresh ?? false;
  }
}

export function isOssUploadError(error: unknown): error is OssUploadError {
  return error instanceof OssUploadError;
}

/** 是否为 STS 凭证过期/签名/403 类错误（5.7 可据此刷新临时凭证后重试当前分片）。 */
export function isOssAuthError(error: unknown): error is OssUploadError {
  return error instanceof OssUploadError && error.category === 'auth';
}

/** 是否可按网络/超时/OSS 5xx 类错误策略重试（5.6 调度重试可参考）。 */
export function isOssRetryableError(error: unknown): error is OssUploadError {
  return error instanceof OssUploadError && error.retryable;
}

export type OssPartData = Blob | ArrayBuffer | ArrayBufferView;

export interface OssUploadProgressEvent {
  loaded: number;
  total: number;
}

export interface OssUploadXhrUpload {
  onprogress: ((event: OssUploadProgressEvent) => void) | null;
}

/** 便于注入 mock 的最小 XHR 接口；浏览器默认实现直接使用 XMLHttpRequest。 */
export interface OssUploadXhr {
  withCredentials: boolean;
  timeout: number;
  upload: OssUploadXhrUpload | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  ontimeout: (() => void) | null;
  onabort: (() => void) | null;
  status: number;
  responseText: string;
  open(method: string, url: string, async?: boolean): void;
  setRequestHeader(name: string, value: string): void;
  send(body: OssPartData): void;
  abort(): void;
  getResponseHeader(name: string): string | null;
}

export type OssRequestFactory = () => OssUploadXhr;

export interface OssPartStringToSignInput {
  bucket: string;
  objectKey: string;
  uploadId: string;
  partNumber: number;
  contentMd5Base64: string;
  contentType: string;
  date: string;
  securityToken: string;
}

export interface BuildOssPartRequestInput {
  /** 来自 init.oss.bucket / 续期响应 bucket 的会话 Bucket 快照；V1 签名 CanonicalizedResource 必须包含 Bucket 名。 */
  bucket: string;
  /** 来自 init/续期响应的 HTTPS 自定义域名，例如 `https://oss.iwujiang.cc`。 */
  customDomain: string;
  objectKey: string;
  uploadId: string;
  /** OSS 分片序号（1 起始，等于 chunkIndex + 1）。 */
  partNumber: number;
  /** 由 Web Worker 计算的分片 MD5 十六进制字符串（32 位）。 */
  md5Hex: string;
  /** 仅接受 STS 临时凭证（accessKeyId 必须以 `STS.` 开头）。 */
  credentials: UploadOssCredentials;
  contentType?: string;
  /** 测试可注入当前时间；默认使用系统时间。 */
  now?: () => Date;
}

export interface OssPartRequest {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  date: string;
  stringToSign: string;
  signature: string;
  authorization: string;
  contentMd5Base64: string;
}

export interface OssUploadPartInput extends BuildOssPartRequestInput {
  data: OssPartData;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
  /** 可注入 XHR 工厂（无网络 mock 测试）；默认使用浏览器 XMLHttpRequest。 */
  requestFactory?: OssRequestFactory;
  timeoutMs?: number;
}

export interface OssUploadPartResult {
  /** 规范化后的 ETag：去引号、转小写，32 位十六进制（与后端对账口径一致）。 */
  etag: string;
  httpStatus: number;
  requestId?: string;
}

function invalidError(message: string): OssUploadError {
  return new OssUploadError('invalid', message, { retryable: false });
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function hasWhitespaceOrControl(text: string): boolean {
  return hasControlChars(text) || /\s/.test(text);
}

function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    result += BASE64_ALPHABET.charAt(first >> 2);
    result += BASE64_ALPHABET.charAt(((first & 0x03) << 4) | ((second ?? 0) >> 4));
    result +=
      second === undefined
        ? '='
        : BASE64_ALPHABET.charAt(((second & 0x0f) << 2) | ((third ?? 0) >> 6));
    result += third === undefined ? '=' : BASE64_ALPHABET.charAt(third & 0x3f);
  }
  return result;
}

/** 分片 MD5 hex（32 位）转 OSS `Content-MD5` 要求的 Base64（16 字节原始摘要）。 */
export function md5HexToBase64(hex: string): string {
  if (typeof hex !== 'string' || !MD5_HEX_PATTERN.test(hex)) {
    throw invalidError('分片 MD5 校验值格式无效');
  }
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytesToBase64(bytes);
}

/** RFC 3986 百分号编码（额外编码 `!'()*`，保留 `-_.~`）。 */
export function encodeOssQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function assertValidBucket(bucket: unknown): asserts bucket is string {
  if (typeof bucket !== 'string' || bucket.length === 0) {
    throw invalidError('缺少 OSS Bucket 名称，无法生成 OSS V1 签名');
  }
  if (bucket.length > MAX_OSS_BUCKET_LENGTH || !OSS_BUCKET_PATTERN.test(bucket)) {
    throw invalidError('OSS Bucket 名称不合法');
  }
}

function assertValidObjectKey(objectKey: unknown): asserts objectKey is string {
  if (
    typeof objectKey !== 'string' ||
    objectKey.length === 0 ||
    objectKey.startsWith('/') ||
    objectKey.endsWith('/') ||
    hasControlChars(objectKey) ||
    /[?#\\]/.test(objectKey)
  ) {
    throw invalidError('OSS 对象键不合法');
  }
  const segments = objectKey.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    throw invalidError('OSS 对象键不合法');
  }
  if (new TextEncoder().encode(objectKey).length > MAX_OSS_OBJECT_KEY_BYTES) {
    throw invalidError('OSS 对象键过长');
  }
}

function assertValidUploadId(uploadId: unknown): asserts uploadId is string {
  if (
    typeof uploadId !== 'string' ||
    uploadId.length === 0 ||
    uploadId.length > MAX_OSS_UPLOAD_ID_LENGTH ||
    hasWhitespaceOrControl(uploadId)
  ) {
    throw invalidError('OSS uploadId 不合法');
  }
}

function assertValidPartNumber(partNumber: unknown): asserts partNumber is number {
  if (
    typeof partNumber !== 'number' ||
    !Number.isInteger(partNumber) ||
    partNumber < 1 ||
    partNumber > MAX_OSS_PART_NUMBER
  ) {
    throw invalidError('OSS 分片序号不合法（必须在 1 到 10000 之间）');
  }
}

function assertValidContentType(contentType: unknown): asserts contentType is string {
  if (
    typeof contentType !== 'string' ||
    contentType.trim().length === 0 ||
    contentType.length > 255 ||
    contentType.includes('\r') ||
    contentType.includes('\n') ||
    hasControlChars(contentType)
  ) {
    throw invalidError('OSS 请求 Content-Type 不合法');
  }
}

function assertValidDate(date: unknown): asserts date is string {
  if (
    typeof date !== 'string' ||
    date.trim().length === 0 ||
    date.includes('\r') ||
    date.includes('\n') ||
    hasControlChars(date)
  ) {
    throw invalidError('OSS 请求时间不合法');
  }
}

function assertValidBase64Md5(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !MD5_BASE64_PATTERN.test(value)) {
    throw invalidError('Content-MD5 编码不合法');
  }
}

function assertValidSecurityToken(securityToken: unknown): asserts securityToken is string {
  if (
    typeof securityToken !== 'string' ||
    securityToken.trim().length === 0 ||
    securityToken.length > 8192 ||
    hasControlChars(securityToken)
  ) {
    throw invalidError('OSS 临时凭证 securityToken 不合法');
  }
}

function validateCredentials(credentials: UploadOssCredentials): void {
  if (typeof credentials !== 'object' || credentials === null) {
    throw invalidError('OSS 临时凭证不合法');
  }
  const { accessKeyId, accessKeySecret, securityToken, expiration } = credentials;
  if (
    typeof accessKeyId !== 'string' ||
    accessKeyId.length <= 4 ||
    accessKeyId.length > 256 ||
    !accessKeyId.startsWith('STS.') ||
    hasWhitespaceOrControl(accessKeyId)
  ) {
    throw invalidError('仅支持使用 STS 临时凭证上传 OSS 分片');
  }
  if (
    typeof accessKeySecret !== 'string' ||
    accessKeySecret.length === 0 ||
    accessKeySecret.length > 512 ||
    hasControlChars(accessKeySecret)
  ) {
    throw invalidError('OSS 临时凭证 accessKeySecret 不合法');
  }
  assertValidSecurityToken(securityToken);
  if (
    typeof expiration !== 'string' ||
    expiration.trim().length === 0 ||
    expiration.length > 64 ||
    hasControlChars(expiration) ||
    Number.isNaN(Date.parse(expiration))
  ) {
    throw invalidError('OSS 临时凭证 expiration 不合法');
  }
}

/** 规范化并校验 HTTPS 自定义域名；拒绝 Bucket 默认 `*.aliyuncs.com` 域名。 */
export function normalizeOssCustomDomain(customDomain: unknown): string {
  if (typeof customDomain !== 'string') {
    throw invalidError('OSS 自定义域名不合法');
  }
  const text = customDomain.trim();
  if (
    text.length === 0 ||
    hasWhitespaceOrControl(text) ||
    text.includes('?') ||
    text.includes('#')
  ) {
    throw invalidError('OSS 自定义域名不合法');
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw invalidError('OSS 自定义域名不合法');
  }
  if (url.protocol !== 'https:') {
    throw invalidError('OSS 自定义域名必须使用 HTTPS');
  }
  if (url.hostname.length === 0 || url.username.length > 0 || url.password.length > 0) {
    throw invalidError('OSS 自定义域名不合法');
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    throw invalidError('OSS 自定义域名不能包含路径');
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    throw invalidError('OSS 自定义域名不能包含查询参数或片段');
  }
  const hostname = url.hostname.toLowerCase();
  if (
    hostname === 'aliyuncs.com' ||
    hostname.endsWith('.aliyuncs.com') ||
    hostname === 'aliyuncs.com.cn' ||
    hostname.endsWith('.aliyuncs.com.cn')
  ) {
    throw invalidError('必须使用 OSS 自定义域名，不能使用 Bucket 默认域名');
  }
  return url.origin;
}

/** 对象键按 `/` 分段做 RFC 3986 编码（保留路径分隔符）。 */
export function encodeOssObjectKeyPath(objectKey: unknown): string {
  assertValidObjectKey(objectKey);
  try {
    return objectKey
      .split('/')
      .map((segment) => encodeOssQueryComponent(segment))
      .join('/');
  } catch {
    throw invalidError('OSS 对象键不合法');
  }
}

/** 构建浏览器直传 UploadPart 的完整 URL：自定义域名 + 编码对象路径 + partNumber/uploadId。 */
export function buildOssPartUrl(input: {
  customDomain: unknown;
  objectKey: unknown;
  uploadId: unknown;
  partNumber: unknown;
}): string {
  const origin = normalizeOssCustomDomain(input.customDomain);
  const objectPath = encodeOssObjectKeyPath(input.objectKey);
  assertValidUploadId(input.uploadId);
  assertValidPartNumber(input.partNumber);
  let encodedUploadId: string;
  try {
    encodedUploadId = encodeOssQueryComponent(input.uploadId);
  } catch {
    throw invalidError('OSS uploadId 不合法');
  }
  return `${origin}/${objectPath}?partNumber=${input.partNumber}&uploadId=${encodedUploadId}`;
}

/**
 * 构建 OSS V1 待签字符串：
 * PUT\nContent-MD5\nContent-Type\nx-oss-date\nCanonicalizedOSSHeaders + CanonicalizedResource。
 * CanonicalizedResource 必须包含 Bucket 名；partNumber 与 uploadId 按子资源名升序排列。
 */
export function buildOssPartStringToSign(input: OssPartStringToSignInput): string {
  assertValidBucket(input.bucket);
  assertValidObjectKey(input.objectKey);
  assertValidUploadId(input.uploadId);
  assertValidPartNumber(input.partNumber);
  assertValidBase64Md5(input.contentMd5Base64);
  assertValidContentType(input.contentType);
  assertValidDate(input.date);
  assertValidSecurityToken(input.securityToken);

  const date = input.date.trim();
  const contentType = input.contentType.trim();
  const securityToken = input.securityToken.trim();
  const canonicalizedOssHeaders = [`x-oss-date:${date}`, `x-oss-security-token:${securityToken}`]
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .map((header) => `${header}\n`)
    .join('');
  // partNumber 在 uploadId 之前（字典序）；值使用原始未 URL 编码内容。
  const canonicalizedResource = `/${input.bucket}/${input.objectKey}?partNumber=${input.partNumber}&uploadId=${input.uploadId}`;
  return `PUT\n${input.contentMd5Base64}\n${contentType}\n${date}\n${canonicalizedOssHeaders}${canonicalizedResource}`;
}

async function hmacSha1Base64(secret: string, message: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw invalidError('当前环境不支持生成 OSS 请求签名');
  }
  const encoder = new TextEncoder();
  const key = await subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = await subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToBase64(new Uint8Array(signature));
}

function resolveRequestDate(now?: () => Date): string {
  if (now !== undefined && typeof now !== 'function') {
    throw invalidError('OSS 请求时间生成函数不合法');
  }
  const value = now ? now() : new Date();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw invalidError('OSS 请求时间无效');
  }
  // RFC 7231 GMT 格式（如 Wed, 23 Dec 2026 12:34:56 GMT），OSS x-oss-date 要求。
  return value.toUTCString();
}

/** 构建（签名）UploadPart 请求；不发起任何网络请求。 */
export async function buildOssPartRequest(
  input: BuildOssPartRequestInput,
): Promise<OssPartRequest> {
  if (typeof input !== 'object' || input === null) {
    throw invalidError('OSS 分片上传参数不合法');
  }
  validateCredentials(input.credentials);
  const contentType = (input.contentType ?? OSS_PART_CONTENT_TYPE).trim();
  assertValidContentType(contentType);
  const securityToken = input.credentials.securityToken.trim();
  const url = buildOssPartUrl({
    customDomain: input.customDomain,
    objectKey: input.objectKey,
    uploadId: input.uploadId,
    partNumber: input.partNumber,
  });
  const contentMd5Base64 = md5HexToBase64(input.md5Hex);
  const date = resolveRequestDate(input.now);
  const stringToSign = buildOssPartStringToSign({
    bucket: input.bucket,
    objectKey: input.objectKey,
    uploadId: input.uploadId,
    partNumber: input.partNumber,
    contentMd5Base64,
    contentType,
    date,
    securityToken,
  });
  let signature: string;
  try {
    signature = await hmacSha1Base64(input.credentials.accessKeySecret, stringToSign);
  } catch (error) {
    if (isOssUploadError(error)) {
      throw error;
    }
    throw invalidError('生成 OSS 请求签名失败');
  }
  const authorization = `OSS ${input.credentials.accessKeyId}:${signature}`;
  return {
    method: 'PUT',
    url,
    headers: {
      Authorization: authorization,
      'Content-MD5': contentMd5Base64,
      'Content-Type': contentType,
      'x-oss-date': date,
      'x-oss-security-token': securityToken,
    },
    date,
    stringToSign,
    signature,
    authorization,
    contentMd5Base64,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tag: string): string | undefined {
  if (xml.length === 0) {
    return undefined;
  }
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(xml);
  if (!match) {
    return undefined;
  }
  return decodeXmlEntities(match[1] ?? '').trim();
}

function sanitizeOssErrorCode(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  if (!OSS_ERROR_CODE_PATTERN.test(value) || hasControlChars(value)) {
    return undefined;
  }
  return value;
}

function sanitizeRequestId(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  if (!REQUEST_ID_PATTERN.test(value) || hasControlChars(value)) {
    return undefined;
  }
  return value;
}

function readResponseHeader(xhr: OssUploadXhr, name: string): string | undefined {
  try {
    const value = xhr.getResponseHeader(name);
    if (typeof value !== 'string') {
      return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

function isAuthOssCode(code: string | undefined): boolean {
  if (code === undefined) {
    return false;
  }
  return (
    OSS_AUTH_ERROR_CODES.has(code) ||
    code.startsWith('InvalidAccessKeyId') ||
    code.startsWith('InvalidSecurityToken') ||
    code.startsWith('SecurityToken')
  );
}

function isRetryableOssStatus(status: number, code: string | undefined): boolean {
  if (status === 408 || status === 429 || status >= 500) {
    return true;
  }
  return (
    code === 'RequestTimeout' ||
    code === 'SlowDown' ||
    code === 'InternalError' ||
    code === 'ServiceUnavailable'
  );
}

function createHttpOssError(xhr: OssUploadXhr, status: number): OssUploadError {
  if (status === 0) {
    return new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', { retryable: true });
  }
  const rawBody =
    typeof xhr.responseText === 'string'
      ? xhr.responseText.slice(0, MAX_ERROR_RESPONSE_LENGTH)
      : '';
  const ossCode = sanitizeOssErrorCode(extractXmlTag(rawBody, 'Code'));
  const requestId =
    sanitizeRequestId(extractXmlTag(rawBody, 'RequestId')) ??
    sanitizeRequestId(readResponseHeader(xhr, 'x-oss-request-id'));
  const isAuth = status === 401 || status === 403 || isAuthOssCode(ossCode);
  const category: OssUploadErrorCategory = isAuth ? 'auth' : 'oss';
  const details = [String(status), ossCode]
    .filter((part): part is string => Boolean(part))
    .join('，');
  const message =
    category === 'auth'
      ? `OSS 鉴权失败或临时凭证已过期（HTTP ${details}）`
      : `OSS 分片上传失败（HTTP ${details}）`;
  return new OssUploadError(category, message, {
    httpStatus: status,
    ...(ossCode !== undefined ? { ossCode } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
    retryable: category === 'auth' ? false : isRetryableOssStatus(status, ossCode),
    requiresCredentialRefresh: category === 'auth',
  });
}

/** 规范化 OSS ETag：去首尾空白、去包裹双引号、转小写（与后端 3.9 对账一致）。 */
export function normalizeOssEtag(rawEtag: string): string {
  return rawEtag.trim().replace(/^"+/, '').replace(/"+$/, '').trim().toLowerCase();
}

function parseSuccessEtag(xhr: OssUploadXhr, status: number): string {
  const rawEtag = readResponseHeader(xhr, 'ETag');
  if (rawEtag === undefined) {
    throw new OssUploadError('protocol', 'OSS 响应缺少 ETag，无法确认分片上传结果', {
      httpStatus: status,
      retryable: false,
    });
  }
  const etag = normalizeOssEtag(rawEtag);
  if (!ETAG_PATTERN.test(etag)) {
    throw new OssUploadError('protocol', 'OSS 响应中的 ETag 格式无效', {
      httpStatus: status,
      retryable: false,
    });
  }
  return etag;
}

function resolveDataSize(data: unknown): number {
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return data.size;
  }
  if (data instanceof ArrayBuffer) {
    return data.byteLength;
  }
  if (ArrayBuffer.isView(data)) {
    return data.byteLength;
  }
  throw invalidError('分片数据格式无效');
}

function resolveTimeoutMs(timeoutMs: unknown): number {
  if (timeoutMs === undefined) {
    return DEFAULT_OSS_PART_TIMEOUT_MS;
  }
  if (
    typeof timeoutMs !== 'number' ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 0 ||
    !Number.isSafeInteger(timeoutMs)
  ) {
    throw invalidError('OSS 分片上传超时时间不合法');
  }
  return timeoutMs;
}

function defaultRequestFactory(): OssUploadXhr {
  if (typeof XMLHttpRequest === 'undefined') {
    throw new OssUploadError('invalid', '当前环境不支持 XMLHttpRequest，无法直传 OSS 分片');
  }
  return new XMLHttpRequest() as unknown as OssUploadXhr;
}

/**
 * 使用 STS 临时凭证向 OSS 自定义域名直传单个分片（UploadPart）。
 * - 支持上传进度与 AbortSignal 中止；中止时 promise 以 AbortError 拒绝；
 * - 错误分类：auth（403/401/鉴权过期，requiresCredentialRefresh=true）、network、timeout、
 *   oss（OSS 业务错误，含 ossCode/requestId）、protocol（ETag 缺失/非法）、invalid（入参/配置/凭证校验失败）；
 * - 不携带 Cookie（withCredentials=false），不经过 `/api`，不请求 Bucket 默认域名。
 */
export async function uploadOssPart(input: OssUploadPartInput): Promise<OssUploadPartResult> {
  if (typeof input !== 'object' || input === null) {
    throw invalidError('OSS 分片上传参数不合法');
  }
  if (input.signal?.aborted) {
    throw createAbortError();
  }
  if (input.onProgress !== undefined && typeof input.onProgress !== 'function') {
    throw invalidError('OSS 上传进度回调不合法');
  }
  if (input.requestFactory !== undefined && typeof input.requestFactory !== 'function') {
    throw invalidError('OSS 请求工厂不合法');
  }
  const dataSize = resolveDataSize(input.data);
  const timeoutMs = resolveTimeoutMs(input.timeoutMs);
  const requestSpec = await buildOssPartRequest(input);
  if (input.signal?.aborted) {
    throw createAbortError();
  }

  let xhr: OssUploadXhr;
  try {
    const factory = input.requestFactory ?? defaultRequestFactory;
    xhr = factory();
    if (!xhr || typeof xhr !== 'object') {
      throw new OssUploadError('invalid', '创建 OSS 上传请求失败');
    }
  } catch (error) {
    if (isOssUploadError(error)) {
      throw error;
    }
    throw new OssUploadError('network', '创建 OSS 上传请求失败', { retryable: true });
  }

  return new Promise<OssUploadPartResult>((resolve, reject) => {
    let settled = false;

    const cleanup = (): void => {
      input.signal?.removeEventListener('abort', onAbort);
      xhr.onload = null;
      xhr.onerror = null;
      xhr.ontimeout = null;
      xhr.onabort = null;
      if (xhr.upload) {
        xhr.upload.onprogress = null;
      }
    };

    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      action();
    };

    const onAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {
        // 忽略 abort 本身的异常，仍以中止结果拒绝
      }
      reject(createAbortError());
    };

    xhr.withCredentials = false;
    xhr.timeout = timeoutMs;

    if (xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (settled || !input.onProgress) {
          return;
        }
        const eventTotal = Number.isFinite(event.total) && event.total > 0 ? event.total : dataSize;
        const total = eventTotal > 0 ? eventTotal : dataSize;
        const safeLoaded = Number.isFinite(event.loaded) ? Math.max(0, event.loaded) : 0;
        const loaded = total > 0 ? Math.min(safeLoaded, total) : safeLoaded;
        input.onProgress(loaded, total);
      };
    }

    xhr.onload = () => {
      if (settled) {
        return;
      }
      const status = Number.isFinite(xhr.status) ? xhr.status : 0;
      if (status >= 200 && status < 300) {
        let etag: string;
        try {
          etag = parseSuccessEtag(xhr, status);
        } catch (error) {
          finish(() =>
            reject(
              isOssUploadError(error)
                ? error
                : new OssUploadError('protocol', 'OSS 响应中的 ETag 格式无效', {
                    httpStatus: status,
                  }),
            ),
          );
          return;
        }
        const requestId = sanitizeRequestId(readResponseHeader(xhr, 'x-oss-request-id'));
        finish(() =>
          resolve({
            etag,
            httpStatus: status,
            ...(requestId !== undefined ? { requestId } : {}),
          }),
        );
        return;
      }
      const failure = createHttpOssError(xhr, status);
      finish(() => reject(failure));
    };

    xhr.onerror = () => {
      finish(() =>
        reject(
          new OssUploadError('network', '网络连接失败，无法上传分片到 OSS', { retryable: true }),
        ),
      );
    };

    xhr.ontimeout = () => {
      finish(() =>
        reject(
          new OssUploadError('timeout', '上传分片到 OSS 超时，请检查网络后重试', {
            retryable: true,
          }),
        ),
      );
    };

    xhr.onabort = () => {
      finish(() => reject(createAbortError()));
    };

    if (input.signal) {
      input.signal.addEventListener('abort', onAbort, { once: true });
      if (input.signal.aborted) {
        onAbort();
        return;
      }
    }

    try {
      xhr.open('PUT', requestSpec.url, true);
      if (settled) {
        return;
      }
      for (const [name, value] of Object.entries(requestSpec.headers)) {
        xhr.setRequestHeader(name, value);
      }
      if (settled) {
        return;
      }
      xhr.send(input.data);
    } catch {
      finish(() =>
        reject(new OssUploadError('network', '发送 OSS 分片上传请求失败', { retryable: true })),
      );
    }
  });
}
