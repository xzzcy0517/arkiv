import { Readable } from 'node:stream';
import { normalizeOssError } from '../../common/errors/oss-error-normalizer';
import { storageNotConfigured } from '../../common/errors/storage-errors';
import { redactSensitiveValue } from '../../common/logging/redact';
import {
  createOssClientError,
  createOssTimeoutError,
  OssClientError,
  type OssStorageErrorKind,
} from './oss-client.errors';
import {
  DEFAULT_OSS_MAX_RETRIES,
  DEFAULT_OSS_REQUEST_TIMEOUT_MS,
  DEFAULT_OSS_RETRY_BASE_DELAY_MS,
  DEFAULT_OSS_RETRY_MAX_DELAY_MS,
  OSS_LIST_PARTS_PAGE_SIZE,
  OSS_MAX_PARTS,
  OSS_MAX_UPLOADS_PER_PAGE,
  type OssAbortMultipartUploadInput,
  type OssClient,
  type OssClientLogger,
  type OssClientOperation,
  type OssCompleteMultipartUploadInput,
  type OssCompleteMultipartUploadResult,
  type OssDeleteObjectInput,
  type OssGetObjectInput,
  type OssGetObjectResult,
  type OssHeadObjectInput,
  type OssHeadObjectResult,
  type OssHttpMethod,
  type OssInitiateMultipartUploadInput,
  type OssInitiateMultipartUploadResult,
  type OssListMultipartUploadsInput,
  type OssListMultipartUploadsResult,
  type OssListPartsInput,
  type OssListPartsResult,
  type OssMultipartUploadSummary,
  type OssPutObjectInput,
  type OssPutObjectResult,
  type OssResponseHeaders,
  type OssUploadPart,
} from './oss-client.types';
import {
  createNodeOssHttpTransport,
  DEFAULT_OSS_MAX_RESPONSE_BYTES,
  type OssHttpTransport,
  type OssTransportBufferedResponse,
  type OssTransportRequest,
} from './oss-http.transport';
import {
  buildOssQuery,
  buildOssRequestUrl,
  buildOssSignature,
  escapeXmlText,
  extractXmlElements,
  extractXmlText,
  isValidOssObjectKey,
  isValidOssUploadId,
  parseOssErrorXml,
  type OssQueryEntry,
  type OssSignedSubresource,
} from './oss-protocol';

/** 不确定结果的非幂等操作不自动重试，由调用方（3.5/4.3）结合业务状态恢复，避免重复创建上传任务或重复合并。 */
const NON_IDEMPOTENT_OPERATIONS: ReadonlySet<OssClientOperation> = new Set([
  'initiateMultipartUpload',
  'completeMultipartUpload',
]);

const STREAM_ERROR_BODY_MAX_BYTES = 64 * 1024;
const OSS_ERR_HEADER_MAX_LENGTH = 128 * 1024;
const OSS_ERR_HEADER_MAX_BYTES = 64 * 1024;
const MAX_RETRY_LIMIT = 10;

export interface AliyunOssClientOptions {
  bucket?: string;
  /** 已按 OSS_USE_INTERNAL_ENDPOINT 选定的服务端 Endpoint；不接受自定义域名。 */
  endpoint?: string;
  accessKeyId?: string;
  accessKeySecret?: string;
  /** 单次请求超时（毫秒），默认 30000。 */
  timeoutMs?: number;
  /** getObject 响应流空闲超时（毫秒），默认与 timeoutMs 相同；连续无数据超时后销毁流并中止底层请求。 */
  streamIdleTimeoutMs?: number;
  /** 幂等操作额外重试次数（总尝试次数 = 1 + maxRetries），默认 2，最大 10。 */
  maxRetries?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  /** ListParts 单页大小（1–1000，默认 1000）。 */
  listPartsPageSize?: number;
  logger?: OssClientLogger;
  /** 测试注入低层传输替身；不传时按需创建 Node http/https 传输。 */
  transport?: OssHttpTransport;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => Date;
}

interface ResolvedOssClientConfig {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  accessKeySecret: string;
}

interface SignedRequest {
  method: OssHttpMethod;
  url: URL;
  headers: Record<string, string>;
  body?: Buffer;
}

interface BuildSignedRequestSpec {
  method: OssHttpMethod;
  objectKey?: string;
  query?: string;
  signedSubresources?: readonly OssSignedSubresource[];
  contentType?: string;
  extraHeaders?: Record<string, string>;
  body?: Buffer;
}

interface ParsedListPartsPage {
  parts: OssUploadPart[];
  isTruncated: boolean;
  nextMarker?: number;
}

function headerValue(headers: OssResponseHeaders, name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseContentLength(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value)) return undefined;
  const size = Number(value);
  return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

function parseHashCrc64Header(headers: OssResponseHeaders): string | undefined {
  const value = headerValue(headers, 'x-oss-hash-crc64ecma');
  return value !== undefined && /^\d{1,20}$/.test(value) ? value : undefined;
}

function readHeaderErrorCode(headers: OssResponseHeaders): string | undefined {
  return headerValue(headers, 'x-oss-ec') ?? headerValue(headers, 'x-oss-err-code');
}

/**
 * HEAD 请求的错误响应没有响应体，OSS 会通过 `x-oss-err` 头返回 Base64 编码的 XML 错误体
 * （例如 HEAD 不存在的对象返回 404 + `x-oss-ec: 0026-00000001` + x-oss-err 中的 NoSuchKey）。
 * 解析该头以便复用与响应体一致的错误码/RequestId 判定；格式非法或超长时忽略。
 */
