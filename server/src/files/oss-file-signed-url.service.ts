import { Injectable, Optional } from '@nestjs/common';
import { StorageType } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../common/errors/app.exception';
import {
  ossSignFailed,
  storageNotConfigured,
  storageTypeMismatch,
} from '../common/errors/storage-errors';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { redactSensitiveValue } from '../common/logging/redact';
import { AppConfigService } from '../config/app-config.service';
import { OSS_OBJECT_KEY_STORAGE_MAX_LENGTH } from '../storage/oss/oss-object-key';
import { isValidOssObjectKey } from '../storage/oss/oss-protocol';
import {
  InjectOssSignedUrlSigner,
  type OssSignedUrlInput,
  type OssSignedUrlPurpose,
  type OssSignedUrlSigner,
} from '../storage/oss/oss-signed-url';
import { validateOriginalFileName } from './file-utils';

const MAX_SIGNED_URL_LENGTH = 8192;
const MAX_REQUEST_ID_LENGTH = 128;
const MAX_FILE_ID_LOG_LENGTH = 64;
const DEFAULT_SIGN_FAILED_MESSAGE = '生成 OSS 文件访问地址失败，请稍后重试';
const OSS_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/** 签名 URL 生成所需的文件记录字段（兼容 Prisma File 记录，不读取/暴露存储路径）。 */
export interface SignedUrlFileRecord {
  id?: bigint | string | number;
  storageType: StorageType;
  storageKey: string;
  originalName: string;
  mimeType?: string | null;
  extension?: string | null;
}

export interface CreateFileSignedUrlOptions {
  /** HTTP 请求 ID，仅用于脱敏日志关联，不进入 URL 或响应。 */
  requestId?: string;
}

export interface FileSignedUrlResult {
  url: string;
  expiresAt: string;
}

interface LogContext {
  fileId?: string;
  storageType?: 'LOCAL' | 'OSS';
  objectKey?: string;
  purpose?: OssSignedUrlPurpose;
  requestId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isStorageTypeValue(value: unknown): value is 'LOCAL' | 'OSS' {
  return value === StorageType.LOCAL || value === StorageType.OSS;
}

function invalidSignedUrlInput(message: string): AppException {
  return ossSignFailed(undefined, { message });
}

function safeLogString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    return undefined;
  }
  if (hasControlChars(value)) return undefined;
  return value;
}

function resolveFileIdForLog(file: Record<string, unknown>): string | undefined {
  const id = file.id;
  if (typeof id === 'bigint') return id.toString();
  if (typeof id === 'number' && Number.isSafeInteger(id)) return String(id);
  return safeLogString(id, MAX_FILE_ID_LOG_LENGTH);
}

function tryResolveLogObjectKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (
    value.length === 0 ||
    value.length > OSS_OBJECT_KEY_STORAGE_MAX_LENGTH ||
    value.includes('*') ||
    value.includes('\\') ||
    !isValidOssObjectKey(value)
  ) {
    return undefined;
  }
  return value;
}

/**
 * 校验文件记录对应的 OSS 对象键：
 * 非空、长度不超过 files.storage_key 上限、无通配符/反斜杠/路径穿越/查询与片段/控制字符。
 */
function resolveObjectKey(raw: unknown): string {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.trim().length === 0 ||
    raw.length > OSS_OBJECT_KEY_STORAGE_MAX_LENGTH ||
    raw.includes('*') ||
    raw.includes('\\') ||
    !isValidOssObjectKey(raw)
  ) {
    throw invalidSignedUrlInput('OSS 对象键不合法，无法生成签名地址');
  }
  return raw;
}

/** 校验原始文件名安全（禁止空名、控制字符/CRLF、路径分隔符与超长，保留中文与重命名序号）。 */
function resolveOriginalName(raw: unknown): string {
  if (typeof raw !== 'string' || validateOriginalFileName(raw) !== null) {
    throw invalidSignedUrlInput('文件原始名称不合法，无法生成签名地址');
  }
  return raw;
}

