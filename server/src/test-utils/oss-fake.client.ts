import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createOssClientError } from '../storage/oss/oss-client.errors';
import {
  type OssAbortMultipartUploadInput,
  type OssClient,
  type OssClientOperation,
  type OssCompleteMultipartUploadInput,
  type OssCompleteMultipartUploadResult,
  type OssDeleteObjectInput,
  type OssGetObjectInput,
  type OssGetObjectResult,
  type OssHeadObjectInput,
  type OssHeadObjectResult,
  type OssInitiateMultipartUploadInput,
  type OssInitiateMultipartUploadResult,
  type OssListMultipartUploadsInput,
  type OssListMultipartUploadsResult,
  type OssListPartsInput,
  type OssListPartsResult,
  type OssMultipartUploadSummary,
  type OssPutObjectInput,
  type OssPutObjectResult,
  type OssUploadPart,
  OSS_MAX_UPLOADS_PER_PAGE,
} from '../storage/oss/oss-client.types';
import { isValidOssObjectKey } from '../storage/oss/oss-protocol';

export interface OssFakePutObjectMetadata {
  etag?: string;
  hashCrc64Ecma?: string;
  lastModified?: string;
}

export interface OssFakeClientOptions {
  bucket?: string;
  /** listMultipartUploads 未传 maxUploads 时使用的单页大小（1–1000，默认 1000）。 */
  defaultMaxUploads?: number;
  now?: () => Date;
  /** 自定义 putObject 生成的对象元数据（如 x-oss-hash-crc64ecma），便于 0 字节/CRC64 完成校验测试。 */
  putObjectMetadata?: (input: OssPutObjectInput, content: Buffer) => OssFakePutObjectMetadata;
}

export interface OssFakeFailure {
  /** 失败类型：默认 oss-error；timeout 模拟请求超时；network 模拟网络错误。 */
  kind?: 'oss-error' | 'timeout' | 'network';
  /** OSS 错误码（oss-error/network 使用），如 NoSuchUpload、AccessDenied、ServiceUnavailable。 */
  code?: string;
  /** 底层错误文本（仅供错误归一化/脱敏测试使用）。 */
  message?: string;
  requestId?: string;
  status?: number;
  /** 覆盖错误归一化得到的 retryable 判断。 */
  retryable?: boolean;
  /** 仅对指定 objectKey 的调用生效。 */
  objectKey?: string;
  /** 仅对指定 uploadId 的调用生效。 */
  uploadId?: string;
  /** failNext 时生效次数（默认 1）。 */
  times?: number;
}

export interface OssFakeCall {
  operation: OssClientOperation;
  objectKey?: string;
  uploadId?: string;
  /** 调用入参原始引用，供断言请求参数。 */
  input: unknown;
}

export interface OssFakeObjectSeed {
  objectKey: string;
  content?: Buffer | Uint8Array | string;
  contentLength?: number;
  contentType?: string;
  etag?: string;
  hashCrc64Ecma?: string;
  lastModified?: string;
}

export interface OssFakePartSeed {
  partNumber: number;
  etag: string;
  size: number;
  lastModified?: string;
  /** 可选内容，用于 complete 后拼接 getObject 流内容。 */
  content?: Buffer | Uint8Array | string;
}

export interface OssFakeMultipartUploadSeed {
  objectKey: string;
  uploadId?: string;
  contentType?: string;
  initiated?: string;
  parts?: OssFakePartSeed[];
  /** complete 后对象 ETag；缺省按内容生成带引号小写 MD5 样式 ETag。 */
  completeEtag?: string;
  /** complete 后对象的 x-oss-hash-crc64ecma 值。 */
  hashCrc64Ecma?: string;
}

interface FakeObjectRecord {
  objectKey: string;
  content: Buffer;
  contentLength: number;
  contentType?: string;
  etag?: string;
  hashCrc64Ecma?: string;
  lastModified?: string;
}

interface FakePartRecord {
  partNumber: number;
  etag: string;
  size: number;
  lastModified?: string;
  content?: Buffer;
}

