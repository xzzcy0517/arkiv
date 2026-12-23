import { randomUUID } from 'node:crypto';
import { ErrorCode } from '../../common/errors/error-codes';
import { redactSensitiveValue } from '../../common/logging/redact';
import { storageNotConfigured } from '../../common/errors/storage-errors';
import {
  createNodeOssHttpTransport,
  type OssHttpTransport,
  type OssTransportBufferedResponse,
  type OssTransportRequest,
} from './oss-http.transport';
import type { OssResponseHeaders } from './oss-client.types';
import { extractXmlText, parseOssErrorXml } from './oss-protocol';
import { createStsClientError, normalizeStsError, StsClientError } from './sts-client.errors';
import {
  DEFAULT_STS_ENDPOINT,
  DEFAULT_STS_MAX_RETRIES,
  DEFAULT_STS_REQUEST_TIMEOUT_MS,
  DEFAULT_STS_RETRY_BASE_DELAY_MS,
  DEFAULT_STS_RETRY_MAX_DELAY_MS,
  STS_ACTION_ASSUME_ROLE,
  STS_API_VERSION,
  STS_MAX_DURATION_SECONDS,
  STS_MIN_DURATION_SECONDS,
  STS_POLICY_MAX_BYTES,
  STS_SIGNATURE_METHOD,
  STS_SIGNATURE_VERSION,
  type StsAssumeRoleInput,
  type StsAssumeRoleResult,
  type StsAssumedRoleUser,
  type StsClient,
  type StsClientLogger,
} from './sts-client.types';
import { formatStsTimestamp, signStsRpcParams } from './sts-protocol';

/** STS 仅需要缓冲式 HTTP 传输；复用 0.4 传输层实现，测试可注入仅含 request 的替身。 */
export type StsHttpTransport = Pick<OssHttpTransport, 'request'>;

const STS_MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_RETRY_LIMIT = 10;
const ROLE_ARN_PATTERN = /^acs:ram::\d{1,20}:role\/[A-Za-z0-9._@-]{1,64}$/;
const ROLE_SESSION_NAME_PATTERN = /^[A-Za-z0-9._@-]{2,64}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface AliyunStsClientOptions {
  accessKeyId?: string;
  accessKeySecret?: string;
  /** 默认角色 ARN（通常来自 OSS_ROLE_ARN）；调用入参可覆盖。 */
  roleArn?: string;
  /** 默认有效期（通常来自 OSS_STS_DURATION_SECONDS，默认 3600）。 */
  defaultDurationSeconds?: number;
  /** STS Endpoint，默认 https://sts.aliyuncs.com；必须为 HTTPS origin。 */
  endpoint?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  logger?: StsClientLogger;
  /** 测试注入传输替身；不传时按需创建 Node http/https 传输。 */
  transport?: StsHttpTransport;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => Date;
  /** SignatureNonce 生成器；默认 randomUUID，测试可固定。 */
  nonce?: () => string;
}

interface ResolvedStsConfig {
  endpoint: string;
  accessKeyId: string;
  accessKeySecret: string;
  roleArn?: string;
}

interface ResolvedAssumeRoleInput {
  roleArn: string;
  roleSessionName: string;
  durationSeconds: number;
  policy: string;
}