/** 校验并返回签名 URL 必须使用的 HTTPS 域名 origin（CDN 优先，未配置时回退自定义域名）。 */
function resolveSignedUrlDomainOrigin(signedUrlDomain: unknown): string {
  const raw = typeof signedUrlDomain === 'string' ? signedUrlDomain.trim() : '';
  if (raw.length === 0) {
    throw storageNotConfigured();
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw storageNotConfigured();
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname.length === 0 ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    throw storageNotConfigured();
  }
  return parsed.origin;
}

function resolveSignerResult(raw: unknown): FileSignedUrlResult {
  if (!isRecord(raw)) {
    throw invalidSignedUrlInput(DEFAULT_SIGN_FAILED_MESSAGE);
  }
  const { url, expiresAt } = raw;
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_SIGNED_URL_LENGTH) {
    throw invalidSignedUrlInput('生成的 OSS 访问地址不合法');
  }
  const expiresMs = typeof expiresAt === 'string' ? Date.parse(expiresAt) : Number.NaN;
  if (
    typeof expiresAt !== 'string' ||
    !Number.isFinite(expiresMs) ||
    new Date(expiresMs).toISOString() !== expiresAt
  ) {
    throw invalidSignedUrlInput('生成的 OSS 访问地址过期时间不合法');
  }
  return { url, expiresAt };
}

/** 防御性校验签名器返回的地址必须为 HTTPS 且 Host/Origin 与生效的签名域名一致。 */
function assertUrlMatchesSignedUrlDomain(url: string, expectedOrigin: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw invalidSignedUrlInput('生成的 OSS 访问地址不合法');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.origin !== expectedOrigin
  ) {
    throw invalidSignedUrlInput('生成的 OSS 访问地址域名不符合配置');
  }
}

function toSignedUrlError(error: unknown): AppException {
  if (error instanceof AppException) return error;
  return ossSignFailed(undefined, { message: DEFAULT_SIGN_FAILED_MESSAGE });
}

function readFailureMeta(error: AppException): { ossCode?: string; ossRequestId?: string } {
  if (!isRecord(error.details)) return {};
  const { ossCode, requestId } = error.details;
  return {
    ...(typeof ossCode === 'string' && OSS_CODE_PATTERN.test(ossCode) ? { ossCode } : {}),
    ...(typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)
      ? { ossRequestId: requestId }
      : {}),
  };
}

/**
 * 文件级 OSS 签名 URL 业务服务（阶段 7.1）：
 * - 复用 0.5 的 OssSignedUrlSigner（STS 临时凭证签名，不接触永久 AccessKey/Secret）；
 * - 仅允许 OSS 文件，按文件记录 storageKey（对象键）生成预览/下载短期签名地址；
 * - Host 必须为 HTTPS 签名域名（OSS_CDN_DOMAIN，未配置时回退 OSS_CUSTOM_DOMAIN）；
 *   有效期默认取 OSS_SIGNED_URL_TTL_SECONDS，
 *   若 STS 临时凭证剩余有效期更短，由签名器截断并返回实际 expiresAt；
 * - preview 使用 inline，download 使用 attachment + RFC 5987 编码的原始文件名（保留中文与重命名名称）；
 * - 不携带 response-content-type（真实 OSS 对 GET 拒绝该参数），Content-Type 由上传时对象 MIME 决定；
 *   无法内联的预览类型由调用方以 download（attachment）强制附件，防止浏览器内联执行；
 * - 文件名/对象键/用途校验失败、编码或签名失败统一映射为脱敏的 OSS_SIGN_FAILED；
 * - 结构化日志仅记录 fileId/storageType/purpose/outcome 等安全字段，绝不记录签名 URL、查询参数或凭证。
 */
@Injectable()
export class OssFileSignedUrlService {
  constructor(
    @InjectOssSignedUrlSigner() private readonly signer: OssSignedUrlSigner,
    private readonly config: AppConfigService,
    @Optional() private readonly logger?: PinoLogger,
  ) {
    this.logger?.setContext(OssFileSignedUrlService.name);
  }

  private logSuccess(context: LogContext, expiresAt: string, durationMs: number): void {
    if (!this.logger?.debug) return;
    const fields = redactSensitiveValue({
      storageType: context.storageType ?? 'OSS',
      operation: 'createSignedUrl',
      ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
      ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
      ...(context.purpose !== undefined ? { purpose: context.purpose } : {}),
      ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
      expiresAt,
      outcome: 'success',
      durationMs,
    });
    this.logger.debug(fields, '生成 OSS 文件签名地址成功');
  }

