import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import {
  DEFAULT_OSS_STS_DURATION_SECONDS,
  MAX_OSS_STS_DURATION_SECONDS,
  MIN_OSS_STS_DURATION_SECONDS,
} from '../config/oss-config';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { ossStsFailed, storageNotConfigured } from '../common/errors/storage-errors';
import { redactSensitiveValue } from '../common/logging/redact';
import { isValidOssObjectKey } from '../storage/oss/oss-protocol';
import { createStsClientError, getStsClientErrorInfo } from '../storage/oss/sts-client.errors';
import {
  InjectStsClient,
  STS_POLICY_MAX_BYTES,
  type StsAssumeRoleResult,
  type StsClient,
} from '../storage/oss/sts-client.types';
import { OssConfigStatusService } from './oss-config-status.service';

/** OSS_BUCKET 命名规则（与 0.1 配置校验保持一致）。 */
const OSS_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** STS RoleSessionName 规则：2–64 位字母、数字或 ._@-。 */
const ROLE_SESSION_NAME_PATTERN = /^[A-Za-z0-9._@-]{2,64}$/;
/** 可直接拼入会话名的安全 sessionId（前缀 6 字符 + 最多 58 字符 = 64）。 */
const SAFE_SESSION_ID_PATTERN = /^[A-Za-z0-9._@-]{1,58}$/;

export const OSS_UPLOAD_SESSION_NAME_PREFIX = 'arkiv-';
export const OSS_UPLOAD_HASHED_SESSION_NAME_PREFIX = 'arkiv-h-';
const OSS_UPLOAD_SESSION_NAME_HASH_LENGTH = 48;
const OSS_UPLOAD_SESSION_NAME_MAX_LENGTH = 64;

const DEFAULT_STS_FAILED_MESSAGE = '获取 OSS 临时凭证失败，请稍后重试';

/** 上传凭证请求：对象键必须由服务端生成且不含通配符/非法字符。 */
export interface OssUploadCredentialsInput {
  /** 上传会话 ID；用于生成唯一且合法的 STS RoleSessionName。 */
  sessionId: string;
  /** 服务端生成的对象键，完整资源为 `acs:oss:*:*:<bucket>/<objectKey>`。 */
  objectKey: string;
  /**
   * 可选覆盖 STS 有效期（秒）；不传时使用 OSS_STS_DURATION_SECONDS。
   * 允许范围与角色上限一致：900–3600。
   */
  durationSeconds?: number;
}

/** STS 临时凭证（仅短期凭证，不含永久 AccessKey/Secret、RequestId 等元数据）。 */
export interface OssTemporaryCredentials {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  /** ISO 8601 UTC 过期时间。 */
  expiration: string;
}

function hasControlChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasWhitespaceOrControl(text: string): boolean {
  return hasControlChars(text) || /\s/.test(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidPolicyInput(): AppException {
  return ossStsFailed(undefined, {
    message: 'OSS 上传对象权限策略参数不合法',
  });
}

function invalidSessionIdError(): AppException {
  return ossStsFailed(undefined, {
    message: 'OSS 上传会话标识不合法，无法生成 STS 会话名',
  });
}

/**
 * 构建上传专用 Session Policy：
 * - 资源精确到 `acs:oss:*:*:<bucket>/<objectKey>`；
 * - Action 仅 `oss:PutObject`（OSS 的 UploadPart 归属该权限）；
 * - 禁止通配符对象（`*` / `?`）、其他操作与非法对象键。
 */
export function buildOssUploadSessionPolicy(bucket: string, objectKey: string): string {
  if (
    typeof bucket !== 'string' ||
    !OSS_BUCKET_PATTERN.test(bucket) ||
    hasWhitespaceOrControl(bucket)
  ) {
    throw invalidPolicyInput();
  }
  if (
    typeof objectKey !== 'string' ||
    !isValidOssObjectKey(objectKey) ||
    objectKey.includes('*') ||
    objectKey.includes('\\') ||
    objectKey.trim().length === 0
  ) {
    throw invalidPolicyInput();
  }
  const policy = JSON.stringify({
    Version: '1',
    Statement: [
      {
        Effect: 'Allow',
        Action: ['oss:PutObject'],
        Resource: [`acs:oss:*:*:${bucket}/${objectKey}`],
      },
    ],
  });
  if (Buffer.byteLength(policy, 'utf8') > STS_POLICY_MAX_BYTES) {
    throw invalidPolicyInput();
  }
  return policy;
}

/**
 * 按 sessionId 生成唯一且满足 STS 规则的 RoleSessionName（2–64 位 `[A-Za-z0-9._@-]`）：
 * - 安全且不超过长度的 sessionId 直接使用 `arkiv-<sessionId>`；
 * - 含其他字符或过长的 sessionId 使用 `arkiv-h-<sha256 前 48 位 hex>`，避免截断碰撞与非法字符。
 */
export function buildOssUploadRoleSessionName(sessionId: string): string {
  if (
    typeof sessionId !== 'string' ||
    sessionId.length === 0 ||
    sessionId.trim().length === 0 ||
    hasControlChars(sessionId)
  ) {
    throw invalidSessionIdError();
  }
  let roleSessionName: string;
  if (SAFE_SESSION_ID_PATTERN.test(sessionId)) {
    roleSessionName = `${OSS_UPLOAD_SESSION_NAME_PREFIX}${sessionId}`;
  } else {
    const digest = createHash('sha256')
      .update(sessionId, 'utf8')
      .digest('hex')
      .slice(0, OSS_UPLOAD_SESSION_NAME_HASH_LENGTH);
    roleSessionName = `${OSS_UPLOAD_HASHED_SESSION_NAME_PREFIX}${digest}`;
  }
  if (
    roleSessionName.length > OSS_UPLOAD_SESSION_NAME_MAX_LENGTH ||
    !ROLE_SESSION_NAME_PATTERN.test(roleSessionName)
  ) {
    throw invalidSessionIdError();
  }
  return roleSessionName;
}

/**
 * 服务端 STS AssumeRole 凭证签发服务（仅用于 OSS 上传/测试连接的最小权限临时凭证）。
 * - 复用 0.5 的 StsClient（永久 AccessKey 仅在服务端客户端内部使用），不直接接触永久凭证；
 * - 每次调用按单个 objectKey 生成仅 `oss:PutObject` 的 Session Policy，不跨对象共享权限；
 * - 返回的临时凭证不落库、不写日志；失败统一返回脱敏的 OSS_STS_FAILED；
 * - OSS 配置不完整/非法时返回 STORAGE_NOT_CONFIGURED（不降级）。
 */
@Injectable()
export class OssStsCredentialsService {
  constructor(
    private readonly config: AppConfigService,
    private readonly ossConfigStatus: OssConfigStatusService,
    @InjectStsClient() private readonly stsClient: StsClient,
    @Optional() private readonly logger?: PinoLogger,
  ) {
    this.logger?.setContext(OssStsCredentialsService.name);
  }

  private sensitiveValues(): Array<string | undefined> {
    return [this.config.ossAccessKeyId, this.config.ossAccessKeySecret];
  }

  private resolveDurationSeconds(override?: number): number {
    const durationSeconds =
      override !== undefined
        ? override
        : (this.config.ossStsDurationSeconds ?? DEFAULT_OSS_STS_DURATION_SECONDS);
    if (
      !Number.isInteger(durationSeconds) ||
      durationSeconds < MIN_OSS_STS_DURATION_SECONDS ||
      durationSeconds > MAX_OSS_STS_DURATION_SECONDS
    ) {
      throw ossStsFailed(undefined, {
        message: `STS 凭证有效期必须为 ${MIN_OSS_STS_DURATION_SECONDS} 到 ${MAX_OSS_STS_DURATION_SECONDS} 秒`,
      });
    }
    return durationSeconds;
  }

  private resolveTemporaryCredentials(result: StsAssumeRoleResult): OssTemporaryCredentials {
    const invalid = (): AppException =>
      ossStsFailed(undefined, {
        message: 'STS 返回的临时凭证不合法，请稍后重试',
      });
    if (!isRecord(result)) {
      throw invalid();
    }
    const { accessKeyId, accessKeySecret, securityToken, expiration } = result;
    const permanentAccessKeyId = this.config.ossAccessKeyId;
    const permanentAccessKeySecret = this.config.ossAccessKeySecret;
    if (
      typeof accessKeyId !== 'string' ||
      accessKeyId.length <= 4 ||
      accessKeyId.length > 256 ||
      !accessKeyId.startsWith('STS.') ||
      hasWhitespaceOrControl(accessKeyId) ||
      (permanentAccessKeyId !== undefined && accessKeyId === permanentAccessKeyId)
    ) {
      throw invalid();
    }
    if (
      typeof accessKeySecret !== 'string' ||
      accessKeySecret.length === 0 ||
      accessKeySecret.length > 512 ||
      hasControlChars(accessKeySecret) ||
      (permanentAccessKeySecret !== undefined && accessKeySecret === permanentAccessKeySecret)
    ) {
      throw invalid();
    }
    if (
      typeof securityToken !== 'string' ||
      securityToken.length === 0 ||
      securityToken.length > 8192 ||
      hasControlChars(securityToken)
    ) {
      throw invalid();
    }
    if (
      typeof expiration !== 'string' ||
      expiration.trim().length === 0 ||
      expiration.length > 64 ||
      hasControlChars(expiration) ||
      Number.isNaN(Date.parse(expiration))
    ) {
      throw invalid();
    }
    return { accessKeyId, accessKeySecret, securityToken, expiration };
  }

  private normalizeStsFailure(error: unknown): AppException {
    if (error instanceof AppException) {
      if (
        error.code === ErrorCode.OSS_STS_FAILED ||
        error.code === ErrorCode.STORAGE_NOT_CONFIGURED
      ) {
        return error;
      }
      return createStsClientError(error, {
        message: DEFAULT_STS_FAILED_MESSAGE,
        sensitiveValues: this.sensitiveValues(),
      });
    }
    return createStsClientError(error, {
      message: DEFAULT_STS_FAILED_MESSAGE,
      sensitiveValues: this.sensitiveValues(),
    });
  }

  private safeLogString(value: unknown, maxLength: number): string | undefined {
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > maxLength ||
      hasControlChars(value)
    ) {
      return undefined;
    }
    return value;
  }

  private logSuccess(input: {
    sessionId: unknown;
    objectKey: unknown;
    durationSeconds: number;
    durationMs: number;
  }): void {
    if (!this.logger?.debug) return;
    const sessionId = this.safeLogString(input.sessionId, 128);
    const objectKey = this.safeLogString(input.objectKey, 1024);
    const fields = redactSensitiveValue({
      storageType: 'OSS',
      operation: 'assumeRoleForUpload',
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(objectKey !== undefined ? { objectKey } : {}),
      durationSeconds: input.durationSeconds,
      outcome: 'success',
      durationMs: input.durationMs,
    });
    this.logger.debug(fields, '签发 OSS 上传临时凭证成功');
  }

  private logFailure(
    input: {
      sessionId: unknown;
      objectKey: unknown;
      durationSeconds?: number;
      durationMs: number;
    },
    failure: AppException,
  ): void {
    if (!this.logger?.error) return;
    const sessionId = this.safeLogString(input.sessionId, 128);
    const objectKey = this.safeLogString(input.objectKey, 1024);
    const info = getStsClientErrorInfo(failure);
    const fields = redactSensitiveValue({
      storageType: 'OSS',
      operation: 'assumeRoleForUpload',
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(objectKey !== undefined ? { objectKey } : {}),
      ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
      outcome: 'failure',
      errorCode: failure.code,
      ...(info?.ossCode ? { ossCode: info.ossCode } : {}),
      ...(info?.requestId ? { requestId: info.requestId } : {}),
      ...(info !== undefined ? { retryable: info.retryable } : {}),
      durationMs: input.durationMs,
    });
    this.logger.error(fields, '签发 OSS 上传临时凭证失败');
  }

  /**
   * 为单个上传会话/对象键签发受限短期 STS 凭证。
   * 不读写数据库；每次调用均重新 AssumeRole 并返回新的临时凭证。
   */
  async createUploadCredentials(
    input: OssUploadCredentialsInput,
  ): Promise<OssTemporaryCredentials> {
    const startedAt = Date.now();
    if (!isRecord(input)) {
      throw ossStsFailed(undefined, { message: '上传凭证请求参数不合法' });
    }
    const rawSessionId: unknown = input.sessionId;
    const rawObjectKey: unknown = input.objectKey;

    const configCheck = this.ossConfigStatus.checkOssConfig();
    const bucket = this.config.ossBucket;
    if (!configCheck.complete || !bucket) {
      throw storageNotConfigured();
    }

    let roleSessionName: string;
    let policy: string;
    let durationSeconds: number;
    try {
      roleSessionName = buildOssUploadRoleSessionName(input.sessionId);
      policy = buildOssUploadSessionPolicy(bucket, input.objectKey);
      durationSeconds = this.resolveDurationSeconds(input.durationSeconds);
    } catch (error) {
      const failure = this.normalizeStsFailure(error);
      this.logFailure(
        {
          sessionId: rawSessionId,
          objectKey: rawObjectKey,
          durationMs: Date.now() - startedAt,
        },
        failure,
      );
      throw failure;
    }

    try {
      const result = await this.stsClient.assumeRole({
        roleSessionName,
        durationSeconds,
        policy,
      });
      const credentials = this.resolveTemporaryCredentials(result);
      this.logSuccess({
        sessionId: rawSessionId,
        objectKey: rawObjectKey,
        durationSeconds,
        durationMs: Date.now() - startedAt,
      });
      return credentials;
    } catch (error) {
      const failure = this.normalizeStsFailure(error);
      this.logFailure(
        {
          sessionId: rawSessionId,
          objectKey: rawObjectKey,
          durationSeconds,
          durationMs: Date.now() - startedAt,
        },
        failure,
      );
      throw failure;
    }
  }
}