function decodeOssErrHeader(headers: OssResponseHeaders): string | undefined {
  const raw = headerValue(headers, 'x-oss-err');
  if (raw === undefined) return undefined;
  const compact = raw.replace(/\s+/g, '');
  if (
    compact.length === 0 ||
    compact.length > OSS_ERR_HEADER_MAX_LENGTH ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)
  ) {
    return undefined;
  }
  const decoded = Buffer.from(compact, 'base64');
  if (decoded.length === 0 || decoded.length > OSS_ERR_HEADER_MAX_BYTES) {
    return undefined;
  }
  return decoded.toString('utf8');
}

/** 优先使用响应体文本；响应体为空（如 HEAD 请求）时回退解析 `x-oss-err` 头中的错误 XML。 */
function readErrorResponseText(body: Buffer | string, headers: OssResponseHeaders): string {
  const text = typeof body === 'string' ? body : body.toString('utf8');
  if (text.trim().length > 0) return text;
  return decodeOssErrHeader(headers) ?? '';
}

function createHttpResponseError(
  statusCode: number,
  body: Buffer | string,
  headers: OssResponseHeaders,
): Error {
  const text = readErrorResponseText(body, headers);
  const parsed = parseOssErrorXml(text);
  const code = parsed?.code ?? readHeaderErrorCode(headers);
  const requestId = parsed?.requestId ?? headerValue(headers, 'x-oss-request-id');
  const base = `OSS request failed with HTTP ${statusCode}`;
  const message = parsed?.message
    ? `${base} (${code ?? 'Error'}): ${parsed.message}`
    : code
      ? `${base} (${code})`
      : base;
  const error = new Error(message) as Error & {
    code?: string;
    requestId?: string;
    status?: number;
  };
  if (code) error.code = code;
  if (requestId) error.requestId = requestId;
  error.status = statusCode;
  return error;
}

function parseErrorDetailsFromResponse(
  body: Buffer | string,
  headers: OssResponseHeaders,
): { code?: string; requestId?: string } {
  const text = readErrorResponseText(body, headers);
  const parsed = parseOssErrorXml(text);
  const code = parsed?.code ?? readHeaderErrorCode(headers);
  const requestId = parsed?.requestId ?? headerValue(headers, 'x-oss-request-id');
  return {
    ...(code ? { code } : {}),
    ...(requestId ? { requestId } : {}),
  };
}

function createInvalidResponseError(
  operation: OssClientOperation,
  requestId?: string,
): OssClientError {
  const synthetic = new Error('Invalid OSS response') as Error & {
    code?: string;
    requestId?: string;
    status?: number;
  };
  synthetic.code = 'InvalidResponse';
  synthetic.status = 502;
  if (requestId) synthetic.requestId = requestId;
  return createOssClientError(operation, synthetic, {
    kind: operation === 'completeMultipartUpload' ? 'complete' : 'upload',
    message: 'OSS 响应格式异常，请稍后重试',
    retryable: false,
  });
}

function createInputError(
  operation: OssClientOperation,
  kind: OssStorageErrorKind,
  message: string,
): OssClientError {
  return createOssClientError(operation, new Error('Invalid OSS client input'), {
    kind,
    message,
    retryable: false,
  });
}

function parseTruncated(xml: string, operation: OssClientOperation, requestId?: string): boolean {
  const text = extractXmlText(xml, 'IsTruncated');
  if (text === undefined || text === '') return false;
  const normalized = text.toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  throw createInvalidResponseError(operation, requestId);
}

function parsePositiveInteger(text: string | undefined): number | undefined {
  if (text === undefined || !/^[1-9]\d*$/.test(text)) return undefined;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : undefined;
}

function parseNonNegativeInteger(text: string | undefined): number | undefined {
  if (text === undefined || !/^\d+$/.test(text)) return undefined;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : undefined;
}

function parseListPartsPage(
  xml: string,
  headers: OssResponseHeaders,
  pageMarker: number | undefined,
): ParsedListPartsPage {
  const requestId = headerValue(headers, 'x-oss-request-id');
  const isTruncated = parseTruncated(xml, 'listParts', requestId);
  const partBlocks = extractXmlElements(xml, 'Part');
  const parts: OssUploadPart[] = [];

  for (const block of partBlocks) {
    const partNumber = parsePositiveInteger(extractXmlText(block, 'PartNumber'));
    const etag = extractXmlText(block, 'ETag');
    const size = parseNonNegativeInteger(extractXmlText(block, 'Size'));
    if (
      partNumber === undefined ||
      partNumber > OSS_MAX_PARTS ||
      etag === undefined ||
      etag.length === 0 ||
      size === undefined
    ) {
      throw createInvalidResponseError('listParts', requestId);
    }
    if (pageMarker !== undefined && partNumber <= pageMarker) {
      throw createInvalidResponseError('listParts', requestId);
    }
    const lastModified = extractXmlText(block, 'LastModified');
    parts.push({
      partNumber,
      etag,
      size,
      ...(lastModified ? { lastModified } : {}),
    });
  }

  let nextMarker: number | undefined;
  if (isTruncated) {
    const parsedNext = parsePositiveInteger(extractXmlText(xml, 'NextPartNumberMarker'));
    if (parsedNext === undefined || parsedNext > OSS_MAX_PARTS || parsedNext <= (pageMarker ?? 0)) {
      throw createInvalidResponseError('listParts', requestId);
    }
    nextMarker = parsedNext;
  }
  return { parts, isTruncated, ...(nextMarker !== undefined ? { nextMarker } : {}) };
}

