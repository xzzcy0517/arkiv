import { createHash, randomUUID } from 'node:crypto';
import { Transform, TransformCallback } from 'node:stream';
import { Injectable } from '@nestjs/common';
import { UploadSession, UploadSessionStatus } from '@prisma/client';
import { Request } from 'express';
import {
  AppException,
  badRequest,
  notFound,
  validationError,
} from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { KeyedMutex } from '../common/keyed-mutex';
import { AppConfigService } from '../config/app-config.service';
import {
  calculateTotalChunks,
  getExpectedChunkSize,
  validateOriginalFileName,
} from '../files/file-utils';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.types';
import { InitUploadDto } from './uploads.dto';

export interface UploadInitResult {
  sessionId: string;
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

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{32}$/;
const STAT_CONCURRENCY = 32;

@Injectable()
export class UploadsService {
  private readonly chunkLocks = new KeyedMutex();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
  ) {}

  private get sessionTtlMs(): number {
    return this.config.uploadSessionTtlDays * 24 * 60 * 60 * 1000;
  }

  async init(userId: bigint, dto: InitUploadDto): Promise<UploadInitResult> {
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
          const updated = await tx.uploadSession.update({
            where: { id: active.id },
            data: { expiresAt },
          });
          return { session: updated, resumed: true };
        }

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
            status: UploadSessionStatus.ACTIVE,
            expiresAt,
          },
        });
        return { session: created, resumed: false };
      },
      { timeout: 10_000, maxWait: 5_000 },
    );

    const chunkState = await this.getActualChunkState(session);
    return {
      sessionId: session.id,
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      uploadedChunks: chunkState.uploadedChunks,
      missingChunks: chunkState.missingChunks,
      status: resumed ? 'resumed' : 'created',
      expiresAt: session.expiresAt.toISOString(),
    };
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

      return { chunkIndex, size: expectedSize, checksum: expectedMd5 };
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