interface SignedStsHttpRequest {
  url: URL;
  headers: Record<string, string>;
  body: Buffer;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPolicyDocument(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value);
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function headerValue(headers: OssResponseHeaders, name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readStringField(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function sanitizeRequestId(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

function isValidCredentialField(value: string | undefined, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    !hasControlChars(value)
  );
}

function normalizeExpiration(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

interface ParsedStsErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

/** 解析 STS 错误响应（兼容 Format=JSON 与 XML），仅保留 Code/Message/RequestId。 */
function parseStsErrorBody(text: string): ParsedStsErrorBody {
  const trimmed = stripBom(text).trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isRecord(parsed)) {
        const code = readStringField(parsed, ['Code', 'code']);
        const message = readStringField(parsed, ['Message', 'message']);
        const requestId = readStringField(parsed, ['RequestId', 'requestId']);
        if (code !== undefined || message !== undefined || requestId !== undefined) {
          return {
            ...(code ? { code } : {}),
            ...(message ? { message } : {}),
            ...(requestId ? { requestId } : {}),
          };
        }
      }
    } catch {
      // 非 JSON 错误体：继续尝试 XML 解析
    }
  }
  const xml = parseOssErrorXml(trimmed);
  if (xml) {
    return {
      ...(xml.code ? { code: xml.code } : {}),
      ...(xml.message ? { message: xml.message } : {}),
      ...(xml.requestId ? { requestId: xml.requestId } : {}),
    };
  }
  return {};
}

function resolveResponseRequestId(
  headers: OssResponseHeaders,
  parsed: ParsedStsErrorBody,
): string | undefined {
  return (
    sanitizeRequestId(parsed.requestId) ??
    sanitizeRequestId(headerValue(headers, 'x-acs-request-id')) ??
    sanitizeRequestId(headerValue(headers, 'x-oss-request-id')) ??
    sanitizeRequestId(headerValue(headers, 'x-request-id'))
  );
}

function createHttpError(
  statusCode: number,
  body: Buffer,
  headers: OssResponseHeaders,
): Error & { code?: string; requestId?: string; status?: number } {
  const parsed = parseStsErrorBody(body.toString('utf8'));
  const requestId = resolveResponseRequestId(headers, parsed);
  const suffix = parsed.code ? ` (${parsed.code})` : '';
  const detail = parsed.message ? `: ${parsed.message}` : '';
  const error = new Error(
    `STS request failed with HTTP ${statusCode}${suffix}${detail}`,
  ) as Error & {
    code?: string;
    requestId?: string;
    status?: number;
  };
  if (parsed.code) error.code = parsed.code;
  if (requestId) error.requestId = requestId;
  error.status = statusCode;
  return error;
}

function createInvalidResponseError(
  requestId: string | undefined,
  sensitiveValues: readonly (string | undefined)[],
): StsClientError {
  const synthetic = new Error('Invalid STS response') as Error & {
    code?: string;
    requestId?: string;
  };
  if (requestId) synthetic.requestId = requestId;
  return createStsClientError(synthetic, {
    message: 'STS 响应格式异常，请稍后重试',
    retryable: false,
    sensitiveValues,
  });
}

function extractAssumedRoleUser(record: Record<string, unknown>): StsAssumedRoleUser | undefined {
  const arn = readStringField(record, ['Arn', 'arn']);
  const assumedRoleId = readStringField(record, ['AssumedRoleId', 'assumedRoleId']);
  const safeArn = arn !== undefined && arn.length <= 512 && !hasControlChars(arn) ? arn : undefined;
  const safeAssumedRoleId =
    assumedRoleId !== undefined && assumedRoleId.length <= 256 && !hasControlChars(assumedRoleId)
      ? assumedRoleId
      : undefined;
  if (safeArn === undefined && safeAssumedRoleId === undefined) return undefined;
  return {
    ...(safeArn ? { arn: safeArn } : {}),
    ...(safeAssumedRoleId ? { assumedRoleId: safeAssumedRoleId } : {}),
  };
}

function parseJsonAssumeRoleResponse(
  record: Record<string, unknown>,
  headers: OssResponseHeaders,
  sensitiveValues: readonly (string | undefined)[],
): StsAssumeRoleResult {
  const requestId =
    sanitizeRequestId(readStringField(record, ['RequestId', 'requestId'])) ??
    resolveResponseRequestId(headers, {});
  const credentialsRaw = record.Credentials ?? record.credentials;
  if (!isRecord(credentialsRaw)) {
    throw createInvalidResponseError(requestId, sensitiveValues);
  }
  const accessKeyId = readStringField(credentialsRaw, ['AccessKeyId', 'accessKeyId']);
  const accessKeySecret = readStringField(credentialsRaw, ['AccessKeySecret', 'accessKeySecret']);
  const securityToken = readStringField(credentialsRaw, ['SecurityToken', 'securityToken']);
  const expiration = normalizeExpiration(
    readStringField(credentialsRaw, ['Expiration', 'expiration']),
  );
  if (
    !isValidCredentialField(accessKeyId, 256) ||
    !isValidCredentialField(accessKeySecret, 512) ||
    !isValidCredentialField(securityToken, 8192) ||
    expiration === undefined
  ) {
    throw createInvalidResponseError(requestId, sensitiveValues);
  }
  const assumedRoleRaw = record.AssumedRoleUser ?? record.assumedRoleUser;
  const assumedRoleUser = isRecord(assumedRoleRaw)
    ? extractAssumedRoleUser(assumedRoleRaw)
    : undefined;
  return {
    accessKeyId,
    accessKeySecret,
    securityToken,
    expiration,
    ...(requestId ? { requestId } : {}),
    ...(assumedRoleUser ? { assumedRoleUser } : {}),
  };
}

function parseXmlAssumeRoleResponse(
  xml: string,
  headers: OssResponseHeaders,
  sensitiveValues: readonly (string | undefined)[],
): StsAssumeRoleResult {
  const requestId =
    sanitizeRequestId(extractXmlText(xml, 'RequestId')) ?? resolveResponseRequestId(headers, {});
  const accessKeyId = extractXmlText(xml, 'AccessKeyId');
  const accessKeySecret = extractXmlText(xml, 'AccessKeySecret');
  const securityToken = extractXmlText(xml, 'SecurityToken');
  const expiration = normalizeExpiration(extractXmlText(xml, 'Expiration'));
  if (
    !isValidCredentialField(accessKeyId, 256) ||
    !isValidCredentialField(accessKeySecret, 512) ||
    !isValidCredentialField(securityToken, 8192) ||
    expiration === undefined
  ) {
    throw createInvalidResponseError(requestId, sensitiveValues);
  }
  const arn = extractXmlText(xml, 'Arn');
  const assumedRoleId = extractXmlText(xml, 'AssumedRoleId');
  const assumedRoleUser =
    arn || assumedRoleId
      ? extractAssumedRoleUser({
          ...(arn ? { Arn: arn } : {}),
          ...(assumedRoleId ? { AssumedRoleId: assumedRoleId } : {}),
        })
      : undefined;
  return {
    accessKeyId,
    accessKeySecret,
    securityToken,
    expiration,
    ...(requestId ? { requestId } : {}),
    ...(assumedRoleUser ? { assumedRoleUser } : {}),
  };
}

/** 解析 AssumeRole 成功响应体（优先 JSON，兼容 XML）；字段缺失/格式非法统一映射 OSS_STS_FAILED。 */
function parseAssumeRoleResponse(
  response: OssTransportBufferedResponse,
  sensitiveValues: readonly (string | undefined)[],
): StsAssumeRoleResult {
  const text = stripBom(response.body.toString('utf8')).trim();
  const headerRequestId = resolveResponseRequestId(response.headers, {});
  if (text.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw createInvalidResponseError(headerRequestId, sensitiveValues);
    }
    if (!isRecord(parsed)) {
      throw createInvalidResponseError(headerRequestId, sensitiveValues);
    }
    return parseJsonAssumeRoleResponse(parsed, response.headers, sensitiveValues);
  }
  if (text.startsWith('<')) {
    return parseXmlAssumeRoleResponse(text, response.headers, sensitiveValues);
  }
  throw createInvalidResponseError(headerRequestId, sensitiveValues);
}

