import { Inject } from '@nestjs/common';

/**
 * 服务端 STS 客户端注入令牌。
 * 生产环境由 StsModule 提供 AliyunStsClient；测试可替换为 StsFakeClient。
 */
export const STS_CLIENT = Symbol('STS_CLIENT');

/** 便于在构造函数中注入 STS 客户端：`constructor(@InjectStsClient() private readonly sts: StsClient)`。 */
export const InjectStsClient = (): ParameterDecorator => Inject(STS_CLIENT);

export const DEFAULT_STS_ENDPOINT = 'https://sts.aliyuncs.com';
export const STS_API_VERSION = '2015-04-01';
export const STS_ACTION_ASSUME_ROLE = 'AssumeRole';
export const STS_SIGNATURE_METHOD = 'HMAC-SHA1';
export const STS_SIGNATURE_VERSION = '1.0';
export const DEFAULT_STS_REQUEST_TIMEOUT_MS = 30_000;
/** AssumeRole 内部遇到网络/5xx 等可重试错误时的额外重试次数（总尝试次数 = 1 + maxRetries）。 */
export const DEFAULT_STS_MAX_RETRIES = 2;
export const DEFAULT_STS_RETRY_BASE_DELAY_MS = 300;
export const DEFAULT_STS_RETRY_MAX_DELAY_MS = 2_000;
export const STS_MIN_DURATION_SECONDS = 900;
export const STS_MAX_DURATION_SECONDS = 3600;
export const STS_ROLE_SESSION_NAME_MIN_LENGTH = 2;
export const STS_ROLE_SESSION_NAME_MAX_LENGTH = 64;
export const STS_POLICY_MAX_BYTES = 2048;

/** 服务端 STS 客户端日志接口；字段均为脱敏后的安全值，绝不记录请求参数、Policy、密钥、临时凭证或签名。 */
export interface StsClientLogger {
  debug?(fields: Record<string, unknown>, message: string): void;
  info?(fields: Record<string, unknown>, message: string): void;
  warn?(fields: Record<string, unknown>, message: string): void;
  error?(fields: Record<string, unknown>, message: string): void;
}

export interface StsAssumeRoleInput {
  /** 角色 ARN；不传时使用服务端配置 OSS_ROLE_ARN。 */
  roleArn?: string;
  /** 唯一会话名（2–64 位字母、数字或 `._@-`），按 sessionId 生成由调用方保证唯一。 */
  roleSessionName: string;
  /** 有效期（秒），默认使用服务端配置 OSS_STS_DURATION_SECONDS（范围 900–3600）。 */
  durationSeconds?: number;
  /** 必填 Session Policy JSON 字符串；必须限定到单个对象与最小操作（如 oss:PutObject / oss:GetObject）。 */
  policy: string;
}

/** STS 临时凭证；expiration 为 ISO 8601 UTC 字符串。 */
export interface StsCredentials {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  expiration: string;
}

export interface StsAssumedRoleUser {
  arn?: string;
  assumedRoleId?: string;
}

export interface StsAssumeRoleResult extends StsCredentials {
  requestId?: string;
  assumedRoleUser?: StsAssumedRoleUser;
}

/**
 * 服务端 STS 客户端接口。
 * - 仅使用服务端配置永久 AccessKey 调用 AssumeRole，入参不包含任何永久凭证字段；
 * - 失败统一抛 OSS_STS_FAILED（脱敏，保留安全错误码/RequestId），不暴露永久密钥、签名或响应体；
 * - 返回的临时凭证仅供调用方下发给浏览器或内部使用，不可写入日志/数据库。
 */
export type StsClientOperation = 'assumeRole';

export interface StsClient {
  assumeRole(input: StsAssumeRoleInput): Promise<StsAssumeRoleResult>;
}
