import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform, TransformCallback } from 'node:stream';
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma, StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
import { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import {
  AppException,
  badRequest,
  notFound,
  validationError,
} from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import {
  createStorageError,
  ossPartLimitExceeded,
  ossStsFailed,
  ossUploadFailed,
  storageNotConfigured,
  storageTypeMismatch,
} from '../common/errors/storage-errors';
import { KeyedMutex } from '../common/keyed-mutex';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { AppConfigService } from '../config/app-config.service';
import {
  calculateTotalChunks,
  categoryForExtension,
  extractExtension,
  getExpectedChunkSize,
  mimeTypeForExtension,
  validateOriginalFileName,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { OssStsCredentialsService } from '../settings/oss-sts-credentials.service';
import { SystemSettingsService } from '../settings/system-settings.service';
import { getOssClientErrorInfo, isOssNoSuchUploadError } from '../storage/oss/oss-client.errors';
import { InjectOssClient, type OssClient } from '../storage/oss/oss-client.types';
import {
  generateOssObjectKey,
  OSS_OBJECT_KEY_STORAGE_MAX_LENGTH,
} from '../storage/oss/oss-object-key';
import { isValidOssObjectKey, isValidOssUploadId } from '../storage/oss/oss-protocol';
import { getStsClientErrorInfo } from '../storage/oss/sts-client.errors';
import { StorageService } from '../storage/storage.types';
import { OssCompleteService } from './oss-complete.service';
import {
  OssMergingRecoveryService,
  type OssMergingRecoveryResult,
} from './oss-merging-recovery.service';
import { checkOssPartConstraints, ossPartConstraintLimits } from './oss-part-limits';
import {
  buildOssChunkStorageKey,
  OssPartsReconcileService,
  type OssPartReconcileResult,
} from './oss-parts-reconcile.service';
import {
  isOssPartRecordCompatible,
  ossPartConflict,
  parseOssPartIndex,
  parseOssPartReport,
} from './oss-part-report';
import { InitUploadDto } from './uploads.dto';
import { persistCompletedFileRecord } from './uploads-complete-persistence';
import { toUploadCompleteResult, UploadCompleteResult } from './uploads-complete.types';
import { FILE_CRC64_REQUIRED_MESSAGE, resolveFileCrc64ForStorageType } from './uploads-crc64';

/** init 响应中的 OSS 直传所需信息（仅 OSS 会话返回）。 */
export interface UploadInitOssInfo {
  /** 0 字节 OSS 会话不创建分片上传任务，uploadId 为 null。 */
  uploadId: string | null;
  objectKey: string;
  /** 会话的 OSS Bucket 快照；浏览器 V1 签名 CanonicalizedResource 需要，非密钥。 */
  bucket: string;
  /** 浏览器直传使用的 HTTPS 自定义域名（来自 OSS_CUSTOM_DOMAIN）。 */
  customDomain: string;
  chunkSize: number;
  totalChunks: number;
  /** STS 短期临时凭证；不落库、不写日志，也不包含永久 AccessKey/Secret。 */
  credentials: UploadInitOssCredentials;
}

export interface UploadInitOssCredentials {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  /** ISO 8601 UTC 过期时间。 */
  expiration: string;
}

export interface UploadInitResult {
  sessionId: string;
  storageType: StorageType;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  missingChunks: number[];
  status: 'created' | 'resumed';
  expiresAt: string;
  /** 仅 storageType=OSS 时返回；LOCAL 响应保持原有结构不变。 */
  oss?: UploadInitOssInfo;
}

/**
 * 临时凭证续期响应（POST /api/uploads/:sessionId/credentials）。
 * 结构对应 init 响应中的 OSS 凭证字段，不返回会话分片状态，也不改变会话本身：
 * - uploadId/objectKey 为会话创建时固化的值（0 字节 OSS 会话 uploadId 为 null）；
 * - bucket 为会话的 OSS Bucket 快照，用于浏览器 V1 签名，非密钥；
 * - credentials 为本次重新 AssumeRole 得到的新短期凭证，不落库、不写日志；
 * - expiresAt 为上传会话过期时间，与续期前一致（不延长会话）。
 */
export interface UploadCredentialsResult {
  storageType: StorageType;
  uploadId: string | null;
  objectKey: string;
  /** 会话的 OSS Bucket 快照；浏览器 V1 签名 CanonicalizedResource 需要，非密钥。 */
  bucket: string;
  customDomain: string;
  credentials: UploadInitOssCredentials;
  /** 上传会话过期时间（ISO 8601 UTC），续期前后保持不变。 */
  expiresAt: string;
}

export interface UploadSessionChunkState {
  uploadedChunks: number[];
  missingChunks: number[];
}

export interface UploadChunkResult {
  chunkIndex: number;
  size: number;
  checksum: string;
}

export interface OssPartReportResult {
  chunkIndex: number;
  size: number;
  checksum: string;
  etag: string;
}

/**
 * 已结束 OSS 会话中止重试结果：
 * - aborted：本次 AbortMultipartUpload 成功（含 NoSuchUpload），已清空 uploadId/对象键；
 * - skipped：非 OSS/非结束状态/0 字节/已成功清空（uploadId 与对象键均为空），无需调用 OSS；
 * - failed：Abort 失败或清理待中止标记失败，保留 uploadId/对象键供后续重试；
 * - missing_upload_id：非 0 字节结束态会话缺少 uploadId（但仍有对象键），无法调用 Abort，需统计关注；
 * - missing_object_key：有 uploadId 但缺少对象键，无法调用 Abort，需统计关注。
 */
export type OssAbortRetryResult =
  'aborted' | 'skipped' | 'failed' | 'missing_upload_id' | 'missing_object_key';

export interface UploadSessionQueryResult {
  sessionId: string;
  storageType: StorageType;
  status: UploadSessionStatus;
  originalName: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  uploadedChunks: number[];
  missingChunks: number[];
  expiresAt: string;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{32}$/;
const STAT_CONCURRENCY = 32;
/**
 * 单次卡住 MERGING 恢复查询的批量上限（LOCAL 与 OSS 各自最多处理该数量）。
 * 超出部分留待下次启动自检/定时清理继续处理，避免存量过多时单轮串行拖慢启动或占用事件循环。
 */
export const STALE_MERGING_RECOVERY_BATCH_LIMIT = 50;
/** 与 upload_sessions.oss_upload_id VARCHAR(255) 对齐。 */
const OSS_UPLOAD_ID_MAX_LENGTH = 255;
const CHUNK_INDEX_PATTERN = /^\d{1,15}$/;
/** 允许执行/重试 AbortMultipartUpload 的已结束会话状态（ACTIVE 需先由取消接口标记 CANCELED）。 */
const ENDED_OSS_ABORT_STATUSES = new Set<UploadSessionStatus>([
  UploadSessionStatus.CANCELED,
  UploadSessionStatus.EXPIRED,
  UploadSessionStatus.FAILED,
]);

/**
 * 解析本地分片路径中的序号格式；非法格式返回 null。
 * 调用方需先完成会话归属与存储类型校验，再抛出 400 或 409 STORAGE_TYPE_MISMATCH。
 */
function tryParseChunkIndex(raw: string): number | null {
  if (!CHUNK_INDEX_PATTERN.test(raw)) {
    return null;
  }
  const index = Number(raw);
  return Number.isSafeInteger(index) ? index : null;
}

/**
 * STS 签发失败后对 OSS 会话的处置策略：
 * - delete：本次 init 新建的会话直接删除（不留 ACTIVE/无凭证坏会话），并尽力 abort 刚创建的 OSS 上传任务；
 * - mark_failed：本次 init 补齐准备的遗留会话标记 FAILED 并尽力 abort；
 * - retain：既有已准备会话续传时保留 ACTIVE 原会话，重试 init 可续传并重新签发凭证。
 */
type OssInitStsFailureCleanup = 'delete' | 'mark_failed' | 'retain';

interface OssCreatePlan {
  userId: bigint;
  sessionId: string;
  fingerprint: string;
  fileName: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  fileHash: string;
  fileCrc64: string;
  objectKey: string;
  bucket: string;
  contentType: string;
}

type InitPhaseOneResult =
  | { kind: 'local'; session: UploadSession; resumed: boolean }
  | { kind: 'oss_prepared'; session: UploadSession; resumed: boolean }
  | {
      kind: 'oss_resume_prepared';
      session: UploadSession;
      fileCrc64: string | null;
      bucket: string;
    }
  | { kind: 'oss_legacy_prepare'; active: UploadSession; fileCrc64: string | null }
  | { kind: 'oss_create_plan'; plan: OssCreatePlan };

type SecondPhaseOutcome =
  | { kind: 'created'; session: UploadSession }
  | { kind: 'resumed_local'; session: UploadSession }
  | { kind: 'resumed_oss_prepared'; session: UploadSession }
  | { kind: 'resumed_oss_unprepared'; session: UploadSession }
  | { kind: 'session_state'; session: UploadSession | null };

class ChunkCorruptedError extends Error {
  constructor(public readonly chunkIndex: number) {
    super('分片数据损坏');
    this.name = 'ChunkCorruptedError';
  }
}

class FileHashMismatchError extends Error {
  constructor(public readonly reason: 'size' | 'hash') {
    super('整文件校验失败');
    this.name = 'FileHashMismatchError';
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Injectable()
export class UploadsService implements OnApplicationBootstrap {
  private readonly chunkLocks = new KeyedMutex();
  private readonly initLocks = new KeyedMutex();
  /** 串行化同一会话的 ACTIVE → MERGING 认领（与 activeMerges + 数据库条件更新共同防止并发重复合并）。 */
  private readonly mergeLocks = new KeyedMutex();
  private readonly activeMerges = new Set<string>();
  /** 同一会话正在进行中的后台 Abort 重试，避免重复取消/并发触发重复调用 OSS。 */
  private readonly abortRetriesInFlight = new Set<string>();
  /** 串行化卡住 MERGING 恢复（启动后台触发、清理任务与直接调用互斥，避免并发重复扫描/认领）。 */
  private readonly staleMergingRecoveryLock = new KeyedMutex();
  /** 启动阶段后台恢复任务：用于启动自检与启动钩子去重，并支持测试/诊断等待其完成。 */
  private staleMergingRecoveryTask: Promise<void> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
    private readonly settings: SystemSettingsService,
    private readonly ossPartReconciler: OssPartsReconcileService,
    private readonly ossStsCredentials: OssStsCredentialsService,
    private readonly ossCompleteService: OssCompleteService,
    private readonly ossMergingRecovery: OssMergingRecoveryService,
    @InjectOssClient() private readonly ossClient: OssClient,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(UploadsService.name);
  }

  onApplicationBootstrap(): void {
    // 仅后台调度恢复：慢/失败的 OSS 请求不得阻塞应用初始化与端口监听（TODO 9.3）。
    this.scheduleStaleMergingRecovery('startup_hook');
  }

  /**
   * 后台异步调度卡住 MERGING 会话恢复（TODO 4.7/9.3）：
   * - 使用 setImmediate 延后到当前启动流程之后执行，不阻塞应用初始化、监听与请求处理；
   * - 启动自检与启动钩子重复触发时去重，只保留一个后台任务；
   * - 与清理任务/直接调用共用串行锁；任何异常（含日志异常）均完整捕获并脱敏，不产生未处理 rejection。
   */
  scheduleStaleMergingRecovery(source: 'startup_hook' | 'startup_check'): void {
    if (this.staleMergingRecoveryTask) {
      this.logger.info(
        {
          operation: 'scheduleStaleMergingRecovery',
          source,
          outcome: 'skipped',
          reason: 'already_scheduled',
        },
        '后台合并会话恢复已调度，跳过重复触发',
      );
      return;
    }
    const task = new Promise<void>((resolve) => {
      setImmediate(() => {
        void this.runBackgroundStaleMergingRecovery(source)
          .catch(() => undefined)
          .finally(resolve);
      });
    });
    this.staleMergingRecoveryTask = task;
    void task.finally(() => {
      if (this.staleMergingRecoveryTask === task) {
        this.staleMergingRecoveryTask = undefined;
      }
    });
  }

  /** 等待后台启动恢复任务结束（供测试/诊断使用；不会触发新的恢复）。 */
  async waitForStaleMergingRecoveryIdle(): Promise<void> {
    const task = this.staleMergingRecoveryTask;
    if (task) {
      await task;
    }
  }

  private async runBackgroundStaleMergingRecovery(
    source: 'startup_hook' | 'startup_check',
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      const recovered = await this.recoverStaleMergingSessions();
      if (recovered > 0) {
        this.logger.warn(
          {
            operation: 'recoverStaleMerging',
            source,
            recovered,
            outcome: 'recovered',
            durationMs: Date.now() - startedAt,
          },
          '后台恢复了卡在合并中的上传会话',
        );
      }
    } catch (error) {
      try {
        this.logger.error(
          {
            operation: 'recoverStaleMerging',
            source,
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '后台恢复合并会话失败',
        );
      } catch {
        // 日志异常也不得逃逸为未处理 rejection
      }
    }
  }

  private get sessionTtlMs(): number {
    return this.config.uploadSessionTtlDays * 24 * 60 * 60 * 1000;
  }

  async init(userId: bigint, dto: InitUploadDto): Promise<UploadInitResult> {
    const startedAt = Date.now();
    const fileName = dto.fileName;
    const fileNameError = validateOriginalFileName(fileName);
    if (fileNameError) {
      throw validationError('请求参数校验失败', [{ field: 'fileName', message: fileNameError }]);
    }

    if (!Number.isSafeInteger(dto.totalSize) || dto.totalSize < 0) {
      throw validationError('请求参数校验失败', [
        { field: 'totalSize', message: '文件大小必须为非负安全整数' },
      ]);
    }
    if (dto.totalSize > this.config.maxFileSize) {
      throw new AppException(
        ErrorCode.FILE_TOO_LARGE,
        `文件大小超过限制（最大 ${this.config.maxFileSize} 字节）`,
        400,
        { maxFileSize: this.config.maxFileSize },
      );
    }

    const fingerprint = dto.fingerprint.toLowerCase();
    const fileHash = dto.fileHash.toLowerCase();
    if (!HASH_PATTERN.test(fingerprint) || !HASH_PATTERN.test(fileHash)) {
      throw validationError('请求参数校验失败', [
        { field: 'fingerprint', message: '文件指纹必须为 64 位十六进制字符串' },
        { field: 'fileHash', message: '文件哈希必须为 64 位十六进制字符串' },
      ]);
    }

    // fileCrc64 格式校验与存储类型无关：非法值在进入事务前拦截，避免产生任何副作用。
    if (dto.fileCrc64 !== undefined) {
      resolveFileCrc64ForStorageType(StorageType.LOCAL, dto.fileCrc64);
    }

    const chunkSize = this.config.chunkSize;
    const totalChunks = calculateTotalChunks(dto.totalSize, chunkSize);
    const ttlMs = this.sessionTtlMs;

    // 同一用户串行化 init：避免并发请求重复执行 OSS InitiateMultipartUpload；
    // 跨实例并发仍由事务内用户行锁 + 二次检查保证只保留一个有效 ACTIVE 会话。
    return this.initLocks.runExclusive(`user:${userId.toString()}`, async () => {
      const first = await this.prisma.$transaction<InitPhaseOneResult>(
        async (tx) => {
          // 串行化同一用户的 init（行锁仅在短事务内持有，绝不在事务内等待 OSS 网络）
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
          const now = new Date();

          // 过期但仍标记 ACTIVE 的旧会话不复用，顺手标记为 EXPIRED
          await tx.uploadSession.updateMany({
            where: {
              userId,
              fingerprint,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: { lte: now },
            },
            data: { status: UploadSessionStatus.EXPIRED },
          });

          // 续传匹配不限定存储类型：优先命中该用户该指纹的未过期 ACTIVE 会话，
          // 并保持其原始 storageType（系统模式切换不改变已有会话的存储类型）。
          const active = await tx.uploadSession.findFirst({
            where: {
              userId,
              fingerprint,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: { gt: now },
            },
            orderBy: { createdAt: 'desc' },
          });

          if (active) {
            const resolved = await this.resolveActiveSessionTx(tx, active, dto, fileName, ttlMs);
            if (resolved.kind === 'local') {
              return { kind: 'local', session: resolved.session, resumed: true };
            }
            if (resolved.kind === 'oss_prepared') {
              return { kind: 'oss_prepared', session: resolved.session, resumed: true };
            }
            // oss_resume_prepared：已准备 OSS 会话在事务提交后再 ListParts 对账，
            // 避免在数据库事务内等待 OSS 网络；oss_legacy_prepare 需在事务外 Initiate。
            return resolved;
          }

          // 未命中活跃会话：按当前系统模式创建新会话并固化 storageType。
          const storageType = await this.settings.getStorageMode();
          if (storageType === StorageType.LOCAL) {
            const fileCrc64 = resolveFileCrc64ForStorageType(StorageType.LOCAL, dto.fileCrc64);
            const created = await tx.uploadSession.create({
              data: {
                id: randomUUID(),
                userId,
                fingerprint,
                originalName: fileName,
                totalSize: BigInt(dto.totalSize),
                chunkSize,
                totalChunks,
                fileHash,
                storageType: StorageType.LOCAL,
                fileCrc64,
                status: UploadSessionStatus.ACTIVE,
                expiresAt: new Date(Date.now() + ttlMs),
              },
            });
            return { kind: 'local', session: created, resumed: false };
          }

          // OSS 新会话：先校验配置与分片限制，再离开事务执行 Initiate。
          this.assertOssConfigured();
          if (dto.totalSize > 0) {
            const violation = checkOssPartConstraints({
              totalSize: dto.totalSize,
              chunkSize,
              totalChunks,
            });
            if (violation) {
              throw ossPartLimitExceeded({
                details: {
                  reason: violation.reason,
                  totalChunks: violation.totalChunks,
                  chunkSize: violation.chunkSize,
                  totalSize: violation.totalSize,
                  ...ossPartConstraintLimits(),
                },
              });
            }
          }
          const fileCrc64 = this.requireOssFileCrc64(dto.fileCrc64);
          const bucket = this.requireOssBucket();

          if (dto.totalSize === 0) {
            // 0 字节 OSS 文件：不调用分片上传、不生成 uploadId，仅固化对象键与存储类型。
            const sessionId = randomUUID();
            const objectKey = this.buildOssObjectKey(sessionId, fileName);
            const created = await tx.uploadSession.create({
              data: {
                id: sessionId,
                userId,
                fingerprint,
                originalName: fileName,
                totalSize: BigInt(0),
                chunkSize,
                totalChunks: 0,
                fileHash,
                storageType: StorageType.OSS,
                ossUploadId: null,
                ossObjectKey: objectKey,
                ossBucket: bucket,
                fileCrc64,
                status: UploadSessionStatus.ACTIVE,
                expiresAt: new Date(Date.now() + ttlMs),
              },
            });
            return { kind: 'oss_prepared', session: created, resumed: false };
          }

          const sessionId = randomUUID();
          const objectKey = this.buildOssObjectKey(sessionId, fileName);
          const contentType = mimeTypeForExtension(extractExtension(fileName));
          return {
            kind: 'oss_create_plan',
            plan: {
              userId,
              sessionId,
              fingerprint,
              fileName,
              totalSize: dto.totalSize,
              chunkSize,
              totalChunks,
              fileHash,
              fileCrc64,
              objectKey,
              bucket,
              contentType,
            },
          };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );

      if (first.kind === 'local') {
        const chunkState = await this.getActualChunkState(first.session);
        return this.buildInitResult(first.session, first.resumed, chunkState, startedAt);
      }
      if (first.kind === 'oss_prepared') {
        const chunkState = await this.getOssChunkState(first.session);
        return this.buildOssInitResult(
          first.session,
          first.resumed,
          chunkState,
          startedAt,
          // 新建 OSS 会话（当前仅 0 字节）在 STS 失败时回滚删除；既有会话续传保留 ACTIVE 以便重试。
          first.resumed ? 'retain' : 'delete',
        );
      }
      if (first.kind === 'oss_resume_prepared') {
        return this.resumePreparedOssSession(
          first.session,
          { fileCrc64: first.fileCrc64, bucket: first.bucket },
          startedAt,
        );
      }
      if (first.kind === 'oss_legacy_prepare') {
        return this.prepareLegacyOssSession(first.active, first.fileCrc64, startedAt);
      }
      return this.createOssSessionFromPlan(first.plan, startedAt);
    });
  }

  /**
   * 校验并续传/补齐已命中的 ACTIVE 会话：
   * - LOCAL：原流程完全不变；
   * - OSS 且已准备（有 uploadId/objectKey）：不在事务内修改会话，提交后由
   *   resumePreparedOssSession 执行 ListParts 对账，成功后再刷新过期时间/补齐快照；
   * - OSS 0 字节（只有对象键）：无需对账，刷新过期时间并补齐缺失快照；
   * - OSS 但缺少 uploadId 或对象键（3.3 遗留会话）：返回待准备信息，由调用方在事务外 Initiate。
   */
  private async resolveActiveSessionTx(
    tx: Prisma.TransactionClient,
    active: UploadSession,
    dto: InitUploadDto,
    fileName: string,
    ttlMs: number,
  ): Promise<
    | { kind: 'local'; session: UploadSession }
    | { kind: 'oss_prepared'; session: UploadSession }
    | {
        kind: 'oss_resume_prepared';
        session: UploadSession;
        fileCrc64: string | null;
        bucket: string;
      }
    | { kind: 'oss_legacy_prepare'; active: UploadSession; fileCrc64: string | null }
  > {
    if (active.totalSize !== BigInt(dto.totalSize) || active.originalName !== fileName) {
      throw new AppException(
        ErrorCode.CONFLICT,
        '相同指纹的上传会话参数不一致，请重新选择文件上传',
        409,
      );
    }

    const expiresAt = new Date(Date.now() + ttlMs);
    if (active.storageType === StorageType.LOCAL) {
      const fileCrc64 = resolveFileCrc64ForStorageType(StorageType.LOCAL, dto.fileCrc64);
      const updated = await tx.uploadSession.update({
        where: { id: active.id },
        data: {
          expiresAt,
          // 旧会话未记录 CRC64 时用本次请求补齐；已有值保持不变。
          ...(active.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
        },
      });
      return { kind: 'local', session: updated };
    }

    // 续传 OSS 会话必须依赖可用 OSS 配置，缺失/非法时明确报配置错误，绝不降级为本地会话。
    this.assertOssConfigured();
    const fileCrc64 = resolveFileCrc64ForStorageType(StorageType.OSS, dto.fileCrc64);
    const bucket = this.requireOssBucket();

    if (active.totalChunks === 0) {
      // 0 字节会话无需 uploadId；若历史数据缺少对象键/桶快照则补齐，不调用任何 OSS 接口。
      const objectKey =
        active.ossObjectKey &&
        active.ossObjectKey.length <= OSS_OBJECT_KEY_STORAGE_MAX_LENGTH &&
        isValidOssObjectKey(active.ossObjectKey)
          ? active.ossObjectKey
          : this.buildOssObjectKey(active.id, active.originalName);
      const updated = await tx.uploadSession.update({
        where: { id: active.id },
        data: {
          expiresAt,
          ...(active.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
          ...(active.ossObjectKey ? {} : { ossObjectKey: objectKey }),
          ...(active.ossBucket ? {} : { ossBucket: bucket }),
        },
      });
      return { kind: 'oss_prepared', session: updated };
    }

    if (active.ossUploadId && active.ossObjectKey) {
      // 续传 OSS 会话需在事务提交后调用 ListParts 对账（网络调用不放进事务）：
      // 对账成功后再刷新过期时间并补齐快照；对账失败时原会话（含 expiresAt）保持不变。
      return { kind: 'oss_resume_prepared', session: active, fileCrc64, bucket };
    }

    return { kind: 'oss_legacy_prepare', active, fileCrc64 };
  }

  /**
   * 准备 3.3 遗留的未准备 OSS 会话：在事务外生成对象键并 InitiateMultipartUpload，
   * 成功后用短事务写回 uploadId/objectKey/bucket/过期时间。失败时将原会话标记 FAILED，
   * 保证不留下无 uploadId 的 ACTIVE 坏会话；Initiate 失败返回脱敏的 OSS_UPLOAD_FAILED。
   */
  private async prepareLegacyOssSession(
    active: UploadSession,
    fileCrc64: string | null,
    startedAt: number,
  ): Promise<UploadInitResult> {
    const contentType = mimeTypeForExtension(extractExtension(active.originalName));
    let objectKey: string | undefined;
    let uploadId: string;
    try {
      objectKey =
        active.ossObjectKey &&
        active.ossObjectKey.length <= OSS_OBJECT_KEY_STORAGE_MAX_LENGTH &&
        isValidOssObjectKey(active.ossObjectKey)
          ? active.ossObjectKey
          : this.buildOssObjectKey(active.id, active.originalName);
      const initiated = await this.ossClient.initiateMultipartUpload({ objectKey, contentType });
      uploadId = this.requireInitiatedUploadId(initiated.uploadId);
    } catch (error) {
      const sanitized = this.toSanitizedOssInitError(error);
      await this.markOssResumePreparationFailed(active);
      this.logOssPrepareFailure(active.id, objectKey, sanitized, startedAt);
      throw sanitized;
    }

    const bucket = this.requireOssBucket();
    const ttlMs = this.sessionTtlMs;
    let outcome: SecondPhaseOutcome;
    try {
      outcome = await this.prisma.$transaction<SecondPhaseOutcome>(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${active.userId} FOR UPDATE`;
          const now = new Date();
          const current = await tx.uploadSession.findUnique({ where: { id: active.id } });
          if (!current) {
            return { kind: 'session_state', session: null };
          }
          if (current.storageType !== StorageType.OSS) {
            return { kind: 'session_state', session: current };
          }
          if (current.status !== UploadSessionStatus.ACTIVE || current.expiresAt <= now) {
            return { kind: 'session_state', session: current };
          }
          if (current.ossUploadId && current.ossObjectKey) {
            // 并发请求已先完成准备：保留已有的 uploadId/对象键，清理本次多余的上传任务；
            // 续传所需的过期刷新/快照补齐与 ListParts 对账由 resumePreparedOssSession 在事务外完成。
            return { kind: 'resumed_oss_prepared', session: current };
          }
          const updated = await tx.uploadSession.update({
            where: { id: current.id },
            data: {
              expiresAt: new Date(Date.now() + ttlMs),
              ossUploadId: uploadId,
              ossObjectKey: objectKey,
              ossBucket: bucket,
              ...(current.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
            },
          });
          // 旧占位会话不应存在有效分片记录；新 uploadId 从空分片开始。
          await tx.uploadChunk.deleteMany({ where: { sessionId: current.id } });
          return { kind: 'created', session: updated };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (error) {
      await this.abortInitiatedOssUpload(objectKey, uploadId, active.id);
      throw error;
    }

    if (outcome.kind === 'session_state') {
      await this.abortInitiatedOssUpload(objectKey, uploadId, active.id);
      if (!outcome.session) {
        throw notFound('上传会话不存在');
      }
      if (outcome.session.storageType === StorageType.OSS) {
        throw this.stateException(outcome.session);
      }
      throw new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，请重试', 409);
    }
    if (outcome.kind === 'resumed_oss_prepared') {
      await this.abortInitiatedOssUpload(objectKey, uploadId, active.id);
      return this.resumePreparedOssSession(
        outcome.session,
        {
          fileCrc64: outcome.session.fileCrc64 ?? fileCrc64,
          bucket: outcome.session.ossBucket ?? bucket,
        },
        startedAt,
      );
    }
    // outcome.kind === 'created'：原会话已成功补齐 uploadId/对象键，按续传返回（无已上传分片）。
    const chunkState = this.buildChunkState(new Set<number>(), outcome.session.totalChunks);
    return this.buildOssInitResult(outcome.session, true, chunkState, startedAt, 'mark_failed');
  }

  /**
   * 按第一阶段计划创建 OSS 会话：先调用 InitiateMultipartUpload（0 字节已在事务内处理），
   * 再用短事务写入会话；任一步失败都中止已创建的 OSS 上传任务（尽力）且不留下 ACTIVE 会话。
   */
  private async createOssSessionFromPlan(
    plan: OssCreatePlan,
    startedAt: number,
  ): Promise<UploadInitResult> {
    let uploadId: string;
    try {
      const initiated = await this.ossClient.initiateMultipartUpload({
        objectKey: plan.objectKey,
        contentType: plan.contentType,
      });
      uploadId = this.requireInitiatedUploadId(initiated.uploadId);
    } catch (error) {
      const sanitized = this.toSanitizedOssInitError(error);
      this.logOssPrepareFailure(plan.sessionId, plan.objectKey, sanitized, startedAt);
      throw sanitized;
    }

    const ttlMs = this.sessionTtlMs;
    let outcome: SecondPhaseOutcome;
    try {
      outcome = await this.prisma.$transaction<SecondPhaseOutcome>(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${plan.userId} FOR UPDATE`;
          const now = new Date();
          await tx.uploadSession.updateMany({
            where: {
              userId: plan.userId,
              fingerprint: plan.fingerprint,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: { lte: now },
            },
            data: { status: UploadSessionStatus.EXPIRED },
          });
          const active = await tx.uploadSession.findFirst({
            where: {
              userId: plan.userId,
              fingerprint: plan.fingerprint,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: { gt: now },
            },
            orderBy: { createdAt: 'desc' },
          });
          if (active) {
            if (
              active.totalSize !== BigInt(plan.totalSize) ||
              active.originalName !== plan.fileName
            ) {
              throw new AppException(
                ErrorCode.CONFLICT,
                '相同指纹的上传会话参数不一致，请重新选择文件上传',
                409,
              );
            }
            if (active.storageType === StorageType.LOCAL) {
              const fileCrc64 = resolveFileCrc64ForStorageType(StorageType.LOCAL, plan.fileCrc64);
              const updated = await tx.uploadSession.update({
                where: { id: active.id },
                data: {
                  expiresAt: new Date(Date.now() + ttlMs),
                  ...(active.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
                },
              });
              return { kind: 'resumed_local', session: updated };
            }
            this.assertOssConfigured();
            const fileCrc64 = this.requireOssFileCrc64(plan.fileCrc64);
            const bucket = this.requireOssBucket();
            if (active.totalChunks === 0) {
              const objectKey =
                active.ossObjectKey && isValidOssObjectKey(active.ossObjectKey)
                  ? active.ossObjectKey
                  : this.buildOssObjectKey(active.id, active.originalName);
              const updated = await tx.uploadSession.update({
                where: { id: active.id },
                data: {
                  expiresAt: new Date(Date.now() + ttlMs),
                  ...(active.fileCrc64 === null ? { fileCrc64 } : {}),
                  ...(active.ossObjectKey ? {} : { ossObjectKey: objectKey }),
                  ...(active.ossBucket ? {} : { ossBucket: bucket }),
                },
              });
              return { kind: 'resumed_oss_prepared', session: updated };
            }
            if (active.ossUploadId && active.ossObjectKey) {
              // 并发请求已创建的 OSS 会话：同样在事务外执行 ListParts 对账，
              // 对账成功后再刷新过期时间/补齐快照；NoSuchUpload 时自动重建。
              return { kind: 'resumed_oss_prepared', session: active };
            }
            return { kind: 'resumed_oss_unprepared', session: active };
          }

          const created = await tx.uploadSession.create({
            data: {
              id: plan.sessionId,
              userId: plan.userId,
              fingerprint: plan.fingerprint,
              originalName: plan.fileName,
              totalSize: BigInt(plan.totalSize),
              chunkSize: plan.chunkSize,
              totalChunks: plan.totalChunks,
              fileHash: plan.fileHash,
              storageType: StorageType.OSS,
              ossUploadId: uploadId,
              ossObjectKey: plan.objectKey,
              ossBucket: plan.bucket,
              fileCrc64: plan.fileCrc64,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: new Date(Date.now() + ttlMs),
            },
          });
          return { kind: 'created', session: created };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (error) {
      await this.abortInitiatedOssUpload(plan.objectKey, uploadId, plan.sessionId);
      throw error;
    }

    if (outcome.kind === 'created') {
      const chunkState = this.buildChunkState(new Set<number>(), outcome.session.totalChunks);
      return this.buildOssInitResult(outcome.session, false, chunkState, startedAt, 'delete');
    }

    await this.abortInitiatedOssUpload(plan.objectKey, uploadId, plan.sessionId);
    if (outcome.kind === 'resumed_local') {
      const chunkState = await this.getActualChunkState(outcome.session);
      return this.buildInitResult(outcome.session, true, chunkState, startedAt);
    }
    if (outcome.kind === 'resumed_oss_prepared') {
      return this.resumePreparedOssSession(
        outcome.session,
        {
          fileCrc64: outcome.session.fileCrc64 ?? plan.fileCrc64,
          bucket: outcome.session.ossBucket ?? plan.bucket,
        },
        startedAt,
      );
    }
    if (outcome.kind === 'resumed_oss_unprepared') {
      throw new AppException(ErrorCode.CONFLICT, '检测到其他上传会话正在初始化，请稍后重试', 409);
    }
    if (!outcome.session) {
      throw notFound('上传会话不存在');
    }
    throw this.stateException(outcome.session);
  }

  /**
   * 续传已准备好的 ACTIVE OSS 会话（TODO 3.7）：
   * - 调用 3.4 对账服务执行一次 ListParts 对账并同步 MySQL，返回真实已完成/缺失分片；
   * - 对账成功后再刷新会话过期时间并补齐缺失快照，随后签发新的 STS 临时凭证；
   * - NoSuchUpload：将旧会话标记 EXPIRED、清理分片记录，并按同一文件指纹创建
   *   使用新对象键/新 uploadId 的 OSS 会话，返回 status='created' 且已完成分片为空；
   * - 网络/超时等对账失败：原会话与分片记录保持不变，返回可重试 OSS_UPLOAD_FAILED，
   *   绝不返回错误的缺失分片列表；对账期间会话变化返回 CONFLICT（409）。
   * 对账只执行一次并直接使用本次结果，避免损坏记录清理后重复对账被 OSS 有效分片自动补写。
   */
  private logOssReconcileFailure(
    session: UploadSession,
    failure: AppException,
    startedAt: number,
    operation: 'resumeUpload' | 'queryUpload',
    rawError?: unknown,
  ): void {
    const details =
      failure.details && typeof failure.details === 'object' && !Array.isArray(failure.details)
        ? (failure.details as Record<string, unknown>)
        : undefined;
    const ossCode = typeof details?.ossCode === 'string' ? details.ossCode : undefined;
    const ossRequestId = typeof details?.requestId === 'string' ? details.requestId : undefined;
    const retryable = typeof details?.retryable === 'boolean' ? details.retryable : undefined;
    this.logger.warn(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        operation,
        outcome: 'failure',
        errorCode: failure.code,
        ...(ossCode ? { ossCode } : {}),
        ...(ossRequestId ? { requestId: ossRequestId } : {}),
        ...(retryable !== undefined ? { retryable } : {}),
        err: sanitizeLogErrorReason(rawError ?? failure),
        durationMs: Date.now() - startedAt,
      },
      operation === 'resumeUpload' ? 'OSS 上传会话续传对账失败' : 'OSS 上传会话查询对账失败',
    );
  }

  private async resumePreparedOssSession(
    session: UploadSession,
    meta: { fileCrc64: string | null; bucket: string },
    startedAt: number,
  ): Promise<UploadInitResult> {
    const reconcileStartedAt = Date.now();
    let result: OssPartReconcileResult;
    try {
      result = await this.ossPartReconciler.reconcile(session);
    } catch (error) {
      if (error instanceof AppException) {
        this.logOssReconcileFailure(session, error, reconcileStartedAt, 'resumeUpload', error);
        throw error;
      }
      const failure = ossUploadFailed(error, { message: '访问 OSS 服务失败，请稍后重试' });
      this.logOssReconcileFailure(session, failure, reconcileStartedAt, 'resumeUpload', error);
      throw failure;
    }

    if (result.status === 'no_such_upload') {
      return this.rebuildOssSessionAfterNoSuchUpload(session, meta, startedAt);
    }
    if (result.status === 'error') {
      const details: Record<string, unknown> = {
        reason: 'oss_reconcile_failed',
        retryable: result.retryableError,
        ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
        ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
      };
      const failure = createStorageError('OSS_UPLOAD_FAILED', {
        message: result.error?.message ?? '访问 OSS 服务失败，请稍后重试',
        details,
      });
      this.logOssReconcileFailure(session, failure, reconcileStartedAt, 'resumeUpload');
      throw failure;
    }
    if (result.status === 'session_changed') {
      const failure = new AppException(
        ErrorCode.CONFLICT,
        result.error?.message ?? '上传会话已变更，请刷新后重试',
        409,
      );
      this.logOssReconcileFailure(session, failure, reconcileStartedAt, 'resumeUpload');
      throw failure;
    }

    const refreshed = await this.refreshResumedOssSession(session, meta);
    if (!refreshed) {
      const failure = new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，请重试', 409);
      this.logOssReconcileFailure(session, failure, reconcileStartedAt, 'resumeUpload');
      throw failure;
    }
    return this.buildOssInitResult(
      refreshed,
      true,
      { uploadedChunks: result.uploadedChunks, missingChunks: result.missingChunks },
      startedAt,
      'retain',
    );
  }

  /**
   * 对账成功后刷新 OSS 续传会话：延长期限并补齐缺失的 fileCrc64/ossBucket 快照。
   * 条件更新保证仅当会话仍为 ACTIVE 且 uploadId/objectKey 未变化时生效；
   * 返回 null 表示对账期间会话已取消/完成/重建，调用方映射为 409。
   */
  private async refreshResumedOssSession(
    session: UploadSession,
    meta: { fileCrc64: string | null; bucket: string },
  ): Promise<UploadSession | null> {
    const expiresAt = new Date(Date.now() + this.sessionTtlMs);
    const fileCrc64 = session.fileCrc64 ?? meta.fileCrc64;
    const bucket = session.ossBucket ?? meta.bucket;
    return this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.uploadSession.updateMany({
          where: {
            id: session.id,
            userId: session.userId,
            storageType: StorageType.OSS,
            status: UploadSessionStatus.ACTIVE,
            expiresAt: { gt: new Date() },
            ossUploadId: session.ossUploadId,
            ossObjectKey: session.ossObjectKey,
          },
          data: {
            expiresAt,
            ...(session.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
            ...(session.ossBucket === null ? { ossBucket: bucket } : {}),
          },
        });
        if (updated.count === 0) {
          return null;
        }
        return tx.uploadSession.findUnique({ where: { id: session.id } });
      },
      { timeout: 10_000, maxWait: 5_000 },
    );
  }

  /**
   * 处理 init 续传对账时 OSS 返回 NoSuchUpload 的自动重建：
   * 1. 按当前分片配置生成新会话 ID/对象键并在事务外调用 InitiateMultipartUpload；
   * 2. 短事务（用户行锁 + 条件复核）将旧会话标记 EXPIRED、删除旧分片记录，
   *    并创建使用新对象键/新 uploadId 的 OSS 会话（同一用户/指纹/文件元数据）；
   * 3. 提交后尽力 AbortMultipartUpload 旧上传任务（不存在视为成功，失败由清理任务兜底）；
   * 4. 为新会话签发 STS 凭证并按 status='created'、已完成分片为空返回。
   * 并发场景：若期间旧会话已被取消/完成/其他请求重建，则中止本次新建的 OSS 上传任务并返回 409，
   * 由前端重试 init（续传已存在的新会话），避免产生多个 ACTIVE 会话。
   */
  private async rebuildOssSessionAfterNoSuchUpload(
    oldSession: UploadSession,
    meta: { fileCrc64: string | null; bucket: string },
    startedAt: number,
  ): Promise<UploadInitResult> {
    const oldUploadId = oldSession.ossUploadId;
    const oldObjectKey = oldSession.ossObjectKey;
    if (!oldUploadId || !oldObjectKey) {
      throw ossUploadFailed(undefined, { message: '上传会话缺少 OSS 分片上传信息，请重新上传' });
    }
    this.assertOssConfigured();
    const fileCrc64 = oldSession.fileCrc64 ?? meta.fileCrc64;
    if (fileCrc64 === null) {
      throw validationError('请求参数校验失败', [
        { field: 'fileCrc64', message: FILE_CRC64_REQUIRED_MESSAGE },
      ]);
    }
    const totalSize = Number(oldSession.totalSize);
    if (!Number.isSafeInteger(totalSize) || totalSize <= 0) {
      throw ossUploadFailed(undefined, { message: '上传会话文件大小异常，请重新上传' });
    }
    const chunkSize = this.config.chunkSize;
    const totalChunks = calculateTotalChunks(totalSize, chunkSize);
    const violation = checkOssPartConstraints({ totalSize, chunkSize, totalChunks });
    if (violation) {
      throw ossPartLimitExceeded({
        details: {
          reason: violation.reason,
          totalChunks: violation.totalChunks,
          chunkSize: violation.chunkSize,
          totalSize: violation.totalSize,
          ...ossPartConstraintLimits(),
        },
      });
    }
    const bucket = this.requireOssBucket();
    const newSessionId = randomUUID();
    const newObjectKey = this.buildOssObjectKey(newSessionId, oldSession.originalName);
    const contentType = mimeTypeForExtension(extractExtension(oldSession.originalName));

    let newUploadId: string;
    try {
      const initiated = await this.ossClient.initiateMultipartUpload({
        objectKey: newObjectKey,
        contentType,
      });
      newUploadId = this.requireInitiatedUploadId(initiated.uploadId);
    } catch (error) {
      const sanitized = this.toSanitizedOssInitError(error);
      this.logOssPrepareFailure(newSessionId, newObjectKey, sanitized, startedAt);
      throw sanitized;
    }

    type RebuildOutcome = { kind: 'created'; session: UploadSession } | { kind: 'conflict' };
    const ttlMs = this.sessionTtlMs;
    let outcome: RebuildOutcome;
    try {
      outcome = await this.prisma.$transaction<RebuildOutcome>(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${oldSession.userId} FOR UPDATE`;
          const now = new Date();
          const currentOld = await tx.uploadSession.findUnique({ where: { id: oldSession.id } });
          if (
            !currentOld ||
            currentOld.userId !== oldSession.userId ||
            currentOld.storageType !== StorageType.OSS ||
            currentOld.status !== UploadSessionStatus.ACTIVE ||
            currentOld.expiresAt <= now ||
            currentOld.ossUploadId !== oldUploadId ||
            currentOld.ossObjectKey !== oldObjectKey
          ) {
            return { kind: 'conflict' };
          }
          const expired = await tx.uploadSession.updateMany({
            where: {
              id: oldSession.id,
              userId: oldSession.userId,
              storageType: StorageType.OSS,
              status: UploadSessionStatus.ACTIVE,
              ossUploadId: oldUploadId,
              ossObjectKey: oldObjectKey,
            },
            data: { status: UploadSessionStatus.EXPIRED },
          });
          if (expired.count === 0) {
            return { kind: 'conflict' };
          }
          await tx.uploadChunk.deleteMany({ where: { sessionId: oldSession.id } });
          const created = await tx.uploadSession.create({
            data: {
              id: newSessionId,
              userId: oldSession.userId,
              fingerprint: oldSession.fingerprint,
              originalName: oldSession.originalName,
              totalSize: oldSession.totalSize,
              chunkSize,
              totalChunks,
              fileHash: oldSession.fileHash,
              storageType: StorageType.OSS,
              ossUploadId: newUploadId,
              ossObjectKey: newObjectKey,
              ossBucket: bucket,
              fileCrc64,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: new Date(Date.now() + ttlMs),
            },
          });
          return { kind: 'created', session: created };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (error) {
      await this.abortStaleOssUpload(newObjectKey, newUploadId, newSessionId);
      throw error;
    }

    if (outcome.kind === 'conflict') {
      await this.abortStaleOssUpload(newObjectKey, newUploadId, newSessionId);
      throw new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，请重新初始化', 409);
    }

    // 旧上传任务在 OSS 侧已不存在（NoSuchUpload），仍尽力 Abort 以兜底可能的残留资源；
    // 失败不阻塞重建结果，旧会话保留 uploadId/objectKey 供后续清理任务重试。
    await this.abortStaleOssUpload(oldObjectKey, oldUploadId, oldSession.id);
    this.logger.info(
      {
        storageType: StorageType.OSS,
        sessionId: newSessionId,
        objectKey: newObjectKey,
        previousSessionId: oldSession.id,
        previousObjectKey: oldObjectKey,
        operation: 'rebuildOssSessionOnNoSuchUpload',
        outcome: 'rebuilt',
        totalChunks,
        durationMs: Date.now() - startedAt,
      },
      'OSS 上传任务已失效，已自动重建上传会话',
    );
    const chunkState = this.buildChunkState(new Set<number>(), outcome.session.totalChunks);
    return this.buildOssInitResult(outcome.session, false, chunkState, startedAt, 'delete');
  }

  /** 已失效 OSS 上传任务的尽力 Abort（失败仅记录脱敏日志，交由清理任务兜底）。 */
  private async abortStaleOssUpload(
    objectKey: string,
    uploadId: string,
    sessionId: string,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.ossClient.abortMultipartUpload({ objectKey, uploadId });
      this.logger.info(
        {
          storageType: StorageType.OSS,
          sessionId,
          objectKey,
          operation: 'abortStaleOssUpload',
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '已清理已失效的 OSS 分片上传任务',
      );
    } catch (error) {
      this.logger.warn(
        {
          storageType: StorageType.OSS,
          sessionId,
          objectKey,
          operation: 'abortStaleOssUpload',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '清理已失效的 OSS 分片上传任务失败，将由清理任务兜底',
      );
    }
  }

  private buildInitResult(
    session: UploadSession,
    resumed: boolean,
    chunkState: UploadSessionChunkState,
    startedAt: number,
    oss?: UploadInitOssInfo,
  ): UploadInitResult {
    this.logger.info(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        ...(oss ? { bucket: oss.bucket } : {}),
        operation: 'initUpload',
        outcome: resumed ? 'resumed' : 'created',
        totalSize: Number(session.totalSize),
        totalChunks: session.totalChunks,
        durationMs: Date.now() - startedAt,
      },
      '上传会话初始化完成',
    );
    return {
      sessionId: session.id,
      storageType: session.storageType,
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      uploadedChunks: chunkState.uploadedChunks,
      missingChunks: chunkState.missingChunks,
      status: resumed ? 'resumed' : 'created',
      expiresAt: session.expiresAt.toISOString(),
      ...(oss ? { oss } : {}),
    };
  }

  /**
   * 组装 OSS 会话 init 响应：调用 1.3 为当前 objectKey 签发仅含 `oss:PutObject` 的短期 STS 凭证，
   * 并把 uploadId/objectKey/bucket/customDomain/chunkSize/totalChunks 与临时凭证放入响应。
   * - bucket 取会话创建时固化的 oss_bucket 快照（缺失时回退当前配置），用于浏览器 V1 签名，非密钥；
   * - 凭证只在返回值中短暂存在，不落库、不写日志；
   * - STS 失败时按 cleanupOnStsFailure 回滚/保留会话后抛出脱敏 OSS_STS_FAILED，不返回半残响应，
   *   也不降级为本地会话。
   */
  private async buildOssInitResult(
    session: UploadSession,
    resumed: boolean,
    chunkState: UploadSessionChunkState,
    startedAt: number,
    cleanupOnStsFailure: OssInitStsFailureCleanup,
  ): Promise<UploadInitResult> {
    const objectKey = session.ossObjectKey;
    if (!objectKey) {
      throw ossUploadFailed(undefined, { message: 'OSS 上传会话缺少对象键，请重新上传' });
    }
    if (session.totalChunks > 0 && !session.ossUploadId) {
      throw ossUploadFailed(undefined, { message: 'OSS 上传会话缺少 uploadId，请重新上传' });
    }
    const bucket = this.resolveOssSessionBucket(session);
    const customDomain = this.requireOssCustomDomain();

    let credentials: UploadInitOssCredentials;
    try {
      credentials = await this.ossStsCredentials.createUploadCredentials({
        sessionId: session.id,
        objectKey,
      });
    } catch (error) {
      const failure = this.toSanitizedStsError(error);
      await this.handleOssInitStsFailure(session, cleanupOnStsFailure);
      this.logOssStsFailure(session, objectKey, bucket, failure, cleanupOnStsFailure, startedAt);
      throw failure;
    }

    return this.buildInitResult(session, resumed, chunkState, startedAt, {
      uploadId: session.ossUploadId,
      objectKey,
      bucket,
      customDomain,
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      credentials,
    });
  }

  private requireOssCustomDomain(): string {
    const customDomain = this.config.ossCustomDomain;
    if (!customDomain || !customDomain.startsWith('https://')) {
      throw storageNotConfigured();
    }
    return customDomain;
  }

  private toSanitizedStsError(error: unknown): AppException {
    if (
      error instanceof AppException &&
      (error.code === ErrorCode.OSS_STS_FAILED || error.code === ErrorCode.STORAGE_NOT_CONFIGURED)
    ) {
      return error;
    }
    return ossStsFailed(error);
  }

  private logOssStsRenewalFailure(
    session: UploadSession,
    objectKey: string,
    bucket: string,
    error: AppException,
    startedAt: number,
  ): void {
    const info = getStsClientErrorInfo(error);
    this.logger.error(
      {
        storageType: StorageType.OSS,
        sessionId: session.id,
        objectKey,
        bucket,
        operation: 'renewUploadCredentials',
        outcome: 'failure',
        errorCode: error.code,
        ...(info?.ossCode ? { ossCode: info.ossCode } : {}),
        ...(info?.requestId ? { requestId: info.requestId } : {}),
        ...(info ? { retryable: info.retryable } : {}),
        durationMs: Date.now() - startedAt,
        err: sanitizeLogErrorReason(error),
      },
      'OSS 上传会话临时凭证续期失败',
    );
  }

  private logOssStsFailure(
    session: UploadSession,
    objectKey: string,
    bucket: string,
    error: AppException,
    cleanup: OssInitStsFailureCleanup,
    startedAt: number,
  ): void {
    const info = getStsClientErrorInfo(error);
    this.logger.error(
      {
        storageType: StorageType.OSS,
        sessionId: session.id,
        objectKey,
        bucket,
        operation: 'issueUploadCredentials',
        cleanup,
        outcome: 'failure',
        errorCode: error.code,
        ...(info?.ossCode ? { ossCode: info.ossCode } : {}),
        ...(info?.requestId ? { requestId: info.requestId } : {}),
        ...(info ? { retryable: info.retryable } : {}),
        durationMs: Date.now() - startedAt,
        err: sanitizeLogErrorReason(error),
      },
      'OSS 上传会话签发临时凭证失败',
    );
  }

  /**
   * STS 签发失败后的会话处置：
   * - delete/mark_failed：仅当会话仍是本次 init 写入的状态（含 expiresAt 未被其他请求刷新）时
   *   删除或标记 FAILED、清理分片记录，并尽力 abort 刚创建的 OSS 上传任务；
   * - 若会话已被并发续传刷新则跳过回滚，避免破坏其他请求正在使用的会话。
   */
  private async handleOssInitStsFailure(
    session: UploadSession,
    cleanup: OssInitStsFailureCleanup,
  ): Promise<void> {
    if (cleanup === 'retain') {
      return;
    }
    const logFields = {
      storageType: StorageType.OSS,
      sessionId: session.id,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
      operation: 'rollbackOssInitOnStsFailure',
      cleanup,
    };
    try {
      const affected = await this.prisma.$transaction(
        async (tx) => {
          const where = {
            id: session.id,
            status: UploadSessionStatus.ACTIVE,
            storageType: StorageType.OSS,
            expiresAt: session.expiresAt,
            ossUploadId: session.ossUploadId,
            ossObjectKey: session.ossObjectKey,
          };
          const count =
            cleanup === 'delete'
              ? (await tx.uploadSession.deleteMany({ where })).count
              : (
                  await tx.uploadSession.updateMany({
                    where,
                    data: { status: UploadSessionStatus.FAILED },
                  })
                ).count;
          if (count > 0) {
            await tx.uploadChunk.deleteMany({ where: { sessionId: session.id } });
          }
          return count;
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
      if (affected === 0) {
        this.logger.warn(
          { ...logFields, outcome: 'skipped' },
          '临时凭证签发失败后会话状态已变化，跳过回滚',
        );
        return;
      }
      if (session.ossUploadId && session.ossObjectKey) {
        await this.abortInitiatedOssUpload(session.ossObjectKey, session.ossUploadId, session.id);
      }
      this.logger.info(
        { ...logFields, outcome: 'rolled_back' },
        cleanup === 'delete'
          ? '临时凭证签发失败，已回滚新建 OSS 上传会话'
          : '临时凭证签发失败，已标记 OSS 上传会话失败',
      );
    } catch (error) {
      this.logger.warn(
        {
          ...logFields,
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
        },
        '临时凭证签发失败后回滚 OSS 上传会话失败',
      );
    }
  }

  /** 校验 OSS 配置是否就绪（仅变量名/规则，不输出配置值）；未就绪时抛出 503。 */
  private assertOssConfigured(): void {
    if (!this.config.isOssConfigReady('OSS')) {
      throw storageNotConfigured();
    }
  }

  private requireOssBucket(): string {
    const bucket = this.config.ossBucket;
    if (!bucket) {
      throw storageNotConfigured();
    }
    return bucket;
  }

  /**
   * 解析 OSS 会话使用的 Bucket：优先取会话创建时固化的 oss_bucket 快照（非空），
   * 仅在历史会话缺少快照时回退当前配置；用于 init/续期响应与浏览器 V1 签名（Bucket 非密钥）。
   */
  private resolveOssSessionBucket(session: UploadSession): string {
    if (typeof session.ossBucket === 'string' && session.ossBucket.length > 0) {
      return session.ossBucket;
    }
    return this.requireOssBucket();
  }

  private requireOssFileCrc64(fileCrc64: unknown): string {
    const resolved = resolveFileCrc64ForStorageType(StorageType.OSS, fileCrc64);
    if (resolved === null) {
      throw validationError('请求参数校验失败', [
        { field: 'fileCrc64', message: FILE_CRC64_REQUIRED_MESSAGE },
      ]);
    }
    return resolved;
  }

  private buildOssObjectKey(sessionId: string, fileName: string): string {
    return generateOssObjectKey({
      uploadPrefix: this.config.ossUploadPrefix,
      sessionId,
      fileName,
    });
  }

  private requireInitiatedUploadId(uploadId: unknown): string {
    if (
      typeof uploadId !== 'string' ||
      uploadId.length > OSS_UPLOAD_ID_MAX_LENGTH ||
      !isValidOssUploadId(uploadId)
    ) {
      throw createStorageError('OSS_UPLOAD_FAILED', {
        message: 'OSS 初始化分片上传返回异常，请稍后重试',
      });
    }
    return uploadId;
  }

  private toSanitizedOssInitError(error: unknown): AppException {
    if (
      error instanceof AppException &&
      (error.code === ErrorCode.STORAGE_NOT_CONFIGURED ||
        error.code === ErrorCode.OSS_UPLOAD_FAILED)
    ) {
      return error;
    }
    return ossUploadFailed(error);
  }

  private logOssPrepareFailure(
    sessionId: string,
    objectKey: string | undefined,
    error: AppException,
    startedAt: number,
  ): void {
    this.logger.error(
      {
        storageType: StorageType.OSS,
        sessionId,
        ...(objectKey ? { objectKey } : {}),
        operation: 'initiateMultipartUpload',
        outcome: 'failure',
        durationMs: Date.now() - startedAt,
        errorCode: error.code,
        err: sanitizeLogErrorReason(error),
      },
      'OSS 上传会话准备失败',
    );
  }

  private async markOssResumePreparationFailed(active: UploadSession): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const updated = await tx.uploadSession.updateMany({
            where: {
              id: active.id,
              status: UploadSessionStatus.ACTIVE,
              storageType: StorageType.OSS,
              ossUploadId: active.ossUploadId,
              ossObjectKey: active.ossObjectKey,
            },
            data: { status: UploadSessionStatus.FAILED },
          });
          if (updated.count > 0) {
            await tx.uploadChunk.deleteMany({ where: { sessionId: active.id } });
          }
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (error) {
      this.logger.warn(
        {
          storageType: StorageType.OSS,
          sessionId: active.id,
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
        },
        '标记 OSS 上传会话准备失败状态失败',
      );
    }
  }

  private async abortInitiatedOssUpload(
    objectKey: string,
    uploadId: string,
    sessionId: string,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.ossClient.abortMultipartUpload({ objectKey, uploadId });
      this.logger.info(
        {
          storageType: StorageType.OSS,
          sessionId,
          objectKey,
          operation: 'abortMultipartUpload',
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '已清理未使用的 OSS 分片上传任务',
      );
    } catch (error) {
      this.logger.warn(
        {
          storageType: StorageType.OSS,
          sessionId,
          objectKey,
          operation: 'abortMultipartUpload',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '清理未使用的 OSS 分片上传任务失败，将由清理任务兜底',
      );
    }
  }

  private async requireSessionForUser(sessionId: string, userId: bigint): Promise<UploadSession> {
    const session = await this.prisma.uploadSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) {
      throw notFound('上传会话不存在');
    }
    return session;
  }

  /**
   * 本地分片接口专用：先校验会话归属（非本人/不存在统一 404），再校验会话存储类型
   * （OSS 会话返回 409 STORAGE_TYPE_MISMATCH），避免向非本人泄露会话存在性或存储类型。
   */
  private async requireLocalSessionForUpload(
    sessionId: string,
    userId: bigint,
  ): Promise<UploadSession> {
    const session = await this.requireSessionForUser(sessionId, userId);
    if (session.storageType !== StorageType.LOCAL) {
      throw storageTypeMismatch();
    }
    return session;
  }

  private stateException(session: Pick<UploadSession, 'status' | 'expiresAt'>): AppException {
    if (
      session.status === UploadSessionStatus.EXPIRED ||
      (session.status === UploadSessionStatus.ACTIVE && session.expiresAt.getTime() <= Date.now())
    ) {
      return new AppException(ErrorCode.SESSION_EXPIRED, '上传会话已过期，请重新上传', 410);
    }
    if (session.status === UploadSessionStatus.MERGING) {
      return new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
    }
    return new AppException(ErrorCode.CONFLICT, '上传会话已结束或已取消', 409);
  }

  private assertSessionActive(session: UploadSession): void {
    if (
      session.status !== UploadSessionStatus.ACTIVE ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw this.stateException(session);
    }
  }

  private validateChunkHeaders(req: Request, expectedSize: number): { expectedMd5: string } {
    const contentType = req.headers['content-type'];
    if (
      typeof contentType !== 'string' ||
      !/^application\/octet-stream(?:\s*;|$)/i.test(contentType)
    ) {
      throw badRequest('分片请求必须使用 application/octet-stream 类型');
    }

    const contentLengthRaw = req.headers['content-length'];
    if (typeof contentLengthRaw !== 'string' || !/^\d+$/.test(contentLengthRaw)) {
      throw badRequest('缺少或非法的 Content-Length');
    }
    const contentLength = Number(contentLengthRaw);
    if (!Number.isSafeInteger(contentLength) || contentLength !== expectedSize) {
      throw badRequest('分片大小与预期不一致', { expectedSize });
    }

    const md5Header = req.headers['x-chunk-md5'];
    if (typeof md5Header !== 'string' || !/^[0-9a-fA-F]{32}$/.test(md5Header)) {
      throw badRequest('缺少或非法的分片校验值 X-Chunk-MD5');
    }
    return { expectedMd5: md5Header.toLowerCase() };
  }

  private createChunkVerifier(expectedSize: number, expectedMd5: string): Transform {
    const hash = createHash('md5');
    let received = 0;
    return new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
        received += chunk.length;
        if (received > expectedSize) {
          callback(badRequest('分片大小与预期不一致', { expectedSize }));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
      flush(callback: TransformCallback): void {
        if (received !== expectedSize) {
          callback(badRequest('分片大小与预期不一致', { expectedSize }));
          return;
        }
        const digest = hash.digest('hex');
        if (digest !== expectedMd5) {
          callback(new AppException(ErrorCode.CHUNK_CHECKSUM_MISMATCH, '分片 MD5 校验失败', 400));
          return;
        }
        callback();
      },
    });
  }

  /**
   * 接收本地分片原始流并落盘、幂等写入分片记录（仅 LOCAL 会话）：
   * - 先按会话归属（非本人 404）→ 存储类型（OSS 会话 409 STORAGE_TYPE_MISMATCH）→
   *   序号格式/状态/范围/请求头顺序校验；OSS 会话不读取请求体、不写记录、不触碰磁盘；
   * - 同一 (sessionId, chunkIndex) 在进程内串行处理，配合数据库唯一约束保证无脏数据。
   */
  async uploadChunk(
    userId: bigint,
    sessionId: string,
    indexRaw: string,
    req: Request,
  ): Promise<UploadChunkResult> {
    const parsedIndex = tryParseChunkIndex(indexRaw);
    if (parsedIndex === null) {
      // 保持归属/类型优先级：非本人仍 404，OSS 会话即使索引格式非法也返回类型不匹配
      await this.requireLocalSessionForUpload(sessionId, userId);
      throw badRequest('分片序号不合法');
    }

    return this.chunkLocks.runExclusive(`${sessionId}:${parsedIndex}`, async () => {
      const startedAt = Date.now();
      const session = await this.requireLocalSessionForUpload(sessionId, userId);
      this.assertSessionActive(session);

      const chunkIndex = parsedIndex;
      if (
        !Number.isSafeInteger(chunkIndex) ||
        chunkIndex < 0 ||
        chunkIndex >= session.totalChunks
      ) {
        throw badRequest('分片序号超出范围');
      }

      const expectedSize = getExpectedChunkSize(
        chunkIndex,
        session.totalChunks,
        Number(session.totalSize),
        session.chunkSize,
      );
      const { expectedMd5 } = this.validateChunkHeaders(req, expectedSize);

      const existing = await this.prisma.uploadChunk.findUnique({
        where: { sessionId_chunkIndex: { sessionId, chunkIndex } },
      });
      if (existing) {
        if (existing.chunkSize !== expectedSize || existing.checksum !== expectedMd5) {
          throw new AppException(ErrorCode.CONFLICT, '该分片已存在且校验信息不一致', 409);
        }
        const stat = await this.storage.statChunk(sessionId, chunkIndex).catch(() => null);
        if (stat && stat.size === expectedSize) {
          // 幂等重传：丢弃请求体并刷新会话过期时间
          req.resume();
          await this.prisma.uploadSession.updateMany({
            where: {
              id: sessionId,
              status: UploadSessionStatus.ACTIVE,
              expiresAt: { gt: new Date() },
            },
            data: { expiresAt: new Date(Date.now() + this.sessionTtlMs) },
          });
          this.logger.debug(
            {
              storageType: session.storageType,
              sessionId,
              ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
              chunkIndex,
              size: expectedSize,
              operation: 'uploadChunk',
              outcome: 'idempotent',
              durationMs: Date.now() - startedAt,
            },
            '分片上传完成',
          );
          return { chunkIndex, size: expectedSize, checksum: expectedMd5 };
        }
      }

      const verifier = this.createChunkVerifier(expectedSize, expectedMd5);
      // 防止错误在 pipeline 接管监听器前被当作未处理异常；pipeline 仍会正常收到该错误
      verifier.on('error', () => undefined);
      const onAborted = (): void => {
        verifier.destroy(badRequest('分片上传中断'));
      };
      const onError = (error: Error): void => {
        verifier.destroy(error);
      };
      const onClose = (): void => {
        if (!req.complete) {
          verifier.destroy(badRequest('分片上传中断'));
        }
      };

      req.once('aborted', onAborted);
      req.once('error', onError);
      req.once('close', onClose);
      req.pipe(verifier);

      try {
        const written = await this.storage.writeChunk(sessionId, chunkIndex, verifier);
        if (written.size !== expectedSize) {
          await this.storage.deleteChunk(sessionId, chunkIndex).catch(() => false);
          throw badRequest('分片大小与预期不一致', { expectedSize });
        }
      } catch (error) {
        req.unpipe(verifier);
        verifier.destroy();
        if (!req.destroyed) {
          req.destroy();
        }
        throw error;
      } finally {
        req.off('aborted', onAborted);
        req.off('error', onError);
        req.off('close', onClose);
      }

      type Outcome =
        | { kind: 'ok' }
        | { kind: 'conflict' }
        | { kind: 'state'; error: AppException; deleteFile: boolean };

      const outcome = await this.prisma
        .$transaction<Outcome>(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM upload_sessions WHERE id = ${sessionId} FOR UPDATE`;
            const current = await tx.uploadSession.findUnique({ where: { id: sessionId } });
            if (!current) {
              return {
                kind: 'state',
                error: notFound('上传会话不存在'),
                deleteFile: true,
              };
            }
            if (current.storageType !== StorageType.LOCAL) {
              return { kind: 'state', error: storageTypeMismatch(), deleteFile: true };
            }
            if (
              current.status !== UploadSessionStatus.ACTIVE ||
              current.expiresAt.getTime() <= Date.now()
            ) {
              return {
                kind: 'state',
                error: this.stateException(current),
                // 合并进行中可能正在读取分片文件，不删除
                deleteFile: current.status !== UploadSessionStatus.MERGING,
              };
            }

            const record = await tx.uploadChunk.findUnique({
              where: { sessionId_chunkIndex: { sessionId, chunkIndex } },
            });
            if (record) {
              if (record.chunkSize !== expectedSize || record.checksum !== expectedMd5) {
                return { kind: 'conflict' };
              }
              await tx.uploadSession.update({
                where: { id: sessionId },
                data: { expiresAt: new Date(Date.now() + this.sessionTtlMs) },
              });
              return { kind: 'ok' };
            }

            await tx.uploadChunk.create({
              data: {
                sessionId,
                chunkIndex,
                chunkSize: expectedSize,
                checksum: expectedMd5,
                storageKey: `chunks/${sessionId}/${chunkIndex}.part`,
              },
            });
            await tx.uploadSession.update({
              where: { id: sessionId },
              data: { expiresAt: new Date(Date.now() + this.sessionTtlMs) },
            });
            return { kind: 'ok' };
          },
          { timeout: 10_000, maxWait: 5_000 },
        )
        .catch(async (error: unknown) => {
          await this.storage.deleteChunk(sessionId, chunkIndex).catch(() => false);
          throw error;
        });

      if (outcome.kind === 'conflict') {
        await this.storage.deleteChunk(sessionId, chunkIndex).catch(() => false);
        throw new AppException(ErrorCode.CONFLICT, '该分片已存在且校验信息不一致', 409);
      }
      if (outcome.kind === 'state') {
        if (outcome.deleteFile) {
          await this.storage.deleteChunk(sessionId, chunkIndex).catch(() => false);
        }
        throw outcome.error;
      }

      this.logger.debug(
        {
          storageType: session.storageType,
          sessionId,
          ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
          chunkIndex,
          size: expectedSize,
          operation: 'uploadChunk',
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '分片上传完成',
      );
      return { chunkIndex, size: expectedSize, checksum: expectedMd5 };
    });
  }

  /**
   * 上报浏览器已成功直传到 OSS 的分片（仅 OSS 会话）：
   * - 校验登录用户归属（非本人/不存在统一 404）、存储类型（本地会话返回 STORAGE_TYPE_MISMATCH）；
   * - 仅 ACTIVE 且未过期会话可上报，状态错误沿用现有语义；
   * - 严格校验 0 起始索引、预期分片大小、32 位 MD5 与 ETag 规范化格式（400 OSS_PART_INVALID）；
   * - 事务内锁会话行并幂等 upsert `upload_chunks`（`storage_key` 使用 OSS 占位格式）；
   *   归一化后相同的重复上报返回成功并滑动续期，值冲突时不覆盖并返回 409 OSS_PART_INVALID；
   * - 不调用任何 OSS 接口，失败不影响已上传到 OSS 的分片字节。
   */
  async reportOssPart(
    userId: bigint,
    sessionId: string,
    indexRaw: string,
    payload: unknown,
  ): Promise<OssPartReportResult> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    if (session.storageType !== StorageType.OSS) {
      throw storageTypeMismatch();
    }
    this.assertSessionActive(session);

    const chunkIndex = parseOssPartIndex(indexRaw, session.totalChunks);
    const expectedSize = getExpectedChunkSize(
      chunkIndex,
      session.totalChunks,
      Number(session.totalSize),
      session.chunkSize,
    );
    const report = parseOssPartReport(payload, expectedSize);

    type ReportOutcome =
      | { kind: 'ok'; idempotent: boolean }
      | { kind: 'conflict' }
      | { kind: 'state'; error: AppException };

    const runTransaction = (): Promise<ReportOutcome> =>
      this.prisma.$transaction<ReportOutcome>(
        async (tx) => {
          // 与取消/完成/对账串行化同一会话的分片写入
          await tx.$queryRaw`SELECT id FROM upload_sessions WHERE id = ${sessionId} FOR UPDATE`;
          const current = await tx.uploadSession.findUnique({ where: { id: sessionId } });
          if (!current || current.userId !== userId) {
            return { kind: 'state', error: notFound('上传会话不存在') };
          }
          if (current.storageType !== StorageType.OSS) {
            return { kind: 'state', error: storageTypeMismatch() };
          }
          if (
            current.status !== UploadSessionStatus.ACTIVE ||
            current.expiresAt.getTime() <= Date.now()
          ) {
            return { kind: 'state', error: this.stateException(current) };
          }
          if (
            current.totalSize !== session.totalSize ||
            current.chunkSize !== session.chunkSize ||
            current.totalChunks !== session.totalChunks
          ) {
            return {
              kind: 'state',
              error: new AppException(ErrorCode.CONFLICT, '上传会话参数已变化，请重试', 409),
            };
          }

          const existing = await tx.uploadChunk.findUnique({
            where: { sessionId_chunkIndex: { sessionId, chunkIndex } },
          });
          if (existing) {
            if (!isOssPartRecordCompatible(existing, report, expectedSize)) {
              return { kind: 'conflict' };
            }
            if (
              existing.checksum !== report.checksum ||
              existing.etag !== report.etag ||
              existing.chunkSize !== report.size
            ) {
              // 归一化回写（如补齐空 etag、小写化历史数据），不改动已有 storage_key
              await tx.uploadChunk.update({
                where: { id: existing.id },
                data: {
                  chunkSize: report.size,
                  checksum: report.checksum,
                  etag: report.etag,
                },
              });
            }
            await tx.uploadSession.update({
              where: { id: sessionId },
              data: { expiresAt: new Date(Date.now() + this.sessionTtlMs) },
            });
            return { kind: 'ok', idempotent: true };
          }

          await tx.uploadChunk.create({
            data: {
              sessionId,
              chunkIndex,
              chunkSize: report.size,
              checksum: report.checksum,
              etag: report.etag,
              storageKey: buildOssChunkStorageKey(sessionId, chunkIndex),
            },
          });
          await tx.uploadSession.update({
            where: { id: sessionId },
            data: { expiresAt: new Date(Date.now() + this.sessionTtlMs) },
          });
          return { kind: 'ok', idempotent: false };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );

    let outcome: ReportOutcome;
    try {
      outcome = await runTransaction();
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      // 并发插入同一 (session_id, chunk_index) 时重试一次，按幂等/冲突规则重新判定
      try {
        outcome = await runTransaction();
      } catch (retryError) {
        if (isUniqueConstraintError(retryError)) {
          throw ossPartConflict(chunkIndex);
        }
        throw retryError;
      }
    }

    if (outcome.kind === 'conflict') {
      throw ossPartConflict(chunkIndex);
    }
    if (outcome.kind === 'state') {
      throw outcome.error;
    }

    this.logger.debug(
      {
        storageType: session.storageType,
        sessionId,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        chunkIndex,
        size: report.size,
        operation: 'reportOssPart',
        outcome: outcome.idempotent ? 'idempotent' : 'success',
        durationMs: Date.now() - startedAt,
      },
      'OSS 分片上报完成',
    );

    return {
      chunkIndex,
      size: report.size,
      checksum: report.checksum,
      etag: report.etag,
    };
  }

  /**
   * 查询上传会话状态与实际已完成/缺失分片（仅创建者可见）：
   * - 本地 ACTIVE 会话核对磁盘分片存在性与大小；
   * - OSS ACTIVE 会话通过 3.4 ListParts 对账返回真实分片状态并同步 MySQL；
   *   NoSuchUpload 映射 SESSION_EXPIRED 供前端重新 init，网络/OSS 错误映射 OSS_UPLOAD_FAILED；
   * - 非 ACTIVE 状态不调用 ListParts/磁盘核对，返回空分片列表与当前状态（沿用现有查询语义）；
   * - 响应仅新增 storageType，不返回凭证、uploadId、对象键、Bucket 等内部字段。
   */
  async getSession(userId: bigint, sessionId: string): Promise<UploadSessionQueryResult> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    const chunkState =
      session.status === UploadSessionStatus.ACTIVE
        ? session.storageType === StorageType.OSS
          ? await this.getOssChunkState(session, { noSuchUploadAsSessionExpired: true })
          : await this.getActualChunkState(session)
        : { uploadedChunks: [], missingChunks: [] };
    this.logger.info(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
        status: session.status,
        uploadedChunks: chunkState.uploadedChunks.length,
        missingChunks: chunkState.missingChunks.length,
        operation: 'getSession',
        outcome: 'success',
        durationMs: Date.now() - startedAt,
      },
      '上传会话查询完成',
    );
    return {
      sessionId: session.id,
      storageType: session.storageType,
      status: session.status,
      originalName: session.originalName,
      totalSize: Number(session.totalSize),
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      fileHash: session.fileHash,
      uploadedChunks: chunkState.uploadedChunks,
      missingChunks: chunkState.missingChunks,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  /**
   * 临时凭证续期（POST /api/uploads/:sessionId/credentials）：
   * - 仅 OSS 会话可用：本地会话返回 409 STORAGE_TYPE_MISMATCH；
   * - 校验登录用户归属（非本人/不存在统一 404）与 ACTIVE 且未过期状态，
   *   过期返回 410 SESSION_EXPIRED，MERGING/已结束状态沿用现有状态语义；
   * - 重新调用 1.3 AssumeRole，Session Policy 仍精确限制同一 objectKey 且仅 oss:PutObject；
   *   不返回新 uploadId、不改变对象键、不延长会话 expiresAt（全程不写数据库）；
   * - bucket 取会话创建时固化的 oss_bucket 快照（缺失时回退当前配置），0 字节同样返回；
   * - 0 字节 OSS 会话（无 uploadId）同样按配置签发凭证并返回 uploadId=null；
   * - 临时凭证不落库、不写日志；STS 失败返回脱敏 OSS_STS_FAILED，会话保持 ACTIVE 可重试。
   */
  async renewCredentials(userId: bigint, sessionId: string): Promise<UploadCredentialsResult> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    if (session.storageType !== StorageType.OSS) {
      throw storageTypeMismatch();
    }
    this.assertSessionActive(session);

    const objectKey = session.ossObjectKey;
    if (!objectKey) {
      throw ossUploadFailed(undefined, { message: 'OSS 上传会话缺少对象键，请重新上传' });
    }
    if (session.totalChunks > 0 && !session.ossUploadId) {
      throw ossUploadFailed(undefined, { message: 'OSS 上传会话缺少 uploadId，请重新上传' });
    }
    const bucket = this.resolveOssSessionBucket(session);
    const customDomain = this.requireOssCustomDomain();

    let credentials: UploadInitOssCredentials;
    try {
      credentials = await this.ossStsCredentials.createUploadCredentials({
        sessionId: session.id,
        objectKey,
      });
    } catch (error) {
      const failure = this.toSanitizedStsError(error);
      this.logOssStsRenewalFailure(session, objectKey, bucket, failure, startedAt);
      throw failure;
    }

    this.logger.info(
      {
        storageType: StorageType.OSS,
        sessionId: session.id,
        objectKey,
        bucket,
        operation: 'renewUploadCredentials',
        outcome: 'success',
        durationMs: Date.now() - startedAt,
      },
      'OSS 上传会话临时凭证续期成功',
    );

    return {
      storageType: StorageType.OSS,
      uploadId: session.ossUploadId,
      objectKey,
      bucket,
      customDomain,
      credentials,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  /**
   * 取消上传会话：
   * - ACTIVE：事务内条件更新为 CANCELED、删除分片记录并保留 oss_upload_id/oss_object_key，
   *   提交后尽力清理磁盘分片与临时合并文件；OSS 会话随后异步触发 AbortMultipartUpload
   *   （不等待 OSS 网络，失败/进程崩溃保留信息由重复取消或 3.13 清理任务重试）
   * - CANCELED：幂等成功；若仍有待中止的 OSS 信息则异步重试
   * - MERGING：409 正在合并
   * - COMPLETED：409 拒绝（需走文件删除接口）
   * - EXPIRED/FAILED：幂等返回成功并清理残留分片；OSS 会话同样异步重试中止残留任务
   */
  async cancel(userId: bigint, sessionId: string): Promise<void> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    const baseLogFields = {
      storageType: session.storageType,
      sessionId,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
      operation: 'cancelUpload',
    };
    const logCanceled = (outcome: string, ossAbortScheduled = false): void => {
      this.logger.info(
        {
          ...baseLogFields,
          outcome,
          ...(ossAbortScheduled ? { ossAbortScheduled: true } : {}),
          durationMs: Date.now() - startedAt,
        },
        '上传会话取消完成',
      );
    };

    const cleanupDisk = async (): Promise<void> => {
      await this.prisma.uploadChunk
        .deleteMany({ where: { sessionId } })
        .catch(() => ({ count: 0 }));
      await this.storage.deleteSessionChunks(sessionId).catch((error: unknown) => {
        this.logger.warn(
          {
            ...baseLogFields,
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '取消上传后清理磁盘分片失败',
        );
      });
      await this.storage.deleteTempMergeFiles(sessionId).catch(() => 0);
    };

    // 非阻塞触发 OSS 中止重试：失败不阻塞也不影响取消接口返回，待清理信息保留给后续重试。
    const scheduleAbortIfNeeded = (): boolean => {
      if (session.storageType !== StorageType.OSS) {
        return false;
      }
      // 0 字节会话本就无分片上传任务。
      if (session.totalChunks === 0 && !session.ossUploadId) {
        return false;
      }
      // 成功中止/清空后 uploadId 与对象键同时为空，表示无需再处理。
      if (!session.ossUploadId && !session.ossObjectKey) {
        return false;
      }
      if (!session.ossUploadId) {
        this.logger.warn(
          {
            ...baseLogFields,
            status: session.status,
            operation: 'abortEndedOssUpload',
            outcome: 'failure',
            reason: 'missing_upload_id',
            durationMs: Date.now() - startedAt,
          },
          'OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload',
        );
        return false;
      }
      if (!session.ossObjectKey) {
        this.logger.warn(
          {
            ...baseLogFields,
            status: session.status,
            operation: 'abortEndedOssUpload',
            outcome: 'failure',
            reason: 'missing_object_key',
            durationMs: Date.now() - startedAt,
          },
          'OSS 上传会话缺少对象键，无法调用 AbortMultipartUpload',
        );
        return false;
      }
      this.scheduleAbortEndedOssSession(sessionId);
      return true;
    };

    if (session.status === UploadSessionStatus.CANCELED) {
      await cleanupDisk();
      logCanceled('idempotent', scheduleAbortIfNeeded());
      return;
    }
    if (session.status === UploadSessionStatus.MERGING) {
      throw new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
    }
    if (session.status === UploadSessionStatus.COMPLETED) {
      throw new AppException(ErrorCode.CONFLICT, '上传已完成，如需删除请使用文件删除功能', 409);
    }
    if (
      session.status === UploadSessionStatus.EXPIRED ||
      session.status === UploadSessionStatus.FAILED
    ) {
      await cleanupDisk();
      logCanceled('idempotent', scheduleAbortIfNeeded());
      return;
    }

    type CancelOutcome = { kind: 'canceled' } | { kind: 'state'; current: UploadSession | null };

    const outcome = await this.prisma.$transaction<CancelOutcome>(
      async (tx) => {
        const updated = await tx.uploadSession.updateMany({
          where: { id: sessionId, userId, status: UploadSessionStatus.ACTIVE },
          data: { status: UploadSessionStatus.CANCELED },
        });
        if (updated.count === 0) {
          const current = await tx.uploadSession.findFirst({
            where: { id: sessionId, userId },
          });
          return { kind: 'state', current };
        }
        await tx.uploadChunk.deleteMany({ where: { sessionId } });
        return { kind: 'canceled' };
      },
      { timeout: 10_000, maxWait: 5_000 },
    );

    if (outcome.kind === 'state') {
      if (!outcome.current) {
        throw notFound('上传会话不存在');
      }
      if (outcome.current.status === UploadSessionStatus.CANCELED) {
        await cleanupDisk();
        logCanceled('idempotent', scheduleAbortIfNeeded());
        return;
      }
      if (outcome.current.status === UploadSessionStatus.MERGING) {
        throw new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
      }
      if (outcome.current.status === UploadSessionStatus.COMPLETED) {
        throw new AppException(ErrorCode.CONFLICT, '上传已完成，如需删除请使用文件删除功能', 409);
      }
      await cleanupDisk();
      logCanceled('idempotent', scheduleAbortIfNeeded());
      return;
    }

    await cleanupDisk();
    logCanceled('canceled', scheduleAbortIfNeeded());
  }

  /**
   * 后台非阻塞触发已结束 OSS 会话的中止重试：
   * - 不等待 OSS 网络，立即返回给取消接口；慢网络/超时/失败不阻塞 204；
   * - 所有异常捕获并记录脱敏日志，不产生未处理 Promise rejection；
   * - 同一会话并发触发去重；失败时保留 uploadId/对象键，由重复取消或 3.13 清理任务重试。
   */
  private scheduleAbortEndedOssSession(sessionId: string): void {
    if (this.abortRetriesInFlight.has(sessionId)) {
      return;
    }
    this.abortRetriesInFlight.add(sessionId);
    const startedAt = Date.now();
    void (async () => {
      try {
        await this.retryAbortEndedOssSession(sessionId);
      } catch (error) {
        this.logger.warn(
          {
            storageType: StorageType.OSS,
            sessionId,
            operation: 'abortEndedOssUpload',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '取消上传后异步中止 OSS 分片任务异常，会话保留待清理信息',
        );
      } finally {
        this.abortRetriesInFlight.delete(sessionId);
      }
    })().catch(() => undefined);
  }

  /**
   * 重试中止已结束 OSS 会话（CANCELED / EXPIRED / FAILED）尚未完成的 OSS 分片上传任务。
   * - 非 OSS、非结束状态、0 字节/已清空（uploadId 与对象键均为空）的会话返回 skipped；
   * - 非 0 字节会话缺少 uploadId 返回 missing_upload_id（保留对象键），缺少对象键返回
   *   missing_object_key，均记录脱敏日志便于清理任务统计，且不调用 OSS；
   * - AbortMultipartUpload 成功（NoSuchUpload 视为成功）后同时清空 oss_upload_id 与
   *   oss_object_key 作为“无需再 abort”的完成标记；之后重复调用直接 skipped；
   * - Abort 失败（网络/临时错误等）保留 uploadId 与对象键并记录脱敏日志，返回 failed，
   *   由调用方（取消接口不阻塞返回；清理任务按重试策略兜底）继续处理；
   * - 供取消接口后台触发与 3.13 清理任务共用。
   */
  async retryAbortEndedOssSession(sessionId: string): Promise<OssAbortRetryResult> {
    const startedAt = Date.now();
    const session = await this.prisma.uploadSession.findUnique({ where: { id: sessionId } });
    if (
      !session ||
      session.storageType !== StorageType.OSS ||
      !ENDED_OSS_ABORT_STATUSES.has(session.status)
    ) {
      return 'skipped';
    }
    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    if (!uploadId && !objectKey) {
      // 0 字节会话或已成功中止并清空标记，无需再调用 OSS。
      return 'skipped';
    }
    if (!uploadId) {
      if (session.totalChunks === 0) {
        // 0 字节会话不创建 uploadId，保留对象键属正常情况。
        return 'skipped';
      }
      this.logger.warn(
        {
          ...(objectKey ? { objectKey } : {}),
          storageType: StorageType.OSS,
          sessionId,
          status: session.status,
          operation: 'abortEndedOssUpload',
          outcome: 'failure',
          reason: 'missing_upload_id',
          durationMs: Date.now() - startedAt,
        },
        'OSS 上传会话缺少 uploadId，无法调用 AbortMultipartUpload',
      );
      return 'missing_upload_id';
    }
    if (!objectKey) {
      this.logger.warn(
        {
          storageType: StorageType.OSS,
          sessionId,
          status: session.status,
          operation: 'abortEndedOssUpload',
          outcome: 'failure',
          reason: 'missing_object_key',
          durationMs: Date.now() - startedAt,
        },
        'OSS 上传会话缺少对象键，无法调用 AbortMultipartUpload',
      );
      return 'missing_object_key';
    }

    try {
      await this.ossClient.abortMultipartUpload({ objectKey, uploadId });
    } catch (error) {
      if (!isOssNoSuchUploadError(error)) {
        const info = getOssClientErrorInfo(error);
        this.logger.warn(
          {
            storageType: StorageType.OSS,
            sessionId,
            objectKey,
            status: session.status,
            operation: 'abortEndedOssUpload',
            outcome: 'failure',
            ...(info?.ossCode ? { ossCode: info.ossCode } : {}),
            ...(info?.requestId ? { requestId: info.requestId } : {}),
            ...(info !== undefined ? { retryable: info.retryable } : {}),
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          'OSS 分片上传任务中止失败，会话保留待清理信息',
        );
        return 'failed';
      }
    }

    try {
      await this.prisma.uploadSession.updateMany({
        where: {
          id: sessionId,
          storageType: StorageType.OSS,
          status: { in: [...ENDED_OSS_ABORT_STATUSES] },
          ossUploadId: uploadId,
          ossObjectKey: objectKey,
        },
        data: { ossUploadId: null, ossObjectKey: null },
      });
    } catch (error) {
      this.logger.error(
        {
          storageType: StorageType.OSS,
          sessionId,
          objectKey,
          status: session.status,
          operation: 'abortEndedOssUpload',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        'OSS 分片上传任务已中止，但清空会话 uploadId/对象键失败',
      );
      return 'failed';
    }

    this.logger.info(
      {
        storageType: StorageType.OSS,
        sessionId,
        objectKey,
        status: session.status,
        operation: 'abortEndedOssUpload',
        outcome: 'success',
        durationMs: Date.now() - startedAt,
      },
      '已中止 OSS 上传会话的分片上传任务',
    );
    return 'aborted';
  }

  /** 获取当前正在合并中的会话 ID 集合（供清理任务跳过活跃合并）。 */
  getActiveMergeSessionIds(): ReadonlySet<string> {
    return this.activeMerges;
  }

  /**
   * 恢复长时间卡在 MERGING 且非活跃的会话（启动时、启动自检与定时清理共用入口）：
   * - LOCAL：保持既有行为，超过 MERGE_STALE_MINUTES 回退 ACTIVE 并清理临时合并文件；
   * - OSS：按 4.7 四分支恢复（对象存在校验落库/补全已有文件、对象缺失按 uploadId 有效性
   *   回退 ACTIVE 或终止清理），与正常 complete 共享进程内合并互斥，跨进程由条件更新认领。
   * 返回值统计本次成功推进/收敛状态的会话数（含本地与 OSS），供调用方记录日志与清理统计。
   * `options.includeOss=false` 时仅恢复本地会话（OSS 配置未就绪的清理任务安全跳过 OSS 部分）。
   */
  async recoverStaleMergingSessions(options: { includeOss?: boolean } = {}): Promise<number> {
    return this.staleMergingRecoveryLock.runExclusive('stale-merging-recovery', async () => {
      const localRecovered = await this.recoverStaleLocalMergingSessions();
      if (options.includeOss === false) {
        return localRecovered;
      }
      const ossRecovered = await this.recoverStaleOssMergingSessions();
      return localRecovered + ossRecovered;
    });
  }

  /** 本地 stale MERGING 恢复（既有逻辑保持）：仅处理 LOCAL 会话，回退 ACTIVE 并清理临时合并文件。 */
  private async recoverStaleLocalMergingSessions(): Promise<number> {
    const cutoff = new Date(Date.now() - this.config.mergeStaleMinutes * 60 * 1000);
    const stale = await this.prisma.uploadSession.findMany({
      where: {
        storageType: StorageType.LOCAL,
        status: UploadSessionStatus.MERGING,
        updatedAt: { lte: cutoff },
      },
      select: { id: true },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: STALE_MERGING_RECOVERY_BATCH_LIMIT,
    });
    let recovered = 0;
    for (const item of stale) {
      if (this.activeMerges.has(item.id)) {
        continue;
      }
      const startedAt = Date.now();
      const updated = await this.prisma.uploadSession.updateMany({
        where: {
          id: item.id,
          storageType: StorageType.LOCAL,
          status: UploadSessionStatus.MERGING,
          updatedAt: { lte: cutoff },
        },
        data: { status: UploadSessionStatus.ACTIVE },
      });
      if (updated.count > 0) {
        recovered += 1;
        await this.storage.deleteTempMergeFiles(item.id).catch(() => 0);
        this.logger.info(
          {
            storageType: StorageType.LOCAL,
            sessionId: item.id,
            operation: 'recoverStaleMerging',
            outcome: 'recovered',
            durationMs: Date.now() - startedAt,
          },
          '恢复卡住的本地合并会话：已回退 ACTIVE 允许继续上传/完成',
        );
      }
    }
    return recovered;
  }

  /**
   * OSS stale MERGING 恢复入口（TODO 4.7）：
   * - 按 MERGE_STALE_MINUTES 查询卡住的 OSS MERGING 会话；
   * - 跳过本进程正在合并的会话，并通过与 complete 共用的 mergeLocks 串行化；
   * - 单个会话失败隔离并记录脱敏日志，不中断其他会话；OSS 配置未就绪时安全跳过整批。
   */
  async recoverStaleOssMergingSessions(): Promise<number> {
    const cutoff = new Date(Date.now() - this.config.mergeStaleMinutes * 60 * 1000);
    const stale = await this.prisma.uploadSession.findMany({
      where: {
        storageType: StorageType.OSS,
        status: UploadSessionStatus.MERGING,
        updatedAt: { lte: cutoff },
      },
      select: { id: true, ossObjectKey: true },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: STALE_MERGING_RECOVERY_BATCH_LIMIT,
    });
    let recovered = 0;
    for (const item of stale) {
      if (this.activeMerges.has(item.id)) {
        continue;
      }
      const startedAt = Date.now();
      let result: OssMergingRecoveryResult;
      try {
        result = await this.mergeLocks.runExclusive(item.id, async () => {
          if (this.activeMerges.has(item.id)) {
            return {
              sessionId: item.id,
              outcome: 'skipped',
              recovered: false,
            } satisfies OssMergingRecoveryResult;
          }
          this.activeMerges.add(item.id);
          try {
            return await this.ossMergingRecovery.recoverSession(item.id, cutoff);
          } finally {
            this.activeMerges.delete(item.id);
          }
        });
      } catch (error) {
        this.logger.error(
          {
            storageType: StorageType.OSS,
            sessionId: item.id,
            ...(item.ossObjectKey ? { objectKey: item.ossObjectKey } : {}),
            operation: 'recoverStaleOssMerging',
            result: 'failure',
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
            durationMs: Date.now() - startedAt,
          },
          '恢复卡住的 OSS 合并会话异常',
        );
        await this.markOssSessionRetryBackoff(item.id, item.ossObjectKey ?? undefined);
        continue;
      }
      if (result.recovered) {
        recovered += 1;
      }
      if (result.outcome === 'kept_merging' || result.outcome === 'storage_not_configured') {
        // 未收敛且仍为 MERGING：刷新 updatedAt 使其等待完整陈旧窗口后再重试，
        // 避免按 updatedAt 升序批量查询时前 50 个持续失败会话永久饿死后续会话或无限高频重试。
        await this.markOssSessionRetryBackoff(item.id, item.ossObjectKey ?? undefined);
      }
      if (result.stopBatch) {
        break;
      }
    }
    return recovered;
  }

  private async markOssSessionRetryBackoff(sessionId: string, objectKey?: string): Promise<void> {
    const startedAt = Date.now();
    try {
      // 置为当前时间作为退避：超过 MERGE_STALE_MINUTES 后才会再次命中陈旧查询。
      await this.prisma.uploadSession.updateMany({
        where: {
          id: sessionId,
          storageType: StorageType.OSS,
          status: UploadSessionStatus.MERGING,
        },
        data: { updatedAt: new Date() },
      });
    } catch (error) {
      this.logger.warn(
        {
          storageType: StorageType.OSS,
          sessionId,
          ...(objectKey ? { objectKey } : {}),
          operation: 'recoverStaleOssMerging',
          result: 'reset_stale_marker_failed',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '恢复卡住的 OSS 合并会话：重置重试退避时间失败，等待下个阈值周期重试',
      );
    }
  }

  private async revertMergingToActive(
    sessionId: string,
    storageType?: UploadSession['storageType'],
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.prisma.uploadSession.updateMany({
        where: { id: sessionId, status: UploadSessionStatus.MERGING },
        data: { status: UploadSessionStatus.ACTIVE },
      });
    } catch (error) {
      this.logger.error(
        {
          ...(storageType ? { storageType } : {}),
          sessionId,
          operation: 'revertMergingToActive',
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
          durationMs: Date.now() - startedAt,
        },
        '回退上传会话状态失败',
      );
    }
  }

  private async precheckMergeChunks(session: UploadSession): Promise<{
    records: Map<number, { chunkIndex: number; chunkSize: number; checksum: string }>;
    missingChunks: number[];
  }> {
    const totalChunks = session.totalChunks;
    const totalSize = Number(session.totalSize);
    const records = await this.prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
    });
    const byIndex = new Map<number, { chunkIndex: number; chunkSize: number; checksum: string }>();
    for (const record of records) {
      if (record.chunkIndex >= 0 && record.chunkIndex < totalChunks) {
        byIndex.set(record.chunkIndex, {
          chunkIndex: record.chunkIndex,
          chunkSize: record.chunkSize,
          checksum: record.checksum,
        });
      }
    }

    const missing: number[] = [];
    for (let index = 0; index < totalChunks; index += 1) {
      const record = byIndex.get(index);
      const expectedSize = getExpectedChunkSize(index, totalChunks, totalSize, session.chunkSize);
      if (!record || record.chunkSize !== expectedSize || !CHECKSUM_PATTERN.test(record.checksum)) {
        missing.push(index);
      }
    }
    if (missing.length > 0) {
      return { records: byIndex, missingChunks: missing };
    }

    for (let offset = 0; offset < totalChunks; offset += STAT_CONCURRENCY) {
      const indices: number[] = [];
      for (let i = offset; i < Math.min(offset + STAT_CONCURRENCY, totalChunks); i += 1) {
        indices.push(i);
      }
      const checks = await Promise.all(
        indices.map(async (index) => {
          const record = byIndex.get(index);
          if (!record) return index;
          try {
            const stat = await this.storage.statChunk(session.id, index);
            return stat !== null && stat.size === record.chunkSize ? null : index;
          } catch {
            return index;
          }
        }),
      );
      for (const index of checks) {
        if (index !== null) {
          missing.push(index);
        }
      }
    }
    missing.sort((a, b) => a - b);
    return { records: byIndex, missingChunks: missing };
  }

  /**
   * 校验完成接口的会话状态：
   * - COMPLETED 幂等返回对应文件记录（含 storageType）；
   * - MERGING 返回 409 UPLOAD_IN_PROGRESS；
   * - EXPIRED 与已过期的 ACTIVE（同时标记 EXPIRED）返回 410 SESSION_EXPIRED；
   * - CANCELED / FAILED 返回 409 CONFLICT；
   * - 可继续完成的 ACTIVE 会话返回 null。
   */
  private async resolveCompleteState(session: UploadSession): Promise<UploadCompleteResult | null> {
    if (session.status === UploadSessionStatus.COMPLETED) {
      if (!session.completedFileId) {
        throw new AppException(ErrorCode.CONFLICT, '上传已完成但未找到文件记录', 409);
      }
      const file = await this.prisma.file.findUnique({
        where: { id: session.completedFileId },
      });
      if (!file) {
        throw new AppException(ErrorCode.CONFLICT, '上传已完成但文件记录不存在', 409);
      }
      return toUploadCompleteResult(file);
    }
    if (session.status === UploadSessionStatus.MERGING) {
      throw new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
    }
    if (session.status === UploadSessionStatus.EXPIRED) {
      throw new AppException(ErrorCode.SESSION_EXPIRED, '上传会话已过期，请重新上传', 410);
    }
    if (session.status === UploadSessionStatus.ACTIVE) {
      if (session.expiresAt.getTime() <= Date.now()) {
        await this.prisma.uploadSession
          .updateMany({
            where: { id: session.id, status: UploadSessionStatus.ACTIVE },
            data: { status: UploadSessionStatus.EXPIRED },
          })
          .catch(() => ({ count: 0 }));
        throw new AppException(ErrorCode.SESSION_EXPIRED, '上传会话已过期，请重新上传', 410);
      }
      return null;
    }
    throw new AppException(ErrorCode.CONFLICT, '上传会话已取消或已失败，无法合并', 409);
  }

  /**
   * 确认上传完成：
   * - 校验登录用户归属（非本人 404）与状态（幂等/冲突/过期语义见 resolveCompleteState）；
   * - 进程内互斥与条件更新 ACTIVE → MERGING（受影响行数校验）保证同一会话仅一个请求进入合并，
   *   其余请求在合并中返回 409 UPLOAD_IN_PROGRESS，已完成时幂等返回同一文件；
   * - 按会话固化 storageType 分发：LOCAL 走现有流式合并逻辑，OSS 走 4.2–4.6 的 OssCompleteService；
   * - 任意合并失败均回退 MERGING → ACTIVE（服务已明确置为其他终态时条件更新不会覆盖）。
   */
  async complete(userId: bigint, sessionId: string): Promise<UploadCompleteResult> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    const baseLogFields = {
      storageType: session.storageType,
      sessionId,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
      operation: 'completeUpload',
    };
    const existing = await this.resolveCompleteState(session);
    if (existing) {
      this.logger.info(
        {
          ...baseLogFields,
          fileId: existing.id,
          outcome: 'idempotent',
          durationMs: Date.now() - startedAt,
        },
        '上传完成',
      );
      return existing;
    }

    // 进程内认领互斥 + 数据库条件更新：只有成功认领的请求才进入合并并登记 activeMerges。
    const claimOutcome = await this.mergeLocks.runExclusive(
      sessionId,
      async (): Promise<'claimed' | 'busy' | 'conflict'> => {
        if (this.activeMerges.has(sessionId)) {
          return 'busy';
        }
        const claimed = await this.prisma.uploadSession.updateMany({
          where: {
            id: sessionId,
            userId,
            status: UploadSessionStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
          data: { status: UploadSessionStatus.MERGING },
        });
        if (claimed.count === 0) {
          return 'conflict';
        }
        this.activeMerges.add(sessionId);
        return 'claimed';
      },
    );

    if (claimOutcome !== 'claimed') {
      const latest = await this.requireSessionForUser(sessionId, userId);
      const result = await this.resolveCompleteState(latest);
      if (result) {
        this.logger.info(
          {
            ...baseLogFields,
            fileId: result.id,
            outcome: 'idempotent',
            durationMs: Date.now() - startedAt,
          },
          '上传完成',
        );
        return result;
      }
      throw new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
    }

    try {
      const file =
        session.storageType === StorageType.OSS
          ? await this.ossCompleteService.complete(session)
          : await this.performMerge(session);
      this.logger.info(
        {
          ...baseLogFields,
          fileId: file.id,
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '上传完成',
      );
      return file;
    } catch (error) {
      await this.revertMergingToActive(sessionId, session.storageType);
      this.logger.error(
        {
          ...baseLogFields,
          outcome: 'failure',
          durationMs: Date.now() - startedAt,
          err: sanitizeLogErrorReason(error),
        },
        '上传完成失败',
      );
      throw error;
    } finally {
      this.activeMerges.delete(sessionId);
    }
  }

  /**
   * 本地会话流式合并（LOCAL 分支保持既有逻辑不变）：
   * - 预检缺片返回 UPLOAD_INCOMPLETE
   * - 流式逐片 MD5 + 整文件 SHA-256 校验
   * - 原子移动最终文件并事务写入 files / 更新会话 / 删除分片记录
   */
  private async performMerge(session: UploadSession): Promise<UploadCompleteResult> {
    const sessionId = session.id;
    const totalSize = Number(session.totalSize);
    const totalChunks = session.totalChunks;

    const { records, missingChunks } = await this.precheckMergeChunks(session);
    if (missingChunks.length > 0) {
      await this.revertMergingToActive(sessionId, session.storageType);
      throw new AppException(ErrorCode.UPLOAD_INCOMPLETE, '上传分片不完整，请补传缺失分片', 409, {
        missingChunks,
      });
    }

    const uploader = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { username: true },
    });
    if (!uploader) {
      await this.revertMergingToActive(sessionId, session.storageType);
      throw new AppException(ErrorCode.CONFLICT, '上传用户不存在，无法完成保存', 409);
    }

    const extension = extractExtension(session.originalName);
    const category = categoryForExtension(extension);
    const mimeType = mimeTypeForExtension(extension);

    const fileHash = createHash('sha256');
    let totalBytes = 0;

    const storage = this.storage;
    async function* mergedChunks(): AsyncGenerator<Buffer> {
      for (let index = 0; index < totalChunks; index += 1) {
        const record = records.get(index);
        if (!record) {
          throw new ChunkCorruptedError(index);
        }
        const chunkHash = createHash('md5');
        let chunkBytes = 0;
        const stream = storage.createChunkReadStream(sessionId, index);
        try {
          for await (const data of stream) {
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as Uint8Array);
            chunkBytes += buffer.length;
            if (chunkBytes > record.chunkSize) {
              throw new ChunkCorruptedError(index);
            }
            chunkHash.update(buffer);
            fileHash.update(buffer);
            totalBytes += buffer.length;
            yield buffer;
          }
        } catch (error) {
          if (error instanceof ChunkCorruptedError) {
            throw error;
          }
          throw new ChunkCorruptedError(index);
        }
        if (chunkBytes !== record.chunkSize || chunkHash.digest('hex') !== record.checksum) {
          throw new ChunkCorruptedError(index);
        }
      }
    }

    let tempKey: string | undefined;
    let finalKey: string | undefined;
    try {
      const merged = await this.storage.writeTempMerge(sessionId, Readable.from(mergedChunks()));
      tempKey = merged.storageKey;

      const digest = fileHash.digest('hex');
      if (totalBytes !== totalSize || merged.size !== totalSize || digest !== session.fileHash) {
        const reason: 'size' | 'hash' =
          totalBytes !== totalSize || merged.size !== totalSize ? 'size' : 'hash';
        throw new FileHashMismatchError(reason);
      }

      finalKey = await this.storage.commitTempToFinal(tempKey, extension);
      tempKey = undefined;

      const file = await persistCompletedFileRecord(this.prisma, session, {
        storageKey: finalKey,
        extension,
        category,
        mimeType,
        uploaderUsername: uploader.username,
      });
      finalKey = undefined;

      await this.storage.deleteSessionChunks(sessionId).catch((error: unknown) => {
        this.logger.warn(
          {
            storageType: session.storageType,
            sessionId,
            ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
            outcome: 'failure',
            err: sanitizeLogErrorReason(error),
          },
          '删除磁盘分片目录失败，将由清理任务兜底',
        );
      });
      await this.storage.deleteTempMergeFiles(sessionId).catch(() => 0);
      return toUploadCompleteResult(file);
    } catch (error) {
      if (tempKey) {
        await this.storage.deleteTemp(tempKey).catch(() => false);
      }
      if (finalKey) {
        await this.storage.deleteFile(finalKey).catch(() => false);
      }
      await this.revertMergingToActive(sessionId, session.storageType);

      if (error instanceof ChunkCorruptedError) {
        await this.prisma.uploadChunk
          .deleteMany({ where: { sessionId, chunkIndex: error.chunkIndex } })
          .catch(() => ({ count: 0 }));
        await this.storage.deleteChunk(sessionId, error.chunkIndex).catch(() => false);
        throw new AppException(ErrorCode.CHUNK_CORRUPTED, '分片数据损坏，请重新上传该分片', 422, {
          missingChunks: [error.chunkIndex],
        });
      }
      if (error instanceof FileHashMismatchError) {
        throw new AppException(ErrorCode.FILE_HASH_MISMATCH, '整文件校验失败，请重新上传', 422, {
          reason: error.reason,
        });
      }
      throw error;
    }
  }

  private buildChunkState(uploadedSet: Set<number>, totalChunks: number): UploadSessionChunkState {
    const uploadedChunks = [...uploadedSet].sort((left, right) => left - right);
    const missingChunks: number[] = [];
    for (let index = 0; index < totalChunks; index += 1) {
      if (!uploadedSet.has(index)) {
        missingChunks.push(index);
      }
    }
    return { uploadedChunks, missingChunks };
  }

  /**
   * 尚未执行 OSS InitiateMultipartUpload 的占位会话（3.5 之前无 uploadId/对象键）：
   * 回退为读取数据库分片记录，不访问本地磁盘。
   */
  private async getOssPersistedChunkState(
    session: UploadSession,
  ): Promise<UploadSessionChunkState> {
    const totalChunks = session.totalChunks;
    if (totalChunks === 0) {
      return { uploadedChunks: [], missingChunks: [] };
    }
    const totalSize = Number(session.totalSize);
    const records = await this.prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
      orderBy: { chunkIndex: 'asc' },
    });
    const uploadedSet = new Set<number>();
    for (const record of records) {
      if (record.chunkIndex < 0 || record.chunkIndex >= totalChunks) {
        continue;
      }
      const expectedSize = getExpectedChunkSize(
        record.chunkIndex,
        totalChunks,
        totalSize,
        session.chunkSize,
      );
      if (record.chunkSize === expectedSize && CHECKSUM_PATTERN.test(record.checksum)) {
        uploadedSet.add(record.chunkIndex);
      }
    }
    return this.buildChunkState(uploadedSet, totalChunks);
  }

  /**
   * OSS 会话分片状态：
   * - 0 字节会话无需 uploadId/ListParts，返回空分片状态；
   * - 尚未执行 Initiate 的遗留占位会话（无 uploadId/对象键）回退读取数据库分片记录，不访问 OSS；
   * - 已准备会话先校验 OSS 配置就绪，再委托 3.4 OssPartsReconcileService 访问 ListParts 并同步 MySQL。
   *   NoSuchUpload 默认映射 OSS_UPLOAD_FAILED；GET 查询传入 noSuchUploadAsSessionExpired 时映射
   *   SESSION_EXPIRED（供前端重新 init），网络/OSS 错误保持 OSS_UPLOAD_FAILED、会话变化 409 CONFLICT。
   * 非 0 字节续传的 NoSuchUpload 自动重建由 resumePreparedOssSession 单独处理。
   */
  private async getOssChunkState(
    session: UploadSession,
    options: { noSuchUploadAsSessionExpired?: boolean } = {},
  ): Promise<UploadSessionChunkState> {
    const totalChunks = session.totalChunks;
    if (totalChunks === 0) {
      return { uploadedChunks: [], missingChunks: [] };
    }
    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    if (!uploadId || !objectKey) {
      return this.getOssPersistedChunkState(session);
    }

    this.assertOssConfigured();
    const startedAt = Date.now();
    let result: OssPartReconcileResult;
    try {
      result = await this.ossPartReconciler.reconcile(session);
    } catch (error) {
      if (error instanceof AppException) {
        this.logOssReconcileFailure(session, error, startedAt, 'queryUpload', error);
        throw error;
      }
      const failure = ossUploadFailed(error, { message: '访问 OSS 服务失败，请稍后重试' });
      this.logOssReconcileFailure(session, failure, startedAt, 'queryUpload', error);
      throw failure;
    }
    if (result.status === 'ok') {
      return {
        uploadedChunks: result.uploadedChunks,
        missingChunks: result.missingChunks,
      };
    }
    if (result.status === 'session_changed') {
      const failure = new AppException(
        ErrorCode.CONFLICT,
        result.error?.message ?? '上传会话已变更，请刷新后重试',
        409,
      );
      this.logOssReconcileFailure(session, failure, startedAt, 'queryUpload');
      throw failure;
    }
    if (result.noSuchUpload && options.noSuchUploadAsSessionExpired) {
      const failure = new AppException(
        ErrorCode.SESSION_EXPIRED,
        '上传会话已过期，请重新上传',
        410,
      );
      this.logOssReconcileFailure(session, failure, startedAt, 'queryUpload');
      throw failure;
    }

    const details: Record<string, unknown> = {
      reason: result.noSuchUpload ? 'no_such_upload' : 'oss_reconcile_failed',
      retryable: result.retryableError,
      ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
      ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
    };
    const failure = createStorageError('OSS_UPLOAD_FAILED', {
      message: result.error?.message ?? '访问 OSS 服务失败，请稍后重试',
      details,
    });
    this.logOssReconcileFailure(session, failure, startedAt, 'queryUpload');
    throw failure;
  }

  /**
   * 核对数据库分片记录与磁盘文件存在性/大小，返回实际已完成分片与缺失分片。
   * 记录的分片大小/校验值格式异常时清理该损坏记录；磁盘缺失保留记录以便重传修复。
   */
  async getActualChunkState(session: UploadSession): Promise<UploadSessionChunkState> {
    const totalChunks = session.totalChunks;
    if (totalChunks === 0) {
      return { uploadedChunks: [], missingChunks: [] };
    }

    const totalSize = Number(session.totalSize);
    const records = await this.prisma.uploadChunk.findMany({
      where: { sessionId: session.id },
      orderBy: { chunkIndex: 'asc' },
    });

    const validRecords = new Map<number, { chunkSize: number; checksum: string }>();
    const corruptRecordIds: bigint[] = [];
    for (const record of records) {
      const inRange = record.chunkIndex >= 0 && record.chunkIndex < totalChunks;
      const expectedSize = inRange
        ? getExpectedChunkSize(record.chunkIndex, totalChunks, totalSize, session.chunkSize)
        : -1;
      const valid =
        inRange &&
        record.chunkSize === expectedSize &&
        CHECKSUM_PATTERN.test(record.checksum) &&
        record.storageKey === `chunks/${session.id}/${record.chunkIndex}.part`;
      if (valid) {
        validRecords.set(record.chunkIndex, {
          chunkSize: record.chunkSize,
          checksum: record.checksum,
        });
      } else {
        corruptRecordIds.push(record.id);
        if (inRange) {
          await this.storage.deleteChunk(session.id, record.chunkIndex).catch(() => false);
        }
      }
    }
    if (corruptRecordIds.length > 0) {
      await this.prisma.uploadChunk.deleteMany({ where: { id: { in: corruptRecordIds } } });
    }

    const entries = [...validRecords.entries()].sort((a, b) => a[0] - b[0]);
    const uploaded: number[] = [];
    for (let offset = 0; offset < entries.length; offset += STAT_CONCURRENCY) {
      const batch = entries.slice(offset, offset + STAT_CONCURRENCY);
      const checks = await Promise.all(
        batch.map(async ([chunkIndex, record]) => {
          try {
            const stat = await this.storage.statChunk(session.id, chunkIndex);
            return stat !== null && stat.size === record.chunkSize ? chunkIndex : null;
          } catch {
            return null;
          }
        }),
      );
      for (const index of checks) {
        if (index !== null) {
          uploaded.push(index);
        }
      }
    }
    uploaded.sort((a, b) => a - b);
    const uploadedSet = new Set(uploaded);
    const missing: number[] = [];
    for (let index = 0; index < totalChunks; index += 1) {
      if (!uploadedSet.has(index)) {
        missing.push(index);
      }
    }
    return { uploadedChunks: uploaded, missingChunks: missing };
  }
}
