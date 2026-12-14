import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { UploadSession, UploadSessionStatus } from '@prisma/client';
import { AppException, validationError } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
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

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{32}$/;
const STAT_CONCURRENCY = 32;

@Injectable()
export class UploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
  ) {}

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
    const ttlMs = this.config.uploadSessionTtlDays * 24 * 60 * 60 * 1000;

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
