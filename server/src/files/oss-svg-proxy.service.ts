import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable, Optional } from '@nestjs/common';
import { File, StorageType } from '@prisma/client';
import { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import {
  ossObjectNotFound,
  ossUploadFailed,
  storageTypeMismatch,
} from '../common/errors/storage-errors';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { redactSensitiveValue } from '../common/logging/redact';
import { RequestWithId } from '../common/middleware/request-id.middleware';
import {
  InjectOssClient,
  type OssClient,
  type OssGetObjectResult,
  type OssHeadObjectResult,
} from '../storage/oss/oss-client.types';
import { buildContentDisposition } from './content-disposition';
import { FILE_CONTENT_SECURITY_POLICY } from './file-preview-policy';
import { parseRangeHeader } from './range';

/** SVG 服务端代理响应 Content-Type（不信任文件记录中的 MIME，固定安全值）。 */
export const OSS_SVG_PROXY_CONTENT_TYPE = 'image/svg+xml';

const DEFAULT_PROXY_FAILURE_MESSAGE = '读取 OSS 文件内容失败，请稍后重试';
const MAX_REQUEST_ID_LENGTH = 128;
const MAX_FILE_ID_LOG_LENGTH = 64;
const MAX_ETAG_LENGTH = 256;

interface ProxyLogContext {
  fileId?: string;
  storageType?: 'LOCAL' | 'OSS';
  requestId?: string;
}

interface LogCompletionInfo {
  method: string;
  status: number;
  bytes?: number;
  durationMs: number;
}

function safeLogString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    return undefined;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return undefined;
  }
  return value;
}

function isSafeHeaderValue(value: string): boolean {
  if (value.length === 0 || value.length > MAX_ETAG_LENGTH) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function readFailureMeta(error: AppException): { ossCode?: string; ossRequestId?: string } {
  const details = error.details;
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    return {};
  }
  const record = details as Record<string, unknown>;
  return {
    ...(typeof record.ossCode === 'string' ? { ossCode: record.ossCode } : {}),
    ...(typeof record.requestId === 'string' ? { ossRequestId: record.requestId } : {}),
  };
}

function toProxyFailure(error: unknown): AppException {
  if (error instanceof AppException) return error;
  return ossUploadFailed(error, { message: DEFAULT_PROXY_FAILURE_MESSAGE });
}

/**
 * 校验 getObject 返回与预期一致（状态码、长度）；不一致时由调用方销毁流并返回友好错误，
 * 避免响应头声明的长度与实际字节流不符。contentLength 缺失时按响应头计算值处理。
 */
function validateGetObjectResult(
  result: OssGetObjectResult,
  expectedStatus: 200 | 206,
  expectedLength: number,
): void {
  if (
    !result ||
    typeof result !== 'object' ||
    !result.stream ||
    typeof (result.stream as { pipe?: unknown }).pipe !== 'function'
  ) {
    throw ossUploadFailed(undefined, { message: DEFAULT_PROXY_FAILURE_MESSAGE });
  }
  if (result.statusCode !== expectedStatus) {
    throw ossUploadFailed(undefined, { message: DEFAULT_PROXY_FAILURE_MESSAGE });
  }
  if (result.contentLength !== undefined && result.contentLength !== expectedLength) {
    throw ossUploadFailed(undefined, { message: DEFAULT_PROXY_FAILURE_MESSAGE });
  }
}

function isPrematureCloseError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { code?: unknown }).code === 'ERR_STREAM_PREMATURE_CLOSE';
}

/**
 * OSS SVG 服务端流式代理（阶段 7.4）：
 * - 仅处理文件记录为 OSS 且被预览策略判定为 SVG 的文件（复用 isSvgFile 的扩展名/原始文件名/MIME/svgz 规则）；
 * - 对象键只取自数据库记录 storageKey，绝不接受客户端传入的对象键；
 * - 通过服务端 OSS 客户端 HeadObject 获取实际大小/ETag，再 GetObject 流式读取（支持 Range），
 *   不把整个对象读入内存，客户端断开时销毁 OSS 流；
 * - 输出与本地一致的安全响应头（CSP sandbox、nosniff、private, no-store、Accept-Ranges、ETag）
 *   与 Content-Type: image/svg+xml，支持 200/206/304/416 与 HEAD；
 * - 对象缺失映射 OSS_OBJECT_NOT_FOUND/404，不可达映射 OSS_UPLOAD_FAILED/502（脱敏）；
 *   日志仅记录 fileId/storageType/requestId/结果/错误码等安全字段，不记录对象键、Bucket、签名 URL 或凭证。
 */
@Injectable()
export class OssSvgProxyService {
  constructor(
    @InjectOssClient() private readonly ossClient: OssClient,
    @Optional() private readonly logger?: PinoLogger,
  ) {
    this.logger?.setContext(OssSvgProxyService.name);
  }