  private logFailure(context: LogContext, error: AppException, durationMs: number): void {
    if (!this.logger?.error) return;
    const meta = readFailureMeta(error);
    const fields = redactSensitiveValue({
      ...(context.storageType !== undefined ? { storageType: context.storageType } : {}),
      operation: 'createSignedUrl',
      ...(context.fileId !== undefined ? { fileId: context.fileId } : {}),
      ...(context.objectKey !== undefined ? { objectKey: context.objectKey } : {}),
      ...(context.purpose !== undefined ? { purpose: context.purpose } : {}),
      ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
      outcome: 'failure',
      errorCode: error.code,
      ...(meta.ossCode !== undefined ? { ossCode: meta.ossCode } : {}),
      ...(meta.ossRequestId !== undefined ? { ossRequestId: meta.ossRequestId } : {}),
      // 仅记录已归一化/脱敏的业务异常提示，不把底层异常原文写入日志
      reason: sanitizeLogErrorReason(error),
      durationMs,
    });
    this.logger.error(fields, '生成 OSS 文件签名地址失败');
  }

  /**
   * 为 OSS 文件生成短期预览/下载签名 URL。
   * 返回的 expiresAt 为实际过期时间（ISO 8601 UTC）：取 OSS_SIGNED_URL_TTL_SECONDS 与
   * STS 临时凭证到期时间中较早者。
   */
  async createSignedUrlForFile(
    file: SignedUrlFileRecord,
    purpose: OssSignedUrlPurpose,
    options: CreateFileSignedUrlOptions = {},
  ): Promise<FileSignedUrlResult> {
    const startedAt = Date.now();
    const context: LogContext = {};
    const resolvedOptions: CreateFileSignedUrlOptions =
      typeof options === 'object' && options !== null ? options : {};
    context.requestId = safeLogString(resolvedOptions.requestId, MAX_REQUEST_ID_LENGTH);

    try {
      if (!isRecord(file)) {
        throw invalidSignedUrlInput('文件记录不合法，无法生成签名地址');
      }
      context.fileId = resolveFileIdForLog(file);
      if (isStorageTypeValue(file.storageType)) {
        context.storageType = file.storageType;
      }
      if (file.storageType !== StorageType.OSS) {
        throw storageTypeMismatch();
      }
      if (purpose !== 'preview' && purpose !== 'download') {
        throw invalidSignedUrlInput('签名 URL 用途不合法');
      }
      context.purpose = purpose;

      const objectKey = resolveObjectKey(file.storageKey);
      context.objectKey = objectKey;
      const originalName = resolveOriginalName(file.originalName);
      const signedUrlDomainOrigin = resolveSignedUrlDomainOrigin(this.config?.ossSignedUrlDomain);

      const ttlSeconds = this.config?.ossSignedUrlTtlSeconds;
      // 不传 contentType：真实 OSS 对 GET 拒绝 response-content-type（400 InvalidRequest，
      // x-oss-ec 0017-00000902），响应 Content-Type 由上传时写入的对象 MIME 决定；
      // download 仍通过 response-content-disposition=attachment 强制附件，preview 为 inline。
      const signerInput: OssSignedUrlInput = {
        objectKey,
        purpose,
        fileName: originalName,
        ...(ttlSeconds !== undefined ? { ttlSeconds } : {}),
      };

      const result = resolveSignerResult(await this.signer.createSignedUrl(signerInput));
      assertUrlMatchesSignedUrlDomain(result.url, signedUrlDomainOrigin);
      this.logSuccess(context, result.expiresAt, Date.now() - startedAt);
      return result;
    } catch (error) {
      const failure = toSignedUrlError(error);
      if (isRecord(file) && file.storageType === StorageType.OSS) {
        context.objectKey ??= tryResolveLogObjectKey(file.storageKey);
      }
      this.logFailure(context, failure, Date.now() - startedAt);
      throw failure;
    }
  }
}
