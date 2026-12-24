import { createStsClientError } from '../storage/oss/sts-client.errors';
import type {
  StsAssumeRoleInput,
  StsAssumeRoleResult,
  StsClient,
} from '../storage/oss/sts-client.types';

export interface StsFakeCall {
  /** 调用序号（从 1 开始）。 */
  index: number;
  input: StsAssumeRoleInput;
  /** 实际使用/回显的角色 ARN。 */
  roleArn: string;
  durationSeconds: number;
  policy: string;
}

export interface StsFakeClientOptions {
  /** input.roleArn 未传时使用的默认角色 ARN。 */
  roleArn?: string;
  /** 可为固定值或按调用序号生成；缺省生成唯一假临时凭证。 */
  accessKeyId?: string | ((callIndex: number) => string);
  accessKeySecret?: string | ((callIndex: number) => string);
  securityToken?: string | ((callIndex: number) => string);
  /** 固定过期时间或按上下文生成；缺省为 now + durationSeconds。 */
  expiration?:
    | string
    | ((context: {
        input: StsAssumeRoleInput;
        durationSeconds: number;
        now: Date;
        callIndex: number;
      }) => string);
  defaultDurationSeconds?: number;
  now?: () => Date;
  requestId?: (callIndex: number) => string;
}

function resolveValue(
  value: string | ((callIndex: number) => string) | undefined,
  callIndex: number,
  fallback: (index: number) => string,
): string {
  if (typeof value === 'function') return value(callIndex);
  if (typeof value === 'string' && value.length > 0) return value;
  return fallback(callIndex);
}

/**
 * 可复用的 STS 测试替身：
 * - 纯内存实现，不依赖真实网络、永久 AccessKey 或 STS Endpoint；
 * - 每次调用返回新的假临时凭证与过期时间（可配置固定值或生成器），便于验证续期；
 * - 错误经 0.3 归一化后抛出与真实客户端一致的 OSS_STS_FAILED，便于测试脱敏与失败处理；
 * - 记录调用入参用于断言透传（角色 ARN、会话名、有效期、Session Policy）。
 */
export class StsFakeClient implements StsClient {
  public readonly calls: StsFakeCall[] = [];

  private readonly options: StsFakeClientOptions;
  private readonly defaultRoleArn: string;
  private queuedFailures: Array<{ error: unknown; remaining: number }> = [];
  private persistentFailure?: { error: unknown };
  private callSeq = 0;

  constructor(options: StsFakeClientOptions = {}) {
    this.options = options;
    this.defaultRoleArn = options.roleArn ?? 'acs:ram::1000000000000000:role/fake-oss-role';
  }

  /** 清空调用记录与失败注入，保留序号重置。 */
  reset(): void {
    this.calls.length = 0;
    this.queuedFailures = [];
    this.persistentFailure = undefined;
    this.callSeq = 0;
  }

  resetCalls(): void {
    this.calls.length = 0;
  }

  clearFailures(): void {
    this.queuedFailures = [];
    this.persistentFailure = undefined;
  }

  /** 下一次调用失败一次（或 times 次）；错误会按真实客户端一致方式映射并脱敏。 */
  failNext(error: unknown, times = 1): this {
    if (!Number.isInteger(times) || times < 1) {
      throw new RangeError('times 必须为正整数');
    }
    this.queuedFailures.push({ error, remaining: times });
    return this;
  }

  /** 持续失败；传 null 清除。 */
  setFailure(error: unknown): this {
    this.persistentFailure = error === null ? undefined : { error };
    return this;
  }

  private popFailure(): { error: unknown } | undefined {
    for (let index = 0; index < this.queuedFailures.length; index += 1) {
      const entry = this.queuedFailures[index];
      if (!entry) continue;
      entry.remaining -= 1;
      if (entry.remaining <= 0) {
        this.queuedFailures.splice(index, 1);
      }
      return entry;
    }
    return this.persistentFailure;
  }

  async assumeRole(input: StsAssumeRoleInput): Promise<StsAssumeRoleResult> {
    await Promise.resolve();
    if (typeof input.policy !== 'string' || input.policy.trim().length === 0) {
      throw createStsClientError(new Error('Invalid AssumeRole input'), {
        message: 'STS Session Policy 必填且必须合法',
        retryable: false,
      });
    }
    const callIndex = this.callSeq + 1;
    this.callSeq = callIndex;
    const roleArn = input.roleArn ?? this.defaultRoleArn;
    const durationSeconds = input.durationSeconds ?? this.options.defaultDurationSeconds ?? 3600;
    const call: StsFakeCall = {
      index: callIndex,
      input,
      roleArn,
      durationSeconds,
      policy: input.policy,
    };
    this.calls.push(call);

    const failure = this.popFailure();
    if (failure !== undefined) {
      throw createStsClientError(failure.error);
    }

    const now = this.options.now ? this.options.now() : new Date();
    const expirationOption = this.options.expiration;
    const expiration =
      typeof expirationOption === 'function'
        ? expirationOption({ input, durationSeconds, now, callIndex })
        : typeof expirationOption === 'string'
          ? expirationOption
          : new Date(now.getTime() + durationSeconds * 1000).toISOString();

    return {
      accessKeyId: resolveValue(
        this.options.accessKeyId,
        callIndex,
        (index) => `STS.fakeAccessKeyId${index}`,
      ),
      accessKeySecret: resolveValue(
        this.options.accessKeySecret,
        callIndex,
        (index) => `fakeAccessKeySecret${index}`,
      ),
      securityToken: resolveValue(
        this.options.securityToken,
        callIndex,
        (index) => `fakeSecurityToken${index}`,
      ),
      expiration,
      requestId: this.options.requestId?.(callIndex) ?? `fake-sts-request-${callIndex}`,
      assumedRoleUser: {
        arn: `${roleArn}:fake-session`,
        assumedRoleId: `fake-role-id-${callIndex}`,
      },
    };
  }
}
