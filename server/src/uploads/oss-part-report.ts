import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import { ossPartInvalid } from '../common/errors/storage-errors';
import { normalizeOssEtag } from '../storage/oss/oss-protocol';

/** 分片 MD5 校验值：32 位十六进制（允许大写，落库统一小写）。 */
export const OSS_PART_CHECKSUM_PATTERN = /^[0-9a-fA-F]{32}$/;
/** OSS 未加密对象单个 Part 的 ETag 为分片内容 MD5 十六进制值（规范化后 32 位小写）。 */
export const OSS_PART_ETAG_PATTERN = /^[0-9a-f]{32}$/;

const INDEX_PATTERN = /^\d{1,15}$/;
/** 原始 ETag 仅允许：32 位十六进制，或包裹一对双引号的 32 位十六进制（允许首尾空白）。 */
const RAW_ETAG_PATTERN = /^(?:[0-9a-fA-F]{32}|"[0-9a-fA-F]{32}")$/;
const ALLOWED_BODY_FIELDS = new Set(['size', 'checksum', 'etag']);

export interface OssPartReport {
  size: number;
  /** 归一化后的 32 位小写 MD5。 */
  checksum: string;
  /** 去引号、去首尾空白、转小写后的 32 位 MD5 ETag。 */
  etag: string;
}

export interface OssPartRecordLike {
  chunkSize: number;
  checksum: string;
  etag: string | null;
}

/**
 * 解析并校验路径中的 0 起始分片索引：
 * - 仅允许 1–15 位 ASCII 数字（拒绝负数、小数、空白、符号等）；
 * - 合法范围 0..totalChunks-1（0 字节会话 totalChunks=0，任何索引均非法）；
 * 非法统一抛出 400 OSS_PART_INVALID，且不产生任何数据库/OSS 副作用。
 */
export function parseOssPartIndex(raw: unknown, totalChunks: number): number {
  if (typeof raw !== 'string' || !INDEX_PATTERN.test(raw)) {
    throw ossPartInvalid({
      message: '分片序号不合法',
      details: { field: 'index' },
    });
  }
  const chunkIndex = Number(raw);
  if (
    !Number.isSafeInteger(chunkIndex) ||
    !Number.isSafeInteger(totalChunks) ||
    totalChunks < 0 ||
    chunkIndex < 0 ||
    chunkIndex >= totalChunks
  ) {
    throw ossPartInvalid({
      message: '分片序号超出范围',
      details: { field: 'index', totalChunks },
    });
  }
  return chunkIndex;
}

/**
 * 严格校验分片上报 body `{ size, checksum, etag }`：
 * - 必须为纯 JSON 对象且不含未知字段（与全局 DTO 白名单策略一致）；
 * - size 必须为安全整数且等于该索引的预期分片大小（末片按剩余字节计算）；
 * - checksum 必须为 32 位十六进制 MD5（统一小写）；
 * - etag 必须为字符串，经去引号/去空白/转小写规范化后为 32 位十六进制 MD5；
 * - 任意一项非法均抛出 400 OSS_PART_INVALID，校验阶段不触碰数据库与 OSS。
 */
export function parseOssPartReport(payload: unknown, expectedSize: number): OssPartReport {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw ossPartInvalid({
      message: '分片上报请求体必须为 JSON 对象',
      details: { field: 'body' },
    });
  }
  const record = payload as Record<string, unknown>;
  const unknownFields = Object.keys(record).filter((key) => !ALLOWED_BODY_FIELDS.has(key));
  if (unknownFields.length > 0) {
    throw ossPartInvalid({
      message: '分片上报请求体包含不支持的字段',
      details: { field: 'body' },
    });
  }

  const { size, checksum, etag } = record;
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
    throw ossPartInvalid({
      message: '分片大小必须为非负整数',
      details: { field: 'size' },
    });
  }
  if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || size !== expectedSize) {
    throw ossPartInvalid({
      message: '分片大小与预期不一致',
      details: { field: 'size', expectedSize },
    });
  }
  if (typeof checksum !== 'string' || !OSS_PART_CHECKSUM_PATTERN.test(checksum)) {
    throw ossPartInvalid({
      message: '分片校验值必须为 32 位十六进制 MD5',
      details: { field: 'checksum' },
    });
  }
  if (typeof etag !== 'string') {
    throw ossPartInvalid({
      message: '分片 ETag 必须为字符串',
      details: { field: 'etag' },
    });
  }
  if (!RAW_ETAG_PATTERN.test(etag.trim())) {
    throw ossPartInvalid({
      message: '分片 ETag 格式不合法',
      details: { field: 'etag' },
    });
  }
  const normalizedEtag = normalizeOssEtag(etag);
  if (!OSS_PART_ETAG_PATTERN.test(normalizedEtag)) {
    throw ossPartInvalid({
      message: '分片 ETag 格式不合法',
      details: { field: 'etag' },
    });
  }

  return {
    size: expectedSize,
    checksum: checksum.toLowerCase(),
    etag: normalizedEtag,
  };
}

/** 已有分片记录与本次上报值在归一化后是否一致（etag 为空视为可补齐）。 */
export function isOssPartRecordCompatible(
  existing: OssPartRecordLike,
  report: OssPartReport,
  expectedSize: number,
): boolean {
  if (existing.chunkSize !== expectedSize) {
    return false;
  }
  if (existing.checksum.trim().toLowerCase() !== report.checksum) {
    return false;
  }
  if (existing.etag === null) {
    return true;
  }
  return normalizeOssEtag(existing.etag) === report.etag;
}

/**
 * 同一分片序号已存在且 size/checksum/etag 冲突：不静默覆盖，返回 409 OSS_PART_INVALID。
 * 需求 6.4 允许 `OSS_PART_INVALID` 使用 400 / 409；格式非法仍由 `ossPartInvalid()` 固定为 400。
 */
export function ossPartConflict(chunkIndex: number): AppException {
  return new AppException(ErrorCode.OSS_PART_INVALID, '该分片已存在且上报信息不一致', 409, {
    chunkIndex,
  });
}