interface FakeUploadRecord {
  bucket: string;
  objectKey: string;
  uploadId: string;
  contentType: string;
  initiated: string;
  parts: Map<number, FakePartRecord>;
  completeEtag?: string;
  hashCrc64Ecma?: string;
}

interface QueuedFailure {
  operation: OssClientOperation;
  failure: OssFakeFailure;
  remaining: number;
}

interface FailureContext {
  objectKey?: string;
  uploadId?: string;
}

function toBuffer(value: Buffer | Uint8Array | string | undefined): Buffer {
  if (value === undefined) return Buffer.alloc(0);
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  return Buffer.from(value);
}

function md5Hex(content: Buffer): string {
  return createHash('md5').update(content).digest('hex');
}

function quotedEtag(content: Buffer): string {
  return `"${md5Hex(content)}"`;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function defaultStatusForOssCode(code: string): number {
  switch (code) {
    case 'NoSuchKey':
    case 'NoSuchUpload':
    case 'NoSuchBucket':
    case 'NoSuchVersion':
      return 404;
    case 'AccessDenied':
    case 'InvalidAccessKeyId':
    case 'SignatureDoesNotMatch':
      return 403;
    case 'InvalidRange':
      return 416;
    case 'ServiceUnavailable':
    case 'SlowDown':
    case 'InternalError':
      return 503;
    case 'TooManyRequests':
    case 'Throttling':
      return 429;
    case 'RequestTimeout':
      return 408;
    default:
      return 400;
  }
}

function buildSyntheticFailureError(failure: OssFakeFailure, requestId?: string): Error {
  const kind = failure.kind ?? 'oss-error';
  if (kind === 'timeout') {
    return new Error(failure.message ?? 'Request timed out');
  }
  if (kind === 'network') {
    const code = failure.code ?? 'ECONNRESET';
    const error = new Error(failure.message ?? `Network error (${code})`) as Error & {
      code?: string;
    };
    error.code = code;
    return error;
  }
  const code = failure.code ?? 'InternalError';
  const status = failure.status ?? defaultStatusForOssCode(code);
  const error = new Error(failure.message ?? `${code}: simulated OSS error`) as Error & {
    code?: string;
    requestId?: string;
    status?: number;
  };
  error.code = code;
  error.status = status;
  const resolvedRequestId = failure.requestId ?? requestId;
  if (resolvedRequestId) error.requestId = resolvedRequestId;
  return error;
}

function createBufferReadStream(buffer: Buffer): Readable {
  return new Readable({
    read() {
      this.push(buffer);
      this.push(null);
    },
  });
}

/**
 * 可复用的 OSS 服务端客户端测试替身：
 * - 纯内存实现，不依赖真实网络、AccessKey 或 endpoint；
 * - 支持分页（listMultipartUploads 按 Marker 分页；listParts 可承载 >1000 片）、NoSuchUpload、
 *   对象缺失、超时、网络/OSS 失败注入与调用记录；
 * - 错误通过 0.3 归一化并抛出与真实客户端一致的 OssClientError。
 */
export class OssFakeClient implements OssClient {
  public readonly bucket: string;
  public readonly calls: OssFakeCall[] = [];

  private readonly defaultMaxUploads: number;
  private readonly now: () => Date;
  private readonly putObjectMetadata?: (
    input: OssPutObjectInput,
    content: Buffer,
  ) => OssFakePutObjectMetadata;
  private readonly objects = new Map<string, FakeObjectRecord>();
  private readonly uploads = new Map<string, FakeUploadRecord>();
  private readonly queuedFailures: QueuedFailure[] = [];
  private readonly persistentFailures = new Map<OssClientOperation, OssFakeFailure>();
  private requestSeq = 0;
  private uploadSeq = 0;

  constructor(options: OssFakeClientOptions = {}) {
    this.bucket = options.bucket ?? 'fake-oss-bucket';
    const maxUploads = options.defaultMaxUploads ?? OSS_MAX_UPLOADS_PER_PAGE;
    if (!Number.isInteger(maxUploads) || maxUploads < 1 || maxUploads > OSS_MAX_UPLOADS_PER_PAGE) {
      throw new RangeError(`defaultMaxUploads 必须为 1 到 ${OSS_MAX_UPLOADS_PER_PAGE} 的整数`);
    }
    this.defaultMaxUploads = maxUploads;
    this.now = options.now ?? (() => new Date());
    this.putObjectMetadata = options.putObjectMetadata;
  }

  // ===== 测试控制 =====

  /** 清空对象、上传任务、失败注入、调用记录与计数器。 */
  reset(): void {
    this.objects.clear();
    this.uploads.clear();
    this.queuedFailures.length = 0;
    this.persistentFailures.clear();
    this.calls.length = 0;
    this.requestSeq = 0;
    this.uploadSeq = 0;
  }

  resetCalls(): void {
    this.calls.length = 0;
  }

  clearFailures(): void {
    this.queuedFailures.length = 0;
    this.persistentFailures.clear();
  }

  /** 下一次满足匹配条件的调用失败一次（或 times 次）。 */
  failNext(operation: OssClientOperation, failure: OssFakeFailure): this {
    const times = failure.times ?? 1;
    if (!Number.isInteger(times) || times < 1) {
      throw new RangeError('times 必须为正整数');
    }
    this.queuedFailures.push({ operation, failure, remaining: times });
    return this;
  }

  /** 为某操作设置持续失败；传 null 清除。 */
  setFailure(operation: OssClientOperation, failure: OssFakeFailure | null): this {
    if (failure === null) {
      this.persistentFailures.delete(operation);
    } else {
      this.persistentFailures.set(operation, failure);
    }
    return this;
  }

  /** 写入/覆盖对象（供只读、预览、CRC 校验等场景测试）。 */
  seedObject(seed: OssFakeObjectSeed): this {
    if (!isValidOssObjectKey(seed.objectKey)) {
      throw new Error('seedObject 的 objectKey 不合法');
    }
    const content = toBuffer(seed.content);
    this.objects.set(seed.objectKey, {
      objectKey: seed.objectKey,
      content,
      contentLength: seed.contentLength ?? content.length,
      ...(seed.contentType ? { contentType: seed.contentType } : {}),
      etag: seed.etag ?? quotedEtag(content),
      ...(seed.hashCrc64Ecma ? { hashCrc64Ecma: seed.hashCrc64Ecma } : {}),
      lastModified: seed.lastModified ?? this.now().toISOString(),
    });
    return this;
  }

  /** 预置一个未完成的分片上传任务（可含任意数量分片），返回 uploadId。 */
  seedMultipartUpload(seed: OssFakeMultipartUploadSeed): string {
    if (!isValidOssObjectKey(seed.objectKey)) {
      throw new Error('seedMultipartUpload 的 objectKey 不合法');
    }
    const uploadId = seed.uploadId ?? this.nextUploadId();
    if (this.uploads.has(uploadId)) {
      throw new Error('seedMultipartUpload 的 uploadId 已存在');
    }
    const parts = new Map<number, FakePartRecord>();
    for (const part of seed.parts ?? []) {
      parts.set(part.partNumber, {
        partNumber: part.partNumber,
        etag: part.etag,
        size: part.size,
        ...(part.lastModified ? { lastModified: part.lastModified } : {}),
        ...(part.content !== undefined ? { content: toBuffer(part.content) } : {}),
      });
    }
    this.uploads.set(uploadId, {
      bucket: this.bucket,
      objectKey: seed.objectKey,
      uploadId,
      contentType: seed.contentType ?? 'application/octet-stream',
      initiated: seed.initiated ?? this.now().toISOString(),
      parts,
      ...(seed.completeEtag ? { completeEtag: seed.completeEtag } : {}),
      ...(seed.hashCrc64Ecma ? { hashCrc64Ecma: seed.hashCrc64Ecma } : {}),
    });
    return uploadId;
  }

  /** 向已预置的上传任务追加/覆盖分片。 */
  addUploadPart(uploadId: string, part: OssFakePartSeed): this {
    const upload = this.uploads.get(uploadId);
    if (!upload) {
      throw new Error('addUploadPart 找不到指定 uploadId');
    }
    upload.parts.set(part.partNumber, {
      partNumber: part.partNumber,
      etag: part.etag,
      size: part.size,
      ...(part.lastModified ? { lastModified: part.lastModified } : {}),
      ...(part.content !== undefined ? { content: toBuffer(part.content) } : {}),
    });
    return this;
  }

  hasObject(objectKey: string): boolean {
    return this.objects.has(objectKey);
  }

  getStoredObjectContent(objectKey: string): Buffer | undefined {
    return this.objects.get(objectKey)?.content;
  }

  getMultipartUploads(): OssMultipartUploadSummary[] {
    return [...this.uploads.values()]
      .map((upload): OssMultipartUploadSummary => ({
        key: upload.objectKey,
        uploadId: upload.uploadId,
        initiated: upload.initiated,
      }))
      .sort(
        (left, right) =>
          compareText(left.key, right.key) || compareText(left.uploadId, right.uploadId),
      );
  }

  // ===== 内部辅助 =====

  private nextRequestId(): string {
    this.requestSeq += 1;
    return `fake-request-${this.requestSeq}`;
  }

  private nextUploadId(): string {
    this.uploadSeq += 1;
    return `fake-upload-${this.uploadSeq}`;
  }

  private recordCall(operation: OssClientOperation, context: FailureContext, input: unknown): void {
    this.calls.push({
      operation,
      ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
      ...(context.uploadId !== undefined ? { uploadId: context.uploadId } : {}),
      input,
    });
  }

  private failureMatches(failure: OssFakeFailure, context: FailureContext): boolean {
    if (failure.objectKey !== undefined && failure.objectKey !== context.objectKey) {
      return false;
    }
    if (failure.uploadId !== undefined && failure.uploadId !== context.uploadId) {
      return false;
    }
    return true;
  }

  private maybeThrowFailure(operation: OssClientOperation, context: FailureContext): void {
    for (let index = 0; index < this.queuedFailures.length; index += 1) {
      const entry = this.queuedFailures[index];
      if (entry.operation !== operation) continue;
      if (!this.failureMatches(entry.failure, context)) continue;
      entry.remaining -= 1;
      if (entry.remaining <= 0) {
        this.queuedFailures.splice(index, 1);
      }
      this.throwFailure(operation, entry.failure);
    }
    const persistent = this.persistentFailures.get(operation);
    if (persistent && this.failureMatches(persistent, context)) {
      this.throwFailure(operation, persistent);
    }
  }

  private throwFailure(operation: OssClientOperation, failure: OssFakeFailure): never {
    const error = buildSyntheticFailureError(failure, failure.requestId ?? this.nextRequestId());
    throw createOssClientError(operation, error, {
      ...(failure.retryable !== undefined ? { retryable: failure.retryable } : {}),
    });
  }

  private throwNoSuchUpload(operation: OssClientOperation): never {
    const requestId = this.nextRequestId();
    const error = Object.assign(new Error('NoSuchUpload: The specified upload does not exist.'), {
      code: 'NoSuchUpload',
      requestId,
      status: 404,
    });
    throw createOssClientError(operation, error);
  }

  private throwInvalidRange(): never {
    const requestId = this.nextRequestId();
    const error = Object.assign(
      new Error('InvalidRange: The requested range is not satisfiable.'),
      {
        code: 'InvalidRange',
        requestId,
        status: 416,
      },
    );
    throw createOssClientError('getObject', error);
  }

  private findUpload(uploadId: string, objectKey: string): FakeUploadRecord | undefined {
    const upload = this.uploads.get(uploadId);
    if (!upload || upload.objectKey !== objectKey) return undefined;
    return upload;
  }

  // ===== OssClient 实现 =====

  async initiateMultipartUpload(
    input: OssInitiateMultipartUploadInput,
  ): Promise<OssInitiateMultipartUploadResult> {
    await Promise.resolve();
    const context: FailureContext = { objectKey: input.objectKey };
    this.recordCall('initiateMultipartUpload', context, input);
    this.maybeThrowFailure('initiateMultipartUpload', context);
    if (!isValidOssObjectKey(input.objectKey)) {
      throw createOssClientError('initiateMultipartUpload', new Error('Invalid object key'), {
        message: 'OSS 对象键不合法',
        retryable: false,
      });
    }
    const uploadId = this.nextUploadId();
    this.uploads.set(uploadId, {
      bucket: this.bucket,
      objectKey: input.objectKey,
      uploadId,
      contentType: input.contentType || 'application/octet-stream',
      initiated: this.now().toISOString(),
      parts: new Map(),
    });
    return {
      bucket: this.bucket,
      objectKey: input.objectKey,
      uploadId,
      requestId: this.nextRequestId(),
    };
  }

  async listParts(input: OssListPartsInput): Promise<OssListPartsResult> {
    await Promise.resolve();
    const context: FailureContext = {
      objectKey: input.objectKey,
      uploadId: input.uploadId,
    };
    this.recordCall('listParts', context, input);
    this.maybeThrowFailure('listParts', context);
    const upload = this.findUpload(input.uploadId, input.objectKey);
    if (!upload) this.throwNoSuchUpload('listParts');
    const parts: OssUploadPart[] = [...upload.parts.values()]
      .sort((left, right) => left.partNumber - right.partNumber)
      .map((part) => ({
        partNumber: part.partNumber,
        etag: part.etag,
        size: part.size,
        ...(part.lastModified ? { lastModified: part.lastModified } : {}),
      }));
    return {
      bucket: upload.bucket,
      objectKey: upload.objectKey,
      uploadId: upload.uploadId,
      parts,
    };
  }

  async completeMultipartUpload(
    input: OssCompleteMultipartUploadInput,
  ): Promise<OssCompleteMultipartUploadResult> {
    await Promise.resolve();
    const context: FailureContext = {
      objectKey: input.objectKey,
      uploadId: input.uploadId,
    };
    this.recordCall('completeMultipartUpload', context, input);
    this.maybeThrowFailure('completeMultipartUpload', context);
    const upload = this.findUpload(input.uploadId, input.objectKey);
    if (!upload) this.throwNoSuchUpload('completeMultipartUpload');
    if (!Array.isArray(input.parts) || input.parts.length === 0) {
      const requestId = this.nextRequestId();
      const error = Object.assign(new Error('InvalidPart: parts are empty'), {
        code: 'InvalidPart',
        requestId,
        status: 400,
      });
      throw createOssClientError('completeMultipartUpload', error);
    }

    const selectedParts: FakePartRecord[] = [];
    for (const part of input.parts) {
      const stored = upload.parts.get(part.partNumber);
      if (!stored) {
        const requestId = this.nextRequestId();
        const error = Object.assign(
          new Error(`InvalidPart: part ${part.partNumber} does not exist`),
          { code: 'InvalidPart', requestId, status: 400 },
        );
        throw createOssClientError('completeMultipartUpload', error);
      }
      selectedParts.push(stored);
    }
    selectedParts.sort((left, right) => left.partNumber - right.partNumber);
    const contentLength = selectedParts.reduce((sum, part) => sum + part.size, 0);
    const hasAllContent = selectedParts.every((part) => part.content !== undefined);
    const content = hasAllContent
      ? Buffer.concat(selectedParts.map((part) => part.content ?? Buffer.alloc(0)))
      : Buffer.alloc(0);
    const etag =
      upload.completeEtag ??
      quotedEtag(
        hasAllContent
          ? content
          : Buffer.from(`${upload.objectKey}:${selectedParts.map((part) => part.etag).join(',')}`),
      );
    const lastModified = this.now().toISOString();
    this.uploads.delete(upload.uploadId);
    this.objects.set(upload.objectKey, {
      objectKey: upload.objectKey,
      content,
      contentLength,
      contentType: upload.contentType,
      etag,
      ...(upload.hashCrc64Ecma ? { hashCrc64Ecma: upload.hashCrc64Ecma } : {}),
      lastModified,
    });
    return {
      bucket: upload.bucket,
      objectKey: upload.objectKey,
      etag,
      ...(upload.hashCrc64Ecma ? { hashCrc64Ecma: upload.hashCrc64Ecma } : {}),
      requestId: this.nextRequestId(),
    };
  }

  async abortMultipartUpload(input: OssAbortMultipartUploadInput): Promise<void> {
    await Promise.resolve();
    const context: FailureContext = {
      objectKey: input.objectKey,
      uploadId: input.uploadId,
    };
    this.recordCall('abortMultipartUpload', context, input);
    this.maybeThrowFailure('abortMultipartUpload', context);
    const upload = this.findUpload(input.uploadId, input.objectKey);
    if (upload) {
      this.uploads.delete(upload.uploadId);
    }
    // uploadId 不存在或对象键不匹配时按 OSS NoSuchUpload 幂等成功处理
  }

  async listMultipartUploads(
    input: OssListMultipartUploadsInput = {},
  ): Promise<OssListMultipartUploadsResult> {
    await Promise.resolve();
    const context: FailureContext = {};
    this.recordCall('listMultipartUploads', context, input);
    this.maybeThrowFailure('listMultipartUploads', context);
    const maxUploads = input.maxUploads ?? this.defaultMaxUploads;
    if (!Number.isInteger(maxUploads) || maxUploads < 1 || maxUploads > OSS_MAX_UPLOADS_PER_PAGE) {
      throw createOssClientError(
        'listMultipartUploads',
        Object.assign(new Error('InvalidArgument: maxUploads out of range'), {
          code: 'InvalidArgument',
          status: 400,
        }),
        { message: `maxUploads 必须为 1 到 ${OSS_MAX_UPLOADS_PER_PAGE} 的整数`, retryable: false },
      );
    }

    const allUploads = [...this.uploads.values()]
      .map((upload): OssMultipartUploadSummary => ({
        key: upload.objectKey,
        uploadId: upload.uploadId,
        initiated: upload.initiated,
      }))
      .filter((upload) => (input.prefix ? upload.key.startsWith(input.prefix) : true))
      .filter((upload) => {
        if (!input.keyMarker) return true;
        if (upload.key > input.keyMarker) return true;
        if (upload.key < input.keyMarker) return false;
        if (!input.uploadIdMarker) return false;
        return upload.uploadId > input.uploadIdMarker;
      })
      .sort(
        (left, right) =>
          compareText(left.key, right.key) || compareText(left.uploadId, right.uploadId),
      );

    const page = allUploads.slice(0, maxUploads);
    const isTruncated = allUploads.length > maxUploads;
    const last = page[page.length - 1];
    return {
      uploads: page,
      isTruncated,
      ...(isTruncated && last
        ? { nextKeyMarker: last.key, nextUploadIdMarker: last.uploadId }
        : {}),
      maxUploads,
    };
  }

  async headObject(input: OssHeadObjectInput): Promise<OssHeadObjectResult | null> {
    await Promise.resolve();
    const context: FailureContext = { objectKey: input.objectKey };
    this.recordCall('headObject', context, input);
    this.maybeThrowFailure('headObject', context);
    const object = this.objects.get(input.objectKey);
    if (!object) return null;
    return {
      objectKey: object.objectKey,
      contentLength: object.contentLength,
      ...(object.contentType ? { contentType: object.contentType } : {}),
      ...(object.etag ? { etag: object.etag } : {}),
      ...(object.lastModified ? { lastModified: object.lastModified } : {}),
      ...(object.hashCrc64Ecma ? { hashCrc64Ecma: object.hashCrc64Ecma } : {}),
      requestId: this.nextRequestId(),
    };
  }

  async putObject(input: OssPutObjectInput): Promise<OssPutObjectResult> {
    await Promise.resolve();
    const context: FailureContext = { objectKey: input.objectKey };
    this.recordCall('putObject', context, input);
    this.maybeThrowFailure('putObject', context);
    if (!isValidOssObjectKey(input.objectKey)) {
      throw createOssClientError('putObject', new Error('Invalid object key'), {
        message: 'OSS 对象键不合法',
        retryable: false,
      });
    }
    const content = toBuffer(input.body);
    const metadata = this.putObjectMetadata?.(input, content);
    const etag = metadata?.etag ?? quotedEtag(content);
    const lastModified = metadata?.lastModified ?? this.now().toISOString();
    this.objects.set(input.objectKey, {
      objectKey: input.objectKey,
      content,
      contentLength: content.length,
      contentType: input.contentType,
      etag,
      ...(metadata?.hashCrc64Ecma ? { hashCrc64Ecma: metadata.hashCrc64Ecma } : {}),
      lastModified,
    });
    return {
      etag,
      ...(metadata?.hashCrc64Ecma ? { hashCrc64Ecma: metadata.hashCrc64Ecma } : {}),
      requestId: this.nextRequestId(),
    };
  }

  async deleteObject(input: OssDeleteObjectInput): Promise<void> {
    await Promise.resolve();
    const context: FailureContext = { objectKey: input.objectKey };
    this.recordCall('deleteObject', context, input);
    this.maybeThrowFailure('deleteObject', context);
    this.objects.delete(input.objectKey);
  }

  async getObject(input: OssGetObjectInput): Promise<OssGetObjectResult> {
    await Promise.resolve();
    const context: FailureContext = { objectKey: input.objectKey };
    this.recordCall('getObject', context, input);
    this.maybeThrowFailure('getObject', context);
    const object = this.objects.get(input.objectKey);
    if (!object) {
      const requestId = this.nextRequestId();
      const error = Object.assign(new Error('NoSuchKey: The specified key does not exist.'), {
        code: 'NoSuchKey',
        requestId,
        status: 404,
      });
      throw createOssClientError('getObject', error);
    }
    const requestId = this.nextRequestId();
    const base = {
      etag: object.etag,
      contentType: object.contentType,
      lastModified: object.lastModified,
      hashCrc64Ecma: object.hashCrc64Ecma,
      requestId,
    };
    if (!input.range) {
      return {
        stream: createBufferReadStream(object.content),
        statusCode: 200,
        contentLength: object.contentLength,
        ...(base.etag ? { etag: base.etag } : {}),
        ...(base.contentType ? { contentType: base.contentType } : {}),
        ...(base.lastModified ? { lastModified: base.lastModified } : {}),
        ...(base.hashCrc64Ecma ? { hashCrc64Ecma: base.hashCrc64Ecma } : {}),
        requestId,
      };
    }
    const { start, end } = input.range;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end ?? 0) ||
      start < 0 ||
      (end !== undefined && end < start) ||
      object.contentLength === 0 ||
      start >= object.contentLength
    ) {
      this.throwInvalidRange();
    }
    const actualEnd = Math.min(end ?? object.contentLength - 1, object.contentLength - 1);
    const sliceEndExclusive = Math.min(actualEnd + 1, object.content.length);
    const slice = object.content.subarray(start, sliceEndExclusive);
    return {
      stream: createBufferReadStream(slice),
      statusCode: 206,
      contentLength: slice.length,
      contentRange: `bytes ${start}-${actualEnd}/${object.contentLength}`,
      ...(base.etag ? { etag: base.etag } : {}),
      ...(base.contentType ? { contentType: base.contentType } : {}),
      ...(base.lastModified ? { lastModified: base.lastModified } : {}),
      ...(base.hashCrc64Ecma ? { hashCrc64Ecma: base.hashCrc64Ecma } : {}),
      requestId,
    };
  }
}
