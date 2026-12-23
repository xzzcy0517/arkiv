import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform, TransformCallback } from 'node:stream';
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { File, Prisma, StorageType, UploadSession, UploadSessionStatus } from '@prisma/client';
import { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import {
  AppException,
  badRequest,
  notFound,
  validationError,
} from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { createStorageError, storageNotConfigured } from '../common/errors/storage-errors';
import { KeyedMutex } from '../common/keyed-mutex';
import { sanitizeLogErrorReason } from '../common/logging/log-redaction';
import { AppConfigService } from '../config/app-config.service';
import {
  calculateTotalChunks,
  categoryForExtension,
  dedupeFileName,
  extractExtension,
  getExpectedChunkSize,
  mimeTypeForExtension,
  validateOriginalFileName,
} from '../files/file-utils';
import { FileItem, toFileItem } from '../files/file.types';
import { PrismaService } from '../prisma/prisma.service';
import { SystemSettingsService } from '../settings/system-settings.service';
import { StorageService } from '../storage/storage.types';
import { OssPartsReconcileService } from './oss-parts-reconcile.service';
import { InitUploadDto } from './uploads.dto';
import { resolveFileCrc64ForStorageType } from './uploads-crc64';

export interface UploadInitResult {
  sessionId: string;
  storageType: StorageType;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  missingChunks: number[];
  status: 'created' | 'resumed';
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

export interface UploadSessionQueryResult {
  sessionId: string;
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
const MAX_MERGE_NAME_CONFLICTS = 10;
const MAX_NAME_ATTEMPTS = 1000;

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
  private readonly activeMerges = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
    private readonly settings: SystemSettingsService,
    private readonly ossPartReconciler: OssPartsReconcileService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(UploadsService.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      const recovered = await this.recoverStaleMergingSessions();
      if (recovered > 0) {
        this.logger.warn({ recovered, outcome: 'recovered' }, '启动时恢复了卡在合并中的上传会话');
      }
    } catch (error) {
      this.logger.error(
        { outcome: 'failure', err: sanitizeLogErrorReason(error) },
        '启动恢复合并会话失败',
      );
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

    const { session, resumed } = await this.prisma.$transaction(
      async (tx) => {
        // 串行化同一用户的 init（行锁仅在短事务内持有）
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

        const expiresAt = new Date(Date.now() + ttlMs);

        if (active) {
          if (active.totalSize !== BigInt(dto.totalSize) || active.originalName !== fileName) {
            throw new AppException(
              ErrorCode.CONFLICT,
              '相同指纹的上传会话参数不一致，请重新选择文件上传',
              409,
            );
          }
          // 续传 OSS 会话必须依赖可用 OSS 配置，缺失/非法时明确报配置错误，绝不降级为本地会话。
          if (active.storageType === StorageType.OSS) {
            this.assertOssConfigured();
          }
          const fileCrc64 = resolveFileCrc64ForStorageType(active.storageType, dto.fileCrc64);
          const updated = await tx.uploadSession.update({
            where: { id: active.id },
            data: {
              expiresAt,
              // 旧会话未记录 CRC64 时用本次请求补齐；已有值保持不变。
              ...(active.fileCrc64 === null && fileCrc64 !== null ? { fileCrc64 } : {}),
            },
          });
          return { session: updated, resumed: true };
        }

        // 未命中活跃会话：按当前系统模式创建新会话并固化 storageType。
        const storageType = await this.settings.getStorageMode();
        if (storageType === StorageType.OSS) {
          this.assertOssConfigured();
        }
        const fileCrc64 = resolveFileCrc64ForStorageType(storageType, dto.fileCrc64);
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
            storageType,
            fileCrc64,
            status: UploadSessionStatus.ACTIVE,
            expiresAt,
          },
        });
        return { session: created, resumed: false };
      },
      { timeout: 10_000, maxWait: 5_000 },
    );

    const chunkState =
      session.storageType === StorageType.OSS
        ? await this.getOssChunkState(session)
        : await this.getActualChunkState(session);
    this.logger.info(
      {
        storageType: session.storageType,
        sessionId: session.id,
        ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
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
    };
  }

  /** 校验 OSS 配置是否就绪（仅变量名/规则，不输出配置值）；未就绪时抛出 503。 */
  private assertOssConfigured(): void {
    if (!this.config.isOssConfigReady('OSS')) {
      throw storageNotConfigured();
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
   * 接收原始分片流并落盘、幂等写入分片记录。
   * 同一 (sessionId, chunkIndex) 在进程内串行处理，配合数据库唯一约束保证无脏数据。
   */
  async uploadChunk(
    userId: bigint,
    sessionId: string,
    chunkIndex: number,
    req: Request,
  ): Promise<UploadChunkResult> {
    return this.chunkLocks.runExclusive(`${sessionId}:${chunkIndex}`, async () => {
      const startedAt = Date.now();
      const session = await this.requireSessionForUser(sessionId, userId);
      this.assertSessionActive(session);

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
          outcome: 'success',
          durationMs: Date.now() - startedAt,
        },
        '分片上传完成',
      );
      return { chunkIndex, size: expectedSize, checksum: expectedMd5 };
    });
  }

  /** 查询上传会话状态与实际已完成/缺失分片（仅创建者可见）。 */
  async getSession(userId: bigint, sessionId: string): Promise<UploadSessionQueryResult> {
    const session = await this.requireSessionForUser(sessionId, userId);
    const chunkState =
      session.status === UploadSessionStatus.ACTIVE
        ? await this.getActualChunkState(session)
        : { uploadedChunks: [], missingChunks: [] };
    return {
      sessionId: session.id,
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
   * 取消上传会话：
   * - ACTIVE：条件更新为 CANCELED 并删除分片记录，提交后尽力清理磁盘分片与临时合并文件
   * - CANCELED：幂等成功
   * - MERGING：409 正在合并
   * - COMPLETED：409 拒绝（需走文件删除接口）
   * - EXPIRED/FAILED：幂等返回成功
   */
  async cancel(userId: bigint, sessionId: string): Promise<void> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    const baseLogFields = {
      storageType: session.storageType,
      sessionId,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
    };
    const logCanceled = (outcome: string): void => {
      this.logger.info(
        { ...baseLogFields, outcome, durationMs: Date.now() - startedAt },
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
          },
          '取消上传后清理磁盘分片失败',
        );
      });
      await this.storage.deleteTempMergeFiles(sessionId).catch(() => 0);
    };

    if (session.status === UploadSessionStatus.CANCELED) {
      await cleanupDisk();
      logCanceled('idempotent');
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
      logCanceled('idempotent');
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
        logCanceled('idempotent');
        return;
      }
      if (outcome.current.status === UploadSessionStatus.MERGING) {
        throw new AppException(ErrorCode.UPLOAD_IN_PROGRESS, '文件正在合并中，请稍后再试', 409);
      }
      if (outcome.current.status === UploadSessionStatus.COMPLETED) {
        throw new AppException(ErrorCode.CONFLICT, '上传已完成，如需删除请使用文件删除功能', 409);
      }
      await cleanupDisk();
      logCanceled('idempotent');
      return;
    }

    await cleanupDisk();
    logCanceled('canceled');
  }

  /** 获取当前正在合并中的会话 ID 集合（供清理任务跳过活跃合并）。 */
  getActiveMergeSessionIds(): ReadonlySet<string> {
    return this.activeMerges;
  }

  /** 恢复长时间卡在 MERGING 且非活跃的会话：回退 ACTIVE 并清理临时合并文件。 */
  async recoverStaleMergingSessions(): Promise<number> {
    const cutoff = new Date(Date.now() - this.config.mergeStaleMinutes * 60 * 1000);
    const stale = await this.prisma.uploadSession.findMany({
      where: { status: UploadSessionStatus.MERGING, updatedAt: { lte: cutoff } },
      select: { id: true },
    });
    let recovered = 0;
    for (const item of stale) {
      if (this.activeMerges.has(item.id)) {
        continue;
      }
      const updated = await this.prisma.uploadSession.updateMany({
        where: { id: item.id, status: UploadSessionStatus.MERGING },
        data: { status: UploadSessionStatus.ACTIVE },
      });
      if (updated.count > 0) {
        recovered += 1;
        await this.storage.deleteTempMergeFiles(item.id).catch(() => 0);
      }
    }
    return recovered;
  }

  private async revertMergingToActive(
    sessionId: string,
    storageType?: UploadSession['storageType'],
  ): Promise<void> {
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
          outcome: 'failure',
          err: sanitizeLogErrorReason(error),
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

  private async persistCompletedFile(
    session: UploadSession,
    finalKey: string,
    extension: string,
    category: ReturnType<typeof categoryForExtension>,
    mimeType: string,
    uploaderUsername: string,
  ): Promise<File> {
    const totalSize = Number(session.totalSize);
    for (let attempt = 0; attempt < MAX_MERGE_NAME_CONFLICTS; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM upload_sessions WHERE id = ${session.id} FOR UPDATE`;
            const current = await tx.uploadSession.findUnique({ where: { id: session.id } });
            if (!current || current.status !== UploadSessionStatus.MERGING) {
              throw new AppException(ErrorCode.CONFLICT, '上传会话状态已变化，无法完成合并', 409);
            }

            let candidate: string | undefined;
            for (let index = 0; index < MAX_NAME_ATTEMPTS; index += 1) {
              const name = dedupeFileName(session.originalName, index);
              const existing = await tx.file.findUnique({
                where: { originalName: name },
                select: { id: true },
              });
              if (!existing) {
                candidate = name;
                break;
              }
            }
            if (!candidate) {
              throw new AppException(ErrorCode.CONFLICT, '同名文件数量过多，无法保存', 409);
            }

            const created = await tx.file.create({
              data: {
                originalName: candidate,
                storageKey: finalKey,
                extension,
                category,
                mimeType,
                size: BigInt(totalSize),
                fingerprint: session.fingerprint,
                fileHash: session.fileHash,
                uploaderId: session.userId,
                uploaderUsername,
              },
            });
            await tx.uploadSession.update({
              where: { id: session.id },
              data: {
                status: UploadSessionStatus.COMPLETED,
                completedFileId: created.id,
              },
            });
            await tx.uploadChunk.deleteMany({ where: { sessionId: session.id } });
            return created;
          },
          { timeout: 10_000, maxWait: 5_000 },
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          continue;
        }
        throw error;
      }
    }
    throw new AppException(ErrorCode.CONFLICT, '同名文件过多，请稍后重试', 409);
  }

  /**
   * 确认上传完成并流式合并分片：
   * - 条件更新 ACTIVE → MERGING 防重复合并
   * - 预检缺片返回 UPLOAD_INCOMPLETE
   * - 流式逐片 MD5 + 整文件 SHA-256 校验
   * - 原子移动最终文件并事务写入 files / 更新会话 / 删除分片记录
   */
  private async resolveCompleteState(session: UploadSession): Promise<FileItem | null> {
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
      return toFileItem(file);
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

  async complete(userId: bigint, sessionId: string): Promise<FileItem> {
    const startedAt = Date.now();
    const session = await this.requireSessionForUser(sessionId, userId);
    const baseLogFields = {
      storageType: session.storageType,
      sessionId,
      ...(session.ossObjectKey ? { objectKey: session.ossObjectKey } : {}),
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

    this.activeMerges.add(sessionId);
    try {
      const file = await this.performMerge(session);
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

  private async performMerge(session: UploadSession): Promise<FileItem> {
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

      const file = await this.persistCompletedFile(
        session,
        finalKey,
        extension,
        category,
        mimeType,
        uploader.username,
      );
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
      return toFileItem(file);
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
   * OSS 会话分片对账：委托可复用的 OssPartsReconcileService 访问 ListParts 并同步 MySQL，
   * 返回真实的已完成/缺失分片列表。
   * TODO 3.7 将基于对账结果的 noSuchUpload/retryableError 实现自动重建与明确错误分类；
   * 当前除会话变更返回 409 CONFLICT 外，其余失败统一转换为 OSS_UPLOAD_FAILED，
   * 避免把对账失败误当作分片缺失。
   */
  private async getOssChunkState(session: UploadSession): Promise<UploadSessionChunkState> {
    const totalChunks = session.totalChunks;
    if (totalChunks === 0) {
      return { uploadedChunks: [], missingChunks: [] };
    }
    const uploadId = session.ossUploadId;
    const objectKey = session.ossObjectKey;
    if (!uploadId || !objectKey) {
      return this.getOssPersistedChunkState(session);
    }

    const result = await this.ossPartReconciler.reconcile(session);
    if (result.status === 'ok') {
      return {
        uploadedChunks: result.uploadedChunks,
        missingChunks: result.missingChunks,
      };
    }
    if (result.status === 'session_changed') {
      throw new AppException(
        ErrorCode.CONFLICT,
        result.error?.message ?? '上传会话已变更，请刷新后重试',
        409,
      );
    }

    const details: Record<string, unknown> = {
      reason: result.noSuchUpload ? 'no_such_upload' : 'oss_reconcile_failed',
      retryable: result.retryableError,
      ...(result.error?.ossCode ? { ossCode: result.error.ossCode } : {}),
      ...(result.error?.requestId ? { requestId: result.error.requestId } : {}),
    };
    throw createStorageError('OSS_UPLOAD_FAILED', {
      message: result.error?.message ?? '访问 OSS 服务失败，请稍后重试',
      details,
    });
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
