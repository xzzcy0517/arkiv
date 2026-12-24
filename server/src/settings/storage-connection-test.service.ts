import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Injectable, Optional } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { MIN_OSS_STS_DURATION_SECONDS, normalizeOssUploadPrefix } from '../config/oss-config';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { normalizeOssError } from '../common/errors/oss-error-normalizer';
import {
  ossStsFailed,
  ossUploadFailed,
  storageNotConfigured,
} from '../common/errors/storage-errors';
import { redactSensitiveValue } from '../common/logging/redact';
import { getOssClientErrorInfo } from '../storage/oss/oss-client.errors';
import {
  InjectOssClient,
  type OssClient,
  type OssPutObjectInput,
} from '../storage/oss/oss-client.types';
import { isValidOssObjectKey } from '../storage/oss/oss-protocol';
import { OssConfigStatusService } from './oss-config-status.service';
import { OssStsCredentialsService } from './oss-sts-credentials.service';

/** 探针对象键在配置前缀下的固定隔离目录，避免与真实上传文件 `files/` 混淆。 */
export const STORAGE_CONNECTION_TEST_KEY_SEGMENT = '__arkiv_connection_test__';
/** 探针内容前缀（极小文本，便于读取后逐字节校验）。 */
const STORAGE_CONNECTION_PROBE_CONTENT_PREFIX = 'arkiv-storage-connection-test:';
/** 测试用途 STS 有效期取允许的最小值 900 秒，避免为连通性检查签发长期临时凭证。 */
export const STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS = MIN_OSS_STS_DURATION_SECONDS;
/** 探针对象 Content-Type。 */
export const STORAGE_CONNECTION_TEST_CONTENT_TYPE = 'text/plain; charset=utf-8';
/** 连接测试成功时的固定中文提示。 */
export const STORAGE_CONNECTION_TEST_SUCCESS_MESSAGE = 'OSS 连接测试成功';

const PROBE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** 连接测试执行步骤（用于错误 details 与脱敏日志）。 */
export type StorageConnectionProbeStep = 'config' | 'sts' | 'write' | 'read' | 'delete';

/** 连接测试结果（不包含任何密钥、临时凭证、Bucket、对象键或签名 URL）。 */
export interface StorageConnectionTestResult {
  success: true;
  message: string;
}

interface SafeOssErrorMeta {
  ossCode?: string;
  requestId?: string;
}

const KNOWN_ERROR_CODES = new Set<string>(Object.values(ErrorCode));

const PROBE_STEP_MESSAGES: Record<'write' | 'read' | 'delete', string> = {
  write: '写入 OSS 探针对象失败，请检查 OSS 写入权限或网络后重试',
  read: '读取 OSS 探针对象失败，请检查 OSS 读取权限或网络后重试',
  delete: '删除 OSS 探针对象失败，请检查 OSS 删除权限或网络后重试',
};

/** 读取探针内容与写入不一致（长度超限或字节不一致）的内部标记错误。 */
class ProbeContentMismatchError extends Error {
  constructor() {
    super('检测到探针对象内容与写入不一致');
    this.name = 'ProbeContentMismatchError';
  }
}

/**
 * 在配置的上传前缀下生成随机探针对象键：
 * `<prefix>__arkiv_connection_test__/<probeId>`，不触碰 `files/` 下的用户对象。
 */
export function buildStorageProbeObjectKey(uploadPrefix: string, probeId: string): string {
  const normalized = normalizeOssUploadPrefix(uploadPrefix);
  if (!normalized.ok) {
    throw storageNotConfigured({
      message: 'OSS 上传前缀配置不合法，请检查服务器环境变量配置',
    });
  }
  if (!PROBE_ID_PATTERN.test(probeId)) {
    throw storageNotConfigured({ message: 'OSS 连接测试探针标识不合法' });
  }
  const objectKey = `${normalized.value}${STORAGE_CONNECTION_TEST_KEY_SEGMENT}/${probeId}`;
  if (!isValidOssObjectKey(objectKey)) {
    throw storageNotConfigured({ message: 'OSS 连接测试探针对象键不合法' });
  }
  return objectKey;
}

/** 生成探针极小内容（含随机 probeId，读取后用于逐字节比对）。 */
export function buildStorageProbeContent(probeId: string): Buffer {
  return Buffer.from(`${STORAGE_CONNECTION_PROBE_CONTENT_PREFIX}${probeId}`, 'utf8');
}