function parseListMultipartUploadsResponse(
  xml: string,
  headers: OssResponseHeaders,
  input: OssListMultipartUploadsInput,
  maxUploads: number,
): OssListMultipartUploadsResult {
  const requestId = headerValue(headers, 'x-oss-request-id');
  const isTruncated = parseTruncated(xml, 'listMultipartUploads', requestId);
  const uploads: OssMultipartUploadSummary[] = [];
  for (const block of extractXmlElements(xml, 'Upload')) {
    const key = extractXmlText(block, 'Key');
    const uploadId = extractXmlText(block, 'UploadId');
    if (!key || !uploadId) {
      throw createInvalidResponseError('listMultipartUploads', requestId);
    }
    const initiated = extractXmlText(block, 'Initiated');
    uploads.push({ key, uploadId, ...(initiated ? { initiated } : {}) });
  }

  let nextKeyMarker: string | undefined;
  let nextUploadIdMarker: string | undefined;
  if (isTruncated) {
    nextKeyMarker = extractXmlText(xml, 'NextKeyMarker');
    nextUploadIdMarker = extractXmlText(xml, 'NextUploadIdMarker');
    if (!nextKeyMarker) {
      throw createInvalidResponseError('listMultipartUploads', requestId);
    }
    if (
      nextKeyMarker === (input.keyMarker ?? '') &&
      (nextUploadIdMarker ?? '') === (input.uploadIdMarker ?? '')
    ) {
      throw createInvalidResponseError('listMultipartUploads', requestId);
    }
  }

  return {
    uploads,
    isTruncated,
    ...(nextKeyMarker ? { nextKeyMarker } : {}),
    ...(nextUploadIdMarker ? { nextUploadIdMarker } : {}),
    maxUploads,
  };
}

function normalizeCompleteParts(
  input: OssCompleteMultipartUploadInput['parts'],
): Array<{ partNumber: number; etag: string }> {
  if (!Array.isArray(input) || input.length === 0 || input.length > OSS_MAX_PARTS) {
    throw createInputError('completeMultipartUpload', 'complete', '待合并分片列表不合法');
  }
  const seen = new Set<number>();
  const normalized = input.map((part) => {
    const partNumber = part?.partNumber;
    const etag = typeof part?.etag === 'string' ? part.etag.trim() : '';
    if (
      !Number.isInteger(partNumber) ||
      partNumber < 1 ||
      partNumber > OSS_MAX_PARTS ||
      seen.has(partNumber) ||
      etag.length === 0
    ) {
      throw createInputError('completeMultipartUpload', 'complete', '待合并分片列表不合法');
    }
    seen.add(partNumber);
    return { partNumber, etag };
  });
  return normalized.sort((left, right) => left.partNumber - right.partNumber);
}

function buildCompleteXml(parts: ReadonlyArray<{ partNumber: number; etag: string }>): Buffer {
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<CompleteMultipartUpload>',
    ...parts.map(
      (part) =>
        `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${escapeXmlText(part.etag)}</ETag></Part>`,
    ),
    '</CompleteMultipartUpload>',
  ].join('');
  return Buffer.from(body, 'utf8');
}

function buildRangeHeader(range: OssGetObjectInput['range']): string | undefined {
  if (!range) return undefined;
  const { start, end } = range;
  if (!Number.isInteger(start) || start < 0) {
    throw createInputError('getObject', 'upload', 'Range 参数不合法');
  }
  if (end !== undefined && (!Number.isInteger(end) || end < start)) {
    throw createInputError('getObject', 'upload', 'Range 参数不合法');
  }
  return end === undefined ? `bytes=${start}-` : `bytes=${start}-${end}`;
}

/**
 * 为流式响应增加空闲超时与提前销毁清理：
 * - 仅在等待底层流下一块数据时计时，收到数据后重新计时；消费方背压暂停期间不会误判超时；
 * - 超过空闲时限时销毁底层流、中止底层请求并向上游消费方抛超时错误；
 * - 消费方提前销毁（如客户端断开）时销毁底层流并中止底层请求；正常读完不调用 abort。
 */
class IdleTimeoutReadable extends Readable {
  private readonly sourceIterator: AsyncIterator<unknown>;
  private timer: NodeJS.Timeout | undefined;
  private reading = false;
  private sourceFinished = false;
  private abortCalled = false;

  constructor(
    private readonly source: Readable,
    private readonly idleTimeoutMs: number,
    private readonly abortSource: () => void,
    private readonly onIdleTimeout: () => void,
  ) {
    super();
    this.sourceIterator = source[Symbol.asyncIterator]();
  }