export class AliyunStsClient implements StsClient {
  private readonly accessKeyId?: string;
  private readonly accessKeySecret?: string;
  private readonly roleArn?: string;
  private readonly defaultDurationSeconds: number;
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly logger?: StsClientLogger;
  private readonly injectedTransport?: StsHttpTransport;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => Date;
  private readonly nonce: () => string;
  private transportInstance?: StsHttpTransport;

  constructor(options: AliyunStsClientOptions = {}) {
    this.accessKeyId = options.accessKeyId?.trim() || undefined;
    this.accessKeySecret = options.accessKeySecret || undefined;
    this.roleArn = options.roleArn?.trim() || undefined;
    this.endpoint = (options.endpoint ?? DEFAULT_STS_ENDPOINT).trim();
    this.defaultDurationSeconds = this.resolveDuration(
      options.defaultDurationSeconds,
      STS_MAX_DURATION_SECONDS,
      'defaultDurationSeconds',
    );
    this.timeoutMs = this.resolvePositiveInteger(
      options.timeoutMs,
      DEFAULT_STS_REQUEST_TIMEOUT_MS,
      'timeoutMs',
    );
    const maxRetries = options.maxRetries ?? DEFAULT_STS_MAX_RETRIES;
    if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > MAX_RETRY_LIMIT) {
      throw new RangeError(`maxRetries 必须为 0 到 ${MAX_RETRY_LIMIT} 的整数`);
    }
    this.maxRetries = maxRetries;
    this.retryBaseDelayMs = this.resolveNonNegativeNumber(
      options.retryBaseDelayMs,
      DEFAULT_STS_RETRY_BASE_DELAY_MS,
      'retryBaseDelayMs',
    );
    this.retryMaxDelayMs = this.resolveNonNegativeNumber(
      options.retryMaxDelayMs,
      DEFAULT_STS_RETRY_MAX_DELAY_MS,
      'retryMaxDelayMs',
    );
    if (this.retryMaxDelayMs < this.retryBaseDelayMs) {
      throw new RangeError('retryMaxDelayMs 必须大于或等于 retryBaseDelayMs');
    }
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
    this.nonce = options.nonce ?? (() => randomUUID());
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