/** 有界读取流；超过 maxBytes 立即销毁流，避免异常响应导致内存无限增长。 */
function readStreamBounded(stream: Readable, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = (): void => {
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('error', onError);
      stream.off('aborted', onAborted);
      stream.off('close', onClose);
    };
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!stream.destroyed) stream.destroy();
      reject(error);
    };
    const onData = (chunk: Buffer | string): void => {
      if (settled) return;
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buffer.length;
      if (totalBytes > maxBytes) {
        fail(new ProbeContentMismatchError());
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, totalBytes));
    };
    const onError = (error: Error): void => fail(error);
    const onAborted = (): void => fail(new Error('OSS 探针对象读取流被中止'));
    const onClose = (): void => {
      if (!settled) fail(new Error('OSS 探针对象读取流提前关闭'));
    };

    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
    stream.on('aborted', onAborted);
    stream.on('close', onClose);
  });
}

/** 提取已校验的安全 OSS 错误码/RequestId（绝不返回原始错误文本或敏感信息）。 */
function extractSafeOssErrorMeta(error: unknown): SafeOssErrorMeta {
  const info = getOssClientErrorInfo(error);
  if (info) {
    return {
      ...(info.ossCode ? { ossCode: info.ossCode } : {}),
      ...(info.requestId ? { requestId: info.requestId } : {}),
    };
  }
  const normalized = normalizeOssError(error);
  const ossCode =
    normalized.ossCode !== undefined && !KNOWN_ERROR_CODES.has(normalized.ossCode)
      ? normalized.ossCode
      : undefined;
  return {
    ...(ossCode ? { ossCode } : {}),
    ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
  };
}

/** 构造某一步骤失败的脱敏中文错误（保留安全 OSS 错误码/RequestId）。 */
function createProbeStepFailure(
  step: 'write' | 'read' | 'delete',
  error: unknown,
  message = PROBE_STEP_MESSAGES[step],
): AppException {
  const meta = extractSafeOssErrorMeta(error);
  const hints: string[] = [];
  if (meta.ossCode) hints.push(`错误码：${meta.ossCode}`);
  if (meta.requestId) hints.push(`RequestId：${meta.requestId}`);
  const fullMessage = hints.length > 0 ? `${message}（${hints.join('，')}）` : message;
  const details: Record<string, unknown> = { step };
  if (meta.ossCode) details.ossCode = meta.ossCode;
  if (meta.requestId) details.requestId = meta.requestId;
  return ossUploadFailed(undefined, { message: fullMessage, details });
}

function createProbeReadMismatchFailure(): AppException {
  return createProbeStepFailure('read', undefined, '读取 OSS 探针对象失败：内容与写入不一致');
}

function readFailureMeta(failure: AppException): SafeOssErrorMeta {
  const details = failure.details;
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    return {};
  }
  const record = details as Record<string, unknown>;
  return {
    ...(typeof record.ossCode === 'string' ? { ossCode: record.ossCode } : {}),
    ...(typeof record.requestId === 'string' ? { requestId: record.requestId } : {}),
  };
}

/**
 * 存储连通性测试服务（供 `POST /api/settings/storage/test` 与后续切换存储前校验复用）。
 *
 * 执行流程：
 * 1. 校验 OSS 配置完整且格式/范围合法（不读取/输出密钥值）；
 * 2. 使用短有效期（900 秒）调用 STS AssumeRole，并为探针对象生成仅 `oss:PutObject` 的最小权限 Session Policy；
 * 3. 使用服务端 OSS 客户端（RAM 用户凭证，需求 4.1.4 允许）在配置前缀下写入随机极小探针对象；
 * 4. `GetObject` 读取并逐字节校验内容；
 * 5. 在 `finally` 中尽力删除探针（即使写入/读取失败也尝试清理），不残留探针对象；
 * 6. 返回成功或脱敏失败原因；不触碰数据库、用户文件与真实上传会话，不返回任何密钥、临时凭证或签名 URL。
 */
@Injectable()
export class StorageConnectionTestService {
  constructor(
    private readonly config: AppConfigService,
    private readonly ossConfigStatus: OssConfigStatusService,
    private readonly ossStsCredentials: OssStsCredentialsService,
    @InjectOssClient() private readonly ossClient: OssClient,
    @Optional() private readonly logger?: PinoLogger,
  ) {
    this.logger?.setContext(StorageConnectionTestService.name);
  }

  /** 读取探针对象并校验内容与写入一致；所有异常均转换为脱敏的业务异常。 */
  private async readAndVerifyProbe(objectKey: string, expected: Buffer): Promise<void> {
    let stream: Readable | undefined;
    try {
      const result = await this.ossClient.getObject({ objectKey });
      stream = result.stream;
      if (typeof result.contentLength === 'number' && result.contentLength !== expected.length) {
        throw new ProbeContentMismatchError();
      }
      const actual = await readStreamBounded(stream, expected.length + 1);
      if (actual.length !== expected.length || !actual.equals(expected)) {
        throw new ProbeContentMismatchError();
      }
    } catch (error) {
      if (stream && !stream.destroyed) stream.destroy();
      if (error instanceof ProbeContentMismatchError) {
        throw createProbeReadMismatchFailure();
      }
      throw createProbeStepFailure('read', error);
    }
  }