  private abortOnce(): void {
    if (this.abortCalled) return;
    this.abortCalled = true;
    this.abortSource();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private armTimer(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.destroyed || this.sourceFinished) return;
      this.onIdleTimeout();
      const error = createOssTimeoutError(this.idleTimeoutMs);
      if (!this.source.destroyed) {
        this.source.destroy(error);
      }
      this.abortOnce();
      if (!this.destroyed) {
        this.destroy(error);
      }
    }, this.idleTimeoutMs);
  }

  override _read(): void {
    if (this.reading || this.sourceFinished) return;
    this.reading = true;
    this.armTimer();
    this.sourceIterator.next().then(
      (result) => {
        this.clearTimer();
        this.reading = false;
        if (this.destroyed) return;
        if (result.done) {
          this.sourceFinished = true;
          this.push(null);
          return;
        }
        this.push(result.value);
      },
      (error: unknown) => {
        this.clearTimer();
        this.reading = false;
        if (this.destroyed) return;
        this.destroy(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.clearTimer();
    const premature = !this.sourceFinished && !this.source.readableEnded;
    if (!this.source.destroyed) {
      this.source.destroy(error ?? undefined);
    }
    if (premature) {
      this.abortOnce();
    }
    callback(error);
  }
}

function readStreamLimited(stream: Readable, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buffer.length;
      if (totalBytes > maxBytes) {
        stream.destroy();
        fail(new Error('OSS response body too large'));
        return;
      }
      chunks.push(buffer);
    });
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });
    stream.on('error', (error) => fail(error));
    stream.on('aborted', () => fail(new Error('OSS response aborted')));
    stream.on('close', () => {
      if (!settled) fail(new Error('OSS response closed early'));
    });
  });
}

export class AliyunOssClient implements OssClient {
  private readonly bucket?: string;
  private readonly endpoint?: string;
  private readonly accessKeyId?: string;
  private readonly accessKeySecret?: string;
  private readonly timeoutMs: number;
  private readonly streamIdleTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly listPartsPageSize: number;
  private readonly logger?: OssClientLogger;
  private readonly injectedTransport?: OssHttpTransport;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => Date;
  private transportInstance?: OssHttpTransport;