  private createLogContext(req: Request, file: File): ProxyLogContext {
    const context: ProxyLogContext = {};
    const fileId = safeLogString(file.id?.toString(), MAX_FILE_ID_LOG_LENGTH);
    if (fileId !== undefined) context.fileId = fileId;
    if (file.storageType === StorageType.LOCAL || file.storageType === StorageType.OSS) {
      context.storageType = file.storageType;
    }
    const requestId = safeLogString((req as Partial<RequestWithId>).id, MAX_REQUEST_ID_LENGTH);
    if (requestId !== undefined) context.requestId = requestId;
    return context;
  }

  private resolveProxyEtag(head: OssHeadObjectResult, file: File, actualSize: number): string {
    const raw = typeof head.etag === 'string' ? head.etag.trim() : '';
    if (raw.length > 0 && isSafeHeaderValue(raw)) return raw;
    return `"${file.id.toString()}-${actualSize}"`;
  }

  private applyBaseHeaders(res: Response, etag: string): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', FILE_CONTENT_SECURITY_POLICY);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('ETag', etag);
    res.setHeader('Accept-Ranges', 'bytes');
  }

  private logCompletion(context: ProxyLogContext, info: LogCompletionInfo): void {
    if (!this.logger?.debug) return;
    this.logger.debug(
      redactSensitiveValue({
        operation: 'proxySvg',
        storageType: context.storageType ?? 'OSS',
        ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
        ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
        method: info.method,
        status: info.status,
        ...(info.bytes !== undefined ? { bytes: info.bytes } : {}),
        outcome: 'success',
        durationMs: info.durationMs,
      }),
      'OSS SVG 服务端代理完成',
    );
  }

  private logFailure(
    context: ProxyLogContext,
    error: AppException,
    startedAt: number,
    stage: 'headObject' | 'getObject' | 'stream',
    extra: Record<string, unknown> = {},
  ): void {
    if (!this.logger?.error) return;
    const meta = readFailureMeta(error);
    this.logger.error(
      redactSensitiveValue({
        operation: 'proxySvg',
        storageType: context.storageType ?? 'OSS',
        ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
        ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
        stage,
        ...extra,
        outcome: 'failure',
        errorCode: error.code,
        ...(meta.ossCode !== undefined ? { ossCode: meta.ossCode } : {}),
        ...(meta.ossRequestId !== undefined ? { ossRequestId: meta.ossRequestId } : {}),
        reason: sanitizeLogErrorReason(error),
        durationMs: Date.now() - startedAt,
      }),
      'OSS SVG 服务端代理失败',
    );
  }

  private logAborted(context: ProxyLogContext, method: string, startedAt: number): void {
    if (!this.logger?.debug) return;
    this.logger.debug(
      redactSensitiveValue({
        operation: 'proxySvg',
        storageType: context.storageType ?? 'OSS',
        ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
        ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
        method,
        outcome: 'aborted',
        durationMs: Date.now() - startedAt,
      }),
      '客户端断开连接，已中止 OSS SVG 代理读取',
    );
  }

  private logSizeMismatch(context: ProxyLogContext, dbSize: number, remoteSize: number): void {
    if (!this.logger?.warn) return;
    this.logger.warn(
      redactSensitiveValue({
        operation: 'proxySvg',
        storageType: context.storageType ?? 'OSS',
        ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
        ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
        dbSize,
        remoteSize,
        outcome: 'warning',
      }),
      'OSS 文件对象大小与数据库记录不一致，按 OSS 实际大小处理',
    );
  }

  /** 代理单个 OSS SVG 文件的 /content 请求。 */
  async serveSvg(req: Request, res: Response, file: File): Promise<void> {
    const startedAt = Date.now();
    const context = this.createLogContext(req, file);
    if (file.storageType !== StorageType.OSS) {
      throw storageTypeMismatch();
    }
    const objectKey = file.storageKey;

    let head: OssHeadObjectResult | null;
    try {
      head = await this.ossClient.headObject({ objectKey });
    } catch (error) {
      const failure = toProxyFailure(error);
      this.logFailure(context, failure, startedAt, 'headObject');
      throw failure;
    }
    if (!head) {
      const failure = ossObjectNotFound();
      this.logFailure(context, failure, startedAt, 'headObject');
      throw failure;
    }
    if (!Number.isSafeInteger(head.contentLength) || head.contentLength < 0) {
      const failure = ossUploadFailed(undefined, { message: DEFAULT_PROXY_FAILURE_MESSAGE });
      this.logFailure(context, failure, startedAt, 'headObject');
      throw failure;
    }

    const actualSize = head.contentLength;
    const dbSize = Number(file.size);
    if (Number.isSafeInteger(dbSize) && dbSize !== actualSize) {
      this.logSizeMismatch(context, dbSize, actualSize);
    }

    if (res.destroyed || res.writableEnded) {
      this.logAborted(context, req.method, startedAt);
      return;
    }

    const etag = this.resolveProxyEtag(head, file, actualSize);
    const rawRange: unknown = req.headers.range;
    const rangeSource = typeof rawRange === 'string' ? rawRange : undefined;
    const parsedRange = parseRangeHeader(rangeSource, actualSize);

    if (parsedRange.kind === 'unsatisfiable') {
      this.applyBaseHeaders(res, etag);
      res.setHeader('Content-Range', `bytes */${actualSize}`);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(416).json({
        code: ErrorCode.RANGE_NOT_SATISFIABLE,
        message: '请求的范围无法满足',
      });
      this.logCompletion(context, {
        method: req.method,
        status: 416,
        durationMs: Date.now() - startedAt,
      });
      return;
    }

    if (
      parsedRange.kind === 'none' &&
      typeof req.headers['if-none-match'] === 'string' &&
      req.headers['if-none-match'] === etag
    ) {
      this.applyBaseHeaders(res, etag);
      res.status(304).end();
      this.logCompletion(context, {
        method: req.method,
        status: 304,
        durationMs: Date.now() - startedAt,
      });
      return;
    }

    const status: 200 | 206 = parsedRange.kind === 'range' ? 206 : 200;
    const start = parsedRange.kind === 'range' ? parsedRange.start : undefined;
    const end = parsedRange.kind === 'range' ? parsedRange.end : undefined;
    const contentLength = parsedRange.kind === 'range' ? parsedRange.length : actualSize;
    const isHead = req.method === 'HEAD';

    let ossResult: OssGetObjectResult | undefined;
    if (!isHead && contentLength > 0) {
      try {
        ossResult = await this.ossClient.getObject({
          objectKey,
          ...(start !== undefined && end !== undefined ? { range: { start, end } } : {}),
        });
        validateGetObjectResult(ossResult, status, contentLength);
      } catch (error) {
        if (ossResult !== undefined && !ossResult.stream.destroyed) {
          ossResult.stream.destroy();
        }
        const failure = toProxyFailure(error);
        this.logFailure(context, failure, startedAt, 'getObject');
        throw failure;
      }
      if (res.destroyed || res.writableEnded) {
        if (!ossResult.stream.destroyed) ossResult.stream.destroy();
        this.logAborted(context, req.method, startedAt);
        return;
      }
    }

    this.applyBaseHeaders(res, etag);
    res.setHeader('Content-Type', OSS_SVG_PROXY_CONTENT_TYPE);
    res.setHeader('Content-Disposition', buildContentDisposition('inline', file.originalName));
    if (parsedRange.kind === 'range') {
      res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${actualSize}`);
    }
    res.setHeader('Content-Length', String(contentLength));
    res.status(status);

    if (isHead || contentLength === 0) {
      res.end();
      this.logCompletion(context, {
        method: req.method,
        status,
        durationMs: Date.now() - startedAt,
      });
      return;
    }

    await this.pipeOssStream(
      req,
      res,
      ossResult!.stream,
      context,
      status,
      contentLength,
      startedAt,
    );
  }

  private async pipeOssStream(
    req: Request,
    res: Response,
    stream: Readable,
    context: ProxyLogContext,
    status: 200 | 206,
    contentLength: number,
    startedAt: number,
  ): Promise<void> {
    let clientAborted = false;
    const abortStream = (): void => {
      if (!stream.destroyed) stream.destroy();
    };
    const onResponseClose = (): void => {
      if (!res.writableFinished) {
        clientAborted = true;
        abortStream();
      }
    };
    const onRequestAborted = (): void => {
      clientAborted = true;
      abortStream();
    };
    res.once('close', onResponseClose);
    req.once('aborted', onRequestAborted);

    try {
      await pipeline(stream, res);
      if (clientAborted) {
        this.logAborted(context, req.method, startedAt);
        return;
      }
      this.logCompletion(context, {
        method: req.method,
        status,
        bytes: contentLength,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      abortStream();
      const clientDisconnected =
        clientAborted || (isPrematureCloseError(error) && res.destroyed && !res.writableFinished);
      if (clientDisconnected) {
        this.logAborted(context, req.method, startedAt);
      } else {
        const failure = toProxyFailure(error);
        this.logFailure(context, failure, startedAt, 'stream', {
          method: req.method,
          status,
        });
      }
      if (!res.destroyed && !res.writableEnded) {
        res.destroy();
      }
    } finally {
      res.removeListener('close', onResponseClose);
      req.removeListener('aborted', onRequestAborted);
    }
  }
}