  private resolveDuration(value: number | undefined, fallback: number, name: string): number {
    const resolved = value ?? fallback;
    if (
      !Number.isInteger(resolved) ||
      resolved < STS_MIN_DURATION_SECONDS ||
      resolved > STS_MAX_DURATION_SECONDS
    ) {
      throw new RangeError(
        `${name} 必须为 ${STS_MIN_DURATION_SECONDS} 到 ${STS_MAX_DURATION_SECONDS} 的整数`,
      );
    }
    return resolved;
  }

  private resolveConfig(): ResolvedStsConfig {
    if (!this.accessKeyId || !this.accessKeySecret) {
      throw storageNotConfigured();
    }
    let endpointUrl: URL;
    try {
      endpointUrl = new URL(this.endpoint);
    } catch {
      throw storageNotConfigured();
    }
    if (
      endpointUrl.protocol !== 'https:' ||
      endpointUrl.hostname.length === 0 ||
      endpointUrl.username.length > 0 ||
      endpointUrl.password.length > 0 ||
      (endpointUrl.pathname !== '/' && endpointUrl.pathname !== '') ||
      endpointUrl.search.length > 0 ||
      endpointUrl.hash.length > 0
    ) {
      throw storageNotConfigured();
    }
    return {
      endpoint: endpointUrl.origin,
      accessKeyId: this.accessKeyId,
      accessKeySecret: this.accessKeySecret,
      ...(this.roleArn !== undefined ? { roleArn: this.roleArn } : {}),
    };
  }