  constructor(options: AliyunOssClientOptions = {}) {
    this.bucket = options.bucket?.trim() || undefined;
    this.endpoint = options.endpoint?.trim() || undefined;
    this.accessKeyId = options.accessKeyId?.trim() || undefined;
    this.accessKeySecret = options.accessKeySecret || undefined;
    this.timeoutMs = this.resolvePositiveInteger(
      options.timeoutMs,
      DEFAULT_OSS_REQUEST_TIMEOUT_MS,
      'timeoutMs',
    );
    this.streamIdleTimeoutMs = this.resolvePositiveInteger(
      options.streamIdleTimeoutMs,
      this.timeoutMs,
      'streamIdleTimeoutMs',
    );
    const maxRetries = options.maxRetries ?? DEFAULT_OSS_MAX_RETRIES;
    if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > MAX_RETRY_LIMIT) {
      throw new RangeError(`maxRetries 必须为 0 到 ${MAX_RETRY_LIMIT} 的整数`);
    }
    this.maxRetries = maxRetries;
    this.retryBaseDelayMs = this.resolveNonNegativeNumber(
      options.retryBaseDelayMs,
      DEFAULT_OSS_RETRY_BASE_DELAY_MS,
      'retryBaseDelayMs',
    );
    this.retryMaxDelayMs = this.resolveNonNegativeNumber(
      options.retryMaxDelayMs,
      DEFAULT_OSS_RETRY_MAX_DELAY_MS,
      'retryMaxDelayMs',
    );
    if (this.retryMaxDelayMs < this.retryBaseDelayMs) {
      throw new RangeError('retryMaxDelayMs 必须大于或等于 retryBaseDelayMs');
    }
    const pageSize = options.listPartsPageSize ?? OSS_LIST_PARTS_PAGE_SIZE;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > OSS_LIST_PARTS_PAGE_SIZE) {
      throw new RangeError(`listPartsPageSize 必须为 1 到 ${OSS_LIST_PARTS_PAGE_SIZE} 的整数`);
    }
    this.listPartsPageSize = pageSize;
    this.logger = options.logger;
    this.injectedTransport = options.transport;
    this.sleep =
      options.sleep ??
      ((ms: number) =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        }));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? (() => new Date());
  }

  private resolvePositiveInteger(
    value: number | undefined,
    fallback: number,
    name: string,
  ): number {
    if (value === undefined) return fallback;
    if (!Number.isFinite(value) || value < 1) {
      throw new RangeError(`${name} 必须为正整数`);
    }
    return Math.floor(value);
  }

  private resolveNonNegativeNumber(
    value: number | undefined,
    fallback: number,
    name: string,
  ): number {
    if (value === undefined) return fallback;
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`${name} 必须为非负数`);
    }
    return Math.floor(value);
  }

  private resolveConfig(): ResolvedOssClientConfig {
    if (
      !this.bucket ||
      !this.endpoint ||
      !this.accessKeyId ||
      !this.accessKeySecret ||
      this.bucket.includes('/') ||
      /\s/.test(this.bucket)
    ) {
      throw storageNotConfigured();
    }
    let endpointUrl: URL;
    try {
      endpointUrl = new URL(this.endpoint);
    } catch {
      throw storageNotConfigured();
    }
    if (
      (endpointUrl.protocol !== 'http:' && endpointUrl.protocol !== 'https:') ||
      endpointUrl.hostname.length === 0
    ) {
      throw storageNotConfigured();
    }
    return {
      bucket: this.bucket,
      endpoint: endpointUrl.origin,
      accessKeyId: this.accessKeyId,
      accessKeySecret: this.accessKeySecret,
    };
  }

  private getTransport(): OssHttpTransport {
    if (!this.transportInstance) {
      this.transportInstance = this.injectedTransport ?? createNodeOssHttpTransport();
    }
    return this.transportInstance;
  }

  private log(
    level: 'debug' | 'info' | 'warn' | 'error',
    fields: Record<string, unknown>,
    message: string,
  ): void {
    const logger = this.logger;
    if (!logger) return;
    try {
      const payload = redactSensitiveValue(fields);
      switch (level) {
        case 'debug':
          logger.debug?.(payload, message);
          break;
        case 'info':
          logger.info?.(payload, message);
          break;
        case 'warn':
          logger.warn?.(payload, message);
          break;
        case 'error':
          logger.error?.(payload, message);
          break;
      }
    } catch {
      // 日志写入失败不得影响 OSS 请求本身
    }
  }

  private buildSignedRequest(
    config: ResolvedOssClientConfig,
    spec: BuildSignedRequestSpec,
  ): SignedRequest {
    const headers: Record<string, string> = { ...(spec.extraHeaders ?? {}) };
    if (spec.contentType !== undefined) {
      headers['Content-Type'] = spec.contentType;
    }
    if (spec.body !== undefined) {
      headers['Content-Length'] = String(spec.body.length);
    } else if (spec.method === 'POST' || spec.method === 'PUT') {
      headers['Content-Length'] = '0';
    }
    const signature = buildOssSignature({
      method: spec.method,
      bucket: config.bucket,
      ...(spec.objectKey !== undefined ? { objectKey: spec.objectKey } : {}),
      ...(spec.signedSubresources ? { subresources: spec.signedSubresources } : {}),
      headers,
      date: this.now(),
      accessKeyId: config.accessKeyId,
      accessKeySecret: config.accessKeySecret,
    });
    headers.Date = signature.date;
    headers.Authorization = signature.authorization;
    const url = buildOssRequestUrl({
      endpoint: config.endpoint,
      bucket: config.bucket,
      ...(spec.objectKey !== undefined ? { objectKey: spec.objectKey } : {}),
      ...(spec.query ? { query: spec.query } : {}),
    });
    return {
      method: spec.method,
      url,
      headers,
      ...(spec.body !== undefined ? { body: spec.body } : {}),
    };
  }

  private toTransportRequest(
    signed: SignedRequest,
    signal: AbortSignal,
    maxResponseBytes = DEFAULT_OSS_MAX_RESPONSE_BYTES,
  ): OssTransportRequest {
    return {
      method: signed.method,
      url: signed.url,
      headers: signed.headers,
      ...(signed.body !== undefined ? { body: signed.body } : {}),
      signal,
      maxResponseBytes,
    };
  }

  private async withTimeout<T>(
    factory: (signal: AbortSignal) => Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(createOssTimeoutError(timeoutMs));
      }, timeoutMs);
    });
    try {
      return await Promise.race([factory(controller.signal), timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private computeRetryDelay(failedAttempt: number): number {
    const exponent = Math.max(0, failedAttempt - 1);
    const base = Math.min(this.retryMaxDelayMs, this.retryBaseDelayMs * 2 ** exponent);
    const random = Math.min(1, Math.max(0, this.random()));
    const jitter = Math.floor(base * 0.2 * random);
    return Math.min(this.retryMaxDelayMs, base + jitter);
  }

  private async runWithRetry<T>(
    operation: OssClientOperation,
    context: { bucket: string; objectKey?: string },
    attempt: (signal: AbortSignal, timeoutMs: number) => Promise<T>,
  ): Promise<T> {
    const allowedRetries = NON_IDEMPOTENT_OPERATIONS.has(operation) ? 0 : this.maxRetries;
    const maxAttempts = allowedRetries + 1;
    const timeoutMs = this.timeoutMs;

    for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
      const startedAt = Date.now();
      try {
        const result = await this.withTimeout((signal) => attempt(signal, timeoutMs), timeoutMs);
        this.log(
          'debug',
          {
            storageType: 'OSS',
            operation,
            bucket: context.bucket,
            ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
            attempt: attemptNumber,
            maxAttempts,
            durationMs: Date.now() - startedAt,
            outcome: 'success',
          },
          'OSS 请求完成',
        );
        return result;
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        if (error instanceof OssClientError) {
          this.log(
            'error',
            {
              storageType: 'OSS',
              operation,
              bucket: context.bucket,
              ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
              attempt: attemptNumber,
              maxAttempts,
              durationMs,
              outcome: 'failure',
              errorCode: error.code,
              ...(error.ossCode ? { ossCode: error.ossCode } : {}),
              ...(error.requestId ? { requestId: error.requestId } : {}),
              retryable: error.retryable,
              error: error.message,
            },
            'OSS 请求失败',
          );
          throw error;
        }
        const normalized = normalizeOssError(error);
        const canRetry = attemptNumber < maxAttempts && normalized.retryable;
        const logFields: Record<string, unknown> = {
          storageType: 'OSS',
          operation,
          bucket: context.bucket,
          ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
          attempt: attemptNumber,
          maxAttempts,
          durationMs,
          ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
          ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
          retryable: normalized.retryable,
          error: normalized.logMessage,
        };
        if (canRetry) {
          const delayMs = this.computeRetryDelay(attemptNumber);
          this.log(
            'warn',
            { ...logFields, outcome: 'retry', retryDelayMs: delayMs },
            'OSS 请求失败，准备重试',
          );
          await this.sleep(delayMs);
          continue;
        }
        this.log('error', { ...logFields, outcome: 'failure' }, 'OSS 请求失败');
        throw createOssClientError(operation, error);
      }
    }
    throw createOssClientError(operation, new Error('OSS request failed'));
  }

  private assertObjectKey(operation: OssClientOperation, objectKey: string): void {
    if (!isValidOssObjectKey(objectKey)) {
      throw createInputError(operation, 'upload', 'OSS 对象键不合法');
    }
  }

  private assertUploadId(operation: OssClientOperation, uploadId: string): void {
    if (!isValidOssUploadId(uploadId)) {
      throw createInputError(operation, 'upload', 'OSS uploadId 不合法');
    }
  }

  private async sendBuffered(
    signed: SignedRequest,
    signal: AbortSignal,
  ): Promise<OssTransportBufferedResponse> {
    return this.getTransport().request(this.toTransportRequest(signed, signal));
  }

  async initiateMultipartUpload(
    input: OssInitiateMultipartUploadInput,
  ): Promise<OssInitiateMultipartUploadResult> {
    const config = this.resolveConfig();
    this.assertObjectKey('initiateMultipartUpload', input.objectKey);
    const contentType = input.contentType?.trim();
    if (!contentType) {
      throw createInputError('initiateMultipartUpload', 'upload', 'OSS Content-Type 不能为空');
    }
    const objectKey = input.objectKey;
    return this.runWithRetry(
      'initiateMultipartUpload',
      { bucket: config.bucket, objectKey },
      async (signal) => {
        const signed = this.buildSignedRequest(config, {
          method: 'POST',
          objectKey,
          query: buildOssQuery([{ name: 'uploads' }]),
          signedSubresources: [{ key: 'uploads' }],
          contentType,
        });
        const response = await this.sendBuffered(signed, signal);
        if (response.statusCode < 200 || response.statusCode >= 300) {
          throw createHttpResponseError(response.statusCode, response.body, response.headers);
        }
        const xml = response.body.toString('utf8');
        const requestId = headerValue(response.headers, 'x-oss-request-id');
        const uploadId = extractXmlText(xml, 'UploadId');
        if (!uploadId) {
          throw createInvalidResponseError('initiateMultipartUpload', requestId);
        }
        const parsedBucket = extractXmlText(xml, 'Bucket');
        const parsedKey = extractXmlText(xml, 'Key');
        return {
          bucket: parsedBucket || config.bucket,
          objectKey: parsedKey || objectKey,
          uploadId,
          ...(requestId ? { requestId } : {}),
        };
      },
    );
  }

  async listParts(input: OssListPartsInput): Promise<OssListPartsResult> {
    const config = this.resolveConfig();
    this.assertObjectKey('listParts', input.objectKey);
    this.assertUploadId('listParts', input.uploadId);
    const objectKey = input.objectKey;
    const uploadId = input.uploadId;
    const parts: OssUploadPart[] = [];
    let marker: number | undefined;
    const maxPages = Math.ceil(OSS_MAX_PARTS / this.listPartsPageSize) + 1;

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const pageMarker = marker;
      const page = await this.runWithRetry(
        'listParts',
        { bucket: config.bucket, objectKey },
        async (signal) => {
          const queryEntries: OssQueryEntry[] = [
            { name: 'uploadId', value: uploadId },
            { name: 'max-parts', value: String(this.listPartsPageSize) },
          ];
          if (pageMarker !== undefined) {
            queryEntries.push({
              name: 'part-number-marker',
              value: String(pageMarker),
            });
          }
          const signed = this.buildSignedRequest(config, {
            method: 'GET',
            objectKey,
            query: buildOssQuery(queryEntries),
            signedSubresources: [{ key: 'uploadId', value: uploadId }],
          });
          const response = await this.sendBuffered(signed, signal);
          if (response.statusCode < 200 || response.statusCode >= 300) {
            throw createHttpResponseError(response.statusCode, response.body, response.headers);
          }
          return parseListPartsPage(response.body.toString('utf8'), response.headers, pageMarker);
        },
      );

      if (parts.length + page.parts.length > OSS_MAX_PARTS) {
        throw createInvalidResponseError('listParts');
      }
      parts.push(...page.parts);
      if (!page.isTruncated) {
        marker = undefined;
        break;
      }
      if (page.nextMarker === undefined) {
        throw createInvalidResponseError('listParts');
      }
      marker = page.nextMarker;
    }

    if (marker !== undefined) {
      // 翻页次数超过上限仍未结束，避免无限循环
      throw createInvalidResponseError('listParts');
    }

    parts.sort((left, right) => left.partNumber - right.partNumber);
    for (let index = 1; index < parts.length; index += 1) {
      if (parts[index].partNumber === parts[index - 1].partNumber) {
        throw createInvalidResponseError('listParts');
      }
    }

    return { bucket: config.bucket, objectKey, uploadId, parts };
  }

  async completeMultipartUpload(
    input: OssCompleteMultipartUploadInput,
  ): Promise<OssCompleteMultipartUploadResult> {
    const config = this.resolveConfig();
    this.assertObjectKey('completeMultipartUpload', input.objectKey);
    this.assertUploadId('completeMultipartUpload', input.uploadId);
    const parts = normalizeCompleteParts(input.parts);
    const body = buildCompleteXml(parts);
    const objectKey = input.objectKey;
    const uploadId = input.uploadId;
    return this.runWithRetry(
      'completeMultipartUpload',
      { bucket: config.bucket, objectKey },
      async (signal) => {
        const signed = this.buildSignedRequest(config, {
          method: 'POST',
          objectKey,
          query: buildOssQuery([{ name: 'uploadId', value: uploadId }]),
          signedSubresources: [{ key: 'uploadId', value: uploadId }],
          contentType: 'application/xml',
          body,
        });
        const response = await this.sendBuffered(signed, signal);
        const requestId = headerValue(response.headers, 'x-oss-request-id');
        if (response.statusCode < 200 || response.statusCode >= 300) {
          throw createHttpResponseError(response.statusCode, response.body, response.headers);
        }
        const xml = response.body.toString('utf8');
        const embeddedError = parseOssErrorXml(xml);
        if (embeddedError?.code) {
          const error = new Error(embeddedError.message ?? embeddedError.code) as Error & {
            code?: string;
            requestId?: string;
            status?: number;
          };
          error.code = embeddedError.code;
          const embeddedRequestId = embeddedError.requestId ?? requestId;
          if (embeddedRequestId) error.requestId = embeddedRequestId;
          // Complete 返回 HTTP 200 但响应体内嵌错误时，不伪造 502 状态，避免 0.3 归一化把
          // NoSuchUpload/InvalidPart/AccessDenied 等不可重试错误一律判为可重试；
          // retryable 由 ossCode（如 InternalError/ServiceUnavailable 可重试）与错误文本判定。
          throw error;
        }
        const headerEtag = headerValue(response.headers, 'etag');
        const parsedEtag = extractXmlText(xml, 'ETag');
        const parsedLocation = extractXmlText(xml, 'Location');
        const parsedBucket = extractXmlText(xml, 'Bucket');
        const parsedKey = extractXmlText(xml, 'Key');
        const hashCrc64Ecma = parseHashCrc64Header(response.headers);
        return {
          ...(parsedBucket ? { bucket: parsedBucket } : {}),
          objectKey: parsedKey || objectKey,
          ...(parsedEtag || headerEtag ? { etag: parsedEtag || headerEtag } : {}),
          ...(parsedLocation ? { location: parsedLocation } : {}),
          ...(hashCrc64Ecma ? { hashCrc64Ecma } : {}),
          ...(requestId ? { requestId } : {}),
        };
      },
    );
  }

  async abortMultipartUpload(input: OssAbortMultipartUploadInput): Promise<void> {
    const config = this.resolveConfig();
    this.assertObjectKey('abortMultipartUpload', input.objectKey);
    this.assertUploadId('abortMultipartUpload', input.uploadId);
    const objectKey = input.objectKey;
    const uploadId = input.uploadId;
    await this.runWithRetry(
      'abortMultipartUpload',
      { bucket: config.bucket, objectKey },
      async (signal) => {
        const signed = this.buildSignedRequest(config, {
          method: 'DELETE',
          objectKey,
          query: buildOssQuery([{ name: 'uploadId', value: uploadId }]),
          signedSubresources: [{ key: 'uploadId', value: uploadId }],
        });
        const response = await this.sendBuffered(signed, signal);
        if (response.statusCode >= 200 && response.statusCode < 300) return;
        if (response.statusCode === 404) {
          const { code } = parseErrorDetailsFromResponse(response.body, response.headers);
          if (!code || code === 'NoSuchUpload') return;
        }
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      },
    );
  }

  async listMultipartUploads(
    input: OssListMultipartUploadsInput = {},
  ): Promise<OssListMultipartUploadsResult> {
    const config = this.resolveConfig();
    const maxUploads = input.maxUploads ?? OSS_MAX_UPLOADS_PER_PAGE;
    if (!Number.isInteger(maxUploads) || maxUploads < 1 || maxUploads > OSS_MAX_UPLOADS_PER_PAGE) {
      throw createInputError(
        'listMultipartUploads',
        'upload',
        `maxUploads 必须为 1 到 ${OSS_MAX_UPLOADS_PER_PAGE} 的整数`,
      );
    }
    const queryEntries: OssQueryEntry[] = [{ name: 'uploads' }];
    if (input.prefix) queryEntries.push({ name: 'prefix', value: input.prefix });
    if (input.keyMarker) queryEntries.push({ name: 'key-marker', value: input.keyMarker });
    if (input.uploadIdMarker) {
      queryEntries.push({ name: 'upload-id-marker', value: input.uploadIdMarker });
    }
    queryEntries.push({ name: 'max-uploads', value: String(maxUploads) });
    const query = buildOssQuery(queryEntries);

    return this.runWithRetry('listMultipartUploads', { bucket: config.bucket }, async (signal) => {
      const signed = this.buildSignedRequest(config, {
        method: 'GET',
        query,
        signedSubresources: [{ key: 'uploads' }],
      });
      const response = await this.sendBuffered(signed, signal);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      }
      return parseListMultipartUploadsResponse(
        response.body.toString('utf8'),
        response.headers,
        input,
        maxUploads,
      );
    });
  }

  async headObject(input: OssHeadObjectInput): Promise<OssHeadObjectResult | null> {
    const config = this.resolveConfig();
    this.assertObjectKey('headObject', input.objectKey);
    const objectKey = input.objectKey;
    return this.runWithRetry('headObject', { bucket: config.bucket, objectKey }, async (signal) => {
      const signed = this.buildSignedRequest(config, {
        method: 'HEAD',
        objectKey,
      });
      const response = await this.sendBuffered(signed, signal);
      const requestId = headerValue(response.headers, 'x-oss-request-id');
      if (response.statusCode === 404) {
        const { code } = parseErrorDetailsFromResponse(response.body, response.headers);
        if (!code || code === 'NoSuchKey' || code === 'NoSuchUpload') return null;
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      }
      const contentLength = parseContentLength(headerValue(response.headers, 'content-length'));
      if (contentLength === undefined) {
        throw createInvalidResponseError('headObject', requestId);
      }
      const contentType = headerValue(response.headers, 'content-type');
      const etag = headerValue(response.headers, 'etag');
      const lastModified = headerValue(response.headers, 'last-modified');
      const hashCrc64Ecma = parseHashCrc64Header(response.headers);
      return {
        objectKey,
        contentLength,
        ...(contentType ? { contentType } : {}),
        ...(etag ? { etag } : {}),
        ...(lastModified ? { lastModified } : {}),
        ...(hashCrc64Ecma ? { hashCrc64Ecma } : {}),
        ...(requestId ? { requestId } : {}),
      };
    });
  }

  async putObject(input: OssPutObjectInput): Promise<OssPutObjectResult> {
    const config = this.resolveConfig();
    this.assertObjectKey('putObject', input.objectKey);
    const contentType = input.contentType?.trim();
    if (!contentType) {
      throw createInputError('putObject', 'upload', 'OSS Content-Type 不能为空');
    }
    const body =
      typeof input.body === 'string' ? Buffer.from(input.body, 'utf8') : Buffer.from(input.body);
    const objectKey = input.objectKey;
    return this.runWithRetry('putObject', { bucket: config.bucket, objectKey }, async (signal) => {
      const signed = this.buildSignedRequest(config, {
        method: 'PUT',
        objectKey,
        contentType,
        body,
      });
      const response = await this.sendBuffered(signed, signal);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      }
      const etag = headerValue(response.headers, 'etag');
      const hashCrc64Ecma = parseHashCrc64Header(response.headers);
      const requestId = headerValue(response.headers, 'x-oss-request-id');
      return {
        ...(etag ? { etag } : {}),
        ...(hashCrc64Ecma ? { hashCrc64Ecma } : {}),
        ...(requestId ? { requestId } : {}),
      };
    });
  }

  async deleteObject(input: OssDeleteObjectInput): Promise<void> {
    const config = this.resolveConfig();
    this.assertObjectKey('deleteObject', input.objectKey);
    const objectKey = input.objectKey;
    await this.runWithRetry(
      'deleteObject',
      { bucket: config.bucket, objectKey },
      async (signal) => {
        const signed = this.buildSignedRequest(config, { method: 'DELETE', objectKey });
        const response = await this.sendBuffered(signed, signal);
        if (response.statusCode >= 200 && response.statusCode < 300) return;
        if (response.statusCode === 404) {
          const { code } = parseErrorDetailsFromResponse(response.body, response.headers);
          if (!code || code === 'NoSuchKey' || code === 'NoSuchUpload') return;
        }
        throw createHttpResponseError(response.statusCode, response.body, response.headers);
      },
    );
  }

  async getObject(input: OssGetObjectInput): Promise<OssGetObjectResult> {
    const config = this.resolveConfig();
    this.assertObjectKey('getObject', input.objectKey);
    const rangeHeader = buildRangeHeader(input.range);
    const objectKey = input.objectKey;
    return this.runWithRetry('getObject', { bucket: config.bucket, objectKey }, async (signal) => {
      const signed = this.buildSignedRequest(config, {
        method: 'GET',
        objectKey,
        ...(rangeHeader ? { extraHeaders: { Range: rangeHeader } } : {}),
      });
      const response = await this.getTransport().openStream(
        this.toTransportRequest(signed, signal),
      );
      const requestId = headerValue(response.headers, 'x-oss-request-id');
      if (response.statusCode !== 200 && response.statusCode !== 206) {
        let body: Buffer = Buffer.alloc(0);
        try {
          body = await readStreamLimited(response.stream, STREAM_ERROR_BODY_MAX_BYTES);
        } catch {
          response.abort();
        }
        throw createHttpResponseError(response.statusCode, body, response.headers);
      }
      const contentLength = parseContentLength(headerValue(response.headers, 'content-length'));
      const contentType = headerValue(response.headers, 'content-type');
      const etag = headerValue(response.headers, 'etag');
      const contentRange = headerValue(response.headers, 'content-range');
      const lastModified = headerValue(response.headers, 'last-modified');
      const hashCrc64Ecma = parseHashCrc64Header(response.headers);
      const stream = new IdleTimeoutReadable(
        response.stream,
        this.streamIdleTimeoutMs,
        () => response.abort(),
        () => {
          this.log(
            'warn',
            {
              storageType: 'OSS',
              operation: 'getObject',
              bucket: config.bucket,
              objectKey,
              outcome: 'idle_timeout',
              idleTimeoutMs: this.streamIdleTimeoutMs,
            },
            'OSS 响应流空闲超时，已中止读取',
          );
        },
      );
      return {
        stream,
        statusCode: response.statusCode,
        ...(contentLength !== undefined ? { contentLength } : {}),
        ...(contentType ? { contentType } : {}),
        ...(etag ? { etag } : {}),
        ...(contentRange ? { contentRange } : {}),
        ...(lastModified ? { lastModified } : {}),
        ...(hashCrc64Ecma ? { hashCrc64Ecma } : {}),
        ...(requestId ? { requestId } : {}),
      };
    });
  }
}