  private normalizePrimaryFailure(step: StorageConnectionProbeStep, error: unknown): AppException {
    if (error instanceof AppException) return error;
    if (step === 'sts') {
      return ossStsFailed(error, { message: '获取 OSS 临时凭证失败，请稍后重试' });
    }
    if (step === 'write' || step === 'read' || step === 'delete') {
      return createProbeStepFailure(step, error);
    }
    return storageNotConfigured();
  }

  private logSuccess(objectKey: string, startedAt: number): void {
    if (!this.logger?.info) return;
    this.logger.info(
      redactSensitiveValue({
        storageType: 'OSS',
        operation: 'testConnection',
        objectKey,
        outcome: 'success',
        durationMs: Date.now() - startedAt,
      }),
      'OSS 连接测试成功',
    );
  }

  private logFailure(
    step: StorageConnectionProbeStep,
    objectKey: string | undefined,
    failure: AppException,
    startedAt: number,
    message = 'OSS 连接测试失败',
  ): void {
    if (!this.logger?.error) return;
    const meta = readFailureMeta(failure);
    this.logger.error(
      redactSensitiveValue({
        storageType: 'OSS',
        operation: 'testConnection',
        ...(objectKey !== undefined ? { objectKey } : {}),
        step,
        outcome: 'failure',
        errorCode: failure.code,
        ...(meta.ossCode !== undefined ? { ossCode: meta.ossCode } : {}),
        ...(meta.requestId !== undefined ? { requestId: meta.requestId } : {}),
        durationMs: Date.now() - startedAt,
      }),
      message,
    );
  }

  async testOssConnection(): Promise<StorageConnectionTestResult> {
    const startedAt = Date.now();

    const configCheck = this.ossConfigStatus.checkOssConfig();
    if (!configCheck.complete) {
      const failure = storageNotConfigured({
        message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
        details: {
          missingVariables: [...configCheck.missingVariables],
          issues: configCheck.issues.map((issue) => ({ ...issue })),
        },
      });
      this.logFailure('config', undefined, failure, startedAt);
      throw failure;
    }

    const probeId = randomUUID();
    let probeObjectKey: string;
    try {
      probeObjectKey = buildStorageProbeObjectKey(this.config.ossUploadPrefix, probeId);
    } catch (error) {
      const failure = error instanceof AppException ? error : storageNotConfigured();
      this.logFailure('config', undefined, failure, startedAt);
      throw failure;
    }
    const probeContent = buildStorageProbeContent(probeId);

    let currentStep: StorageConnectionProbeStep = 'sts';
    let probeAttempted = false;
    let primaryFailure: AppException | undefined;
    let cleanupFailure: AppException | undefined;

    try {
      // 1. 短期 STS AssumeRole（仅验证角色可扮演与最小权限策略合法；临时凭证不落库、不记录、不返回）
      await this.ossStsCredentials.createUploadCredentials({
        sessionId: `storage-test-${probeId}`,
        objectKey: probeObjectKey,
        durationSeconds: STORAGE_CONNECTION_TEST_STS_DURATION_SECONDS,
      });

      // 2. 写入随机探针对象；先标记已尝试写入，确保后续任一步失败（含写入本身失败）都会尽力清理
      currentStep = 'write';
      probeAttempted = true;
      const putInput: OssPutObjectInput = {
        objectKey: probeObjectKey,
        body: probeContent,
        contentType: STORAGE_CONNECTION_TEST_CONTENT_TYPE,
      };
      try {
        await this.ossClient.putObject(putInput);
      } catch (error) {
        throw createProbeStepFailure('write', error);
      }

      // 3. 读取探针并逐字节校验可读性
      currentStep = 'read';
      await this.readAndVerifyProbe(probeObjectKey, probeContent);
    } catch (error) {
      primaryFailure = this.normalizePrimaryFailure(currentStep, error);
    } finally {
      // 4. 无论成功或中途失败均尽力删除探针；对象不存在由客户端视为幂等成功
      if (probeAttempted) {
        try {
          await this.ossClient.deleteObject({ objectKey: probeObjectKey });
        } catch (error) {
          cleanupFailure = createProbeStepFailure('delete', error);
        }
      }
    }

    if (primaryFailure) {
      if (cleanupFailure) {
        this.logFailure(
          'delete',
          probeObjectKey,
          cleanupFailure,
          startedAt,
          'OSS 连接测试探针清理失败',
        );
      }
      this.logFailure(currentStep, probeObjectKey, primaryFailure, startedAt);
      throw primaryFailure;
    }

    if (cleanupFailure) {
      this.logFailure('delete', probeObjectKey, cleanupFailure, startedAt);
      throw cleanupFailure;
    }

    this.logSuccess(probeObjectKey, startedAt);
    return {
      success: true,
      message: STORAGE_CONNECTION_TEST_SUCCESS_MESSAGE,
    };
  }
}