  private getTransport(): StsHttpTransport {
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
      // 日志写入失败不得影响 STS 请求本身
    }
  }

  private resolveInput(
    config: ResolvedStsConfig,
    input: StsAssumeRoleInput,
    sensitiveValues: readonly (string | undefined)[],
  ): ResolvedAssumeRoleInput {
    const fail = (message: string): never => {
      throw createStsClientError(new Error('Invalid AssumeRole input'), {
        message,
        retryable: false,
        sensitiveValues,
      });
    };
    if (!isRecord(input)) {
      return fail('STS AssumeRole 请求参数不合法');
    }
    let roleArn = config.roleArn;
    if (input.roleArn !== undefined) {
      if (typeof input.roleArn !== 'string' || input.roleArn.trim().length === 0) {
        return fail('STS 角色 ARN 不合法');
      }
      roleArn = input.roleArn.trim();
    }
    if (!roleArn || !ROLE_ARN_PATTERN.test(roleArn)) {
      return fail('STS 角色 ARN 不合法');
    }
    if (
      typeof input.roleSessionName !== 'string' ||
      !ROLE_SESSION_NAME_PATTERN.test(input.roleSessionName)
    ) {
      return fail('STS 会话名不合法，需为 2 到 64 位字母、数字或 ._@-');
    }
    const durationSeconds = input.durationSeconds ?? this.defaultDurationSeconds;
    if (
      !Number.isInteger(durationSeconds) ||
      durationSeconds < STS_MIN_DURATION_SECONDS ||
      durationSeconds > STS_MAX_DURATION_SECONDS
    ) {
      return fail(
        `STS 凭证有效期不合法，需为 ${STS_MIN_DURATION_SECONDS} 到 ${STS_MAX_DURATION_SECONDS} 的整数秒`,
      );
    }
    if (typeof input.policy !== 'string' || input.policy.trim().length === 0) {
      return fail('STS Session Policy 必填且必须合法');
    }
    if (Buffer.byteLength(input.policy, 'utf8') > STS_POLICY_MAX_BYTES) {
      return fail('STS Session Policy 超出长度限制');
    }
    try {
      const parsed: unknown = JSON.parse(input.policy);
      if (!isPolicyDocument(parsed)) {
        return fail('STS Session Policy 必填且必须合法');
      }
    } catch {
      return fail('STS Session Policy 必填且必须合法');
    }
    return {
      roleArn,
      roleSessionName: input.roleSessionName,
      durationSeconds,
      policy: input.policy,
    };
  }

  private buildSignedRequest(
    config: ResolvedStsConfig,
    input: ResolvedAssumeRoleInput,
  ): SignedStsHttpRequest {
    const now = this.now();
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
      throw new Error('STS 请求时间无效');
    }
    const nonce = this.nonce();
    if (
      typeof nonce !== 'string' ||
      nonce.length === 0 ||
      nonce.length > 128 ||
      hasControlChars(nonce) ||
      /\s/.test(nonce)
    ) {
      throw new Error('STS SignatureNonce 无效');
    }
    const params: Record<string, string> = {
      Action: STS_ACTION_ASSUME_ROLE,
      Version: STS_API_VERSION,
      Format: 'JSON',
      AccessKeyId: config.accessKeyId,
      SignatureMethod: STS_SIGNATURE_METHOD,
      SignatureVersion: STS_SIGNATURE_VERSION,
      SignatureNonce: nonce,
      Timestamp: formatStsTimestamp(now),
      RoleArn: input.roleArn,
      RoleSessionName: input.roleSessionName,
      DurationSeconds: String(input.durationSeconds),
      Policy: input.policy,
    };
    const signed = signStsRpcParams({
      method: 'POST',
      params,
      accessKeySecret: config.accessKeySecret,
    });
    const url = new URL(config.endpoint);
    url.pathname = '/';
    url.search = '';
    url.hash = '';
    return {
      url,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        Accept: 'application/json',
      },
      body: Buffer.from(signed.body, 'utf8'),
    };
  }

  private async sendOnce(
    config: ResolvedStsConfig,
    input: ResolvedAssumeRoleInput,
    signal: AbortSignal,
  ): Promise<OssTransportBufferedResponse> {
    const signed = this.buildSignedRequest(config, input);
    const request: OssTransportRequest = {
      method: 'POST',
      url: signed.url,
      headers: signed.headers,
      body: signed.body,
      signal,
      maxResponseBytes: STS_MAX_RESPONSE_BYTES,
    };
    const response = await this.getTransport().request(request);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw createHttpError(response.statusCode, response.body, response.headers);
    }
    return response;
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
        reject(new Error(`Request timed out after ${timeoutMs}ms`));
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

  private async sendWithRetry(
    config: ResolvedStsConfig,
    input: ResolvedAssumeRoleInput,
    sensitiveValues: readonly (string | undefined)[],
  ): Promise<OssTransportBufferedResponse> {
    const maxAttempts = this.maxRetries + 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const startedAt = Date.now();
      try {
        return await this.withTimeout(
          (signal) => this.sendOnce(config, input, signal),
          this.timeoutMs,
        );
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const normalized = normalizeStsError(error, { sensitiveValues });
        const canRetry =
          attempt < maxAttempts && normalized.retryable && !(error instanceof StsClientError);
        const logFields: Record<string, unknown> = {
          storageType: 'OSS',
          operation: 'assumeRole',
          attempt,
          maxAttempts,
          durationMs,
          outcome: canRetry ? 'retry' : 'failure',
          errorCode: ErrorCode.OSS_STS_FAILED,
          ...(normalized.ossCode ? { ossCode: normalized.ossCode } : {}),
          ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
          retryable: normalized.retryable,
          error: normalized.logMessage,
        };
        if (canRetry) {
          const delayMs = this.computeRetryDelay(attempt);
          this.log(
            'warn',
            { ...logFields, retryDelayMs: delayMs },
            'STS AssumeRole 失败，准备重试',
          );
          await this.sleep(delayMs);
          continue;
        }
        this.log('error', logFields, 'STS AssumeRole 失败');
        throw createStsClientError(error, { sensitiveValues });
      }
    }
    throw createStsClientError(new Error('STS request failed'), {
      message: '获取 OSS 临时凭证失败，请稍后重试',
      retryable: false,
      sensitiveValues,
    });
  }

  async assumeRole(input: StsAssumeRoleInput): Promise<StsAssumeRoleResult> {
    const config = this.resolveConfig();
    const sensitiveValues = [config.accessKeyId, config.accessKeySecret];
    const resolvedInput = this.resolveInput(config, input, sensitiveValues);
    const startedAt = Date.now();
    const response = await this.sendWithRetry(config, resolvedInput, sensitiveValues);
    try {
      const result = parseAssumeRoleResponse(response, sensitiveValues);
      this.log(
        'debug',
        {
          storageType: 'OSS',
          operation: 'assumeRole',
          durationSeconds: resolvedInput.durationSeconds,
          ...(result.requestId ? { requestId: result.requestId } : {}),
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        'STS AssumeRole 成功',
      );
      return result;
    } catch (error) {
      const stsError =
        error instanceof StsClientError
          ? error
          : createStsClientError(error, { sensitiveValues, retryable: false });
      this.log(
        'error',
        {
          storageType: 'OSS',
          operation: 'assumeRole',
          durationMs: Date.now() - startedAt,
          outcome: 'failure',
          errorCode: stsError.code,
          ...(stsError.ossCode ? { ossCode: stsError.ossCode } : {}),
          ...(stsError.requestId ? { requestId: stsError.requestId } : {}),
          retryable: stsError.retryable,
          error: stsError.message,
        },
        'STS AssumeRole 响应解析失败',
      );
      throw stsError;
    }
  }
}
