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
import { extractExtension, mimeTypeForExtension, validateOriginalFileName } from './file-utils';

const MAX_CONTENT_TYPE_LENGTH = 255;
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
  /**
   * 覆盖 response-content-type（例如 /content 兼容场景强制 application/octet-stream）。
   * 不传时优先使用文件记录 MIME，其次按扩展名映射，未知回退 application/octet-stream。
   */
  contentType?: string;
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

/** 规范化 Content-Type：允许可打印 ASCII（可含参数）且长度受限；非法返回 undefined。 */
function normalizeContentType(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CONTENT_TYPE_LENGTH) return undefined;
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) return undefined;
  }
  return trimmed;
}

/**
 * 解析响应覆盖 Content-Type：
 * 1. 显式覆盖值（非法直接报错，不静默回退）；
 * 2. 文件记录 mimeType（合法时优先）；
 * 3. 文件扩展名（记录 extension，缺省从原始文件名提取）MIME 映射；
 * 4. 未知扩展名回退 application/octet-stream。
 */
function resolveContentType(
  file: SignedUrlFileRecord,
  originalName: string,
  override: unknown,
): string {
  if (override !== undefined) {
    const normalized = normalizeContentType(override);
    if (normalized === undefined) {
      throw invalidSignedUrlInput('签名 URL 响应类型不合法');
    }
    return normalized;
  }
  const fromRecord = normalizeContentType(file.mimeType);
  if (fromRecord !== undefined) return fromRecord;
  const extension =
    typeof file.extension === 'string' && file.extension.trim().length > 0
      ? file.extension
      : extractExtension(originalName);
  return mimeTypeForExtension(extension);
}

/** 校验并返回签名 URL 必须使用的 HTTPS 自定义域名 origin（与 0.5 签名器规则一致）。 */
function resolveCustomDomainOrigin(customDomain: unknown): string {
  const raw = typeof customDomain === 'string' ? customDomain.trim() : '';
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

/** 防御性校验签名器返回的地址必须为 HTTPS 且 Host/Origin 与 OSS_CUSTOM_DOMAIN 一致。 */
function assertUrlMatchesCustomDomain(url: string, expectedOrigin: string): void {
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
 * - Host 必须为 HTTPS OSS_CUSTOM_DOMAIN；有效期默认取 OSS_SIGNED_URL_TTL_SECONDS，
 *   若 STS 临时凭证剩余有效期更短，由签名器截断并返回实际 expiresAt；
 * - preview 使用 inline，download 使用 attachment + RFC 5987 编码的原始文件名（保留中文与重命名名称）；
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
      const record = file as unknown as SignedUrlFileRecord;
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
      const contentType = resolveContentType(record, originalName, resolvedOptions.contentType);
      const customDomainOrigin = resolveCustomDomainOrigin(this.config?.ossCustomDomain);

      const ttlSeconds = this.config?.ossSignedUrlTtlSeconds;
      const signerInput: OssSignedUrlInput = {
        objectKey,
        purpose,
        fileName: originalName,
        contentType,
        ...(ttlSeconds !== undefined ? { ttlSeconds } : {}),
      };

      const result = resolveSignerResult(await this.signer.createSignedUrl(signerInput));
      assertUrlMatchesCustomDomain(result.url, customDomainOrigin);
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
