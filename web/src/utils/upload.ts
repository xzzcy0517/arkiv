import type { StorageType } from '../types';

/** 上传任务存储类型标签文案（任务面板使用，区别于当前目标完整文案）。 */
export const STORAGE_TYPE_LABELS: Record<StorageType, string> = {
  LOCAL: '本地',
  OSS: 'OSS',
};

const SPEED_UNITS = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'] as const;

function trimFixed(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.?0+$/, '');
}

/**
 * 格式化上传耗时（毫秒）：
 * - 小于 1 秒显示毫秒，如 `850ms`；0 毫秒显示 `0ms`；
 * - 小于 1 分钟显示秒并最多保留一位小数，如 `1.2s`、`2s`；
 * - 小于 1 小时显示中文分秒，如 `2分3秒`（整分钟省略秒）；
 * - 1 小时及以上显示小时分秒（省略值为 0 的尾段），如 `1小时2分3秒`。
 * 非法或负数返回 `—`。
 */
export function formatUploadDuration(durationMs: number | null | undefined): string {
  if (
    durationMs === null ||
    durationMs === undefined ||
    !Number.isFinite(durationMs) ||
    durationMs < 0
  ) {
    return '—';
  }
  if (durationMs === 0) {
    return '0ms';
  }
  if (durationMs < 1000) {
    return `${Math.max(1, Math.round(durationMs))}ms`;
  }
  if (durationMs < 60_000) {
    const roundedSeconds = Math.round(durationMs / 100) / 10;
    if (roundedSeconds < 60) {
      return `${trimFixed(roundedSeconds, 1)}s`;
    }
  }
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 3600) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes === 0) {
      return `${seconds}s`;
    }
    return seconds > 0 ? `${minutes}分${seconds}秒` : `${minutes}分`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [`${hours}小时`];
  if (minutes > 0) {
    parts.push(`${minutes}分`);
  }
  if (seconds > 0) {
    parts.push(`${seconds}秒`);
  }
  return parts.join('');
}

/**
 * 格式化上传平均速度（字节/秒，1024 进制），最多保留两位小数并去除多余的 0。
 * 空值/非法/负数返回 `—`；0 字节速度显示 `0 B/s`。
 */
export function formatUploadSpeed(bytesPerSecond: number | null | undefined): string {
  if (
    bytesPerSecond === null ||
    bytesPerSecond === undefined ||
    !Number.isFinite(bytesPerSecond) ||
    bytesPerSecond < 0
  ) {
    return '—';
  }
  if (bytesPerSecond === 0) {
    return '0 B/s';
  }
  let value = bytesPerSecond;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < SPEED_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${trimFixed(value, 2)} ${SPEED_UNITS[unitIndex]}`;
}

/**
 * 计算平均上传速度（字节/秒）= 文件大小 / 耗时秒数。
 * - 0 字节文件返回 0（无论耗时是否为 0）；
 * - 非空文件但耗时为 0ms（或非法值）无法计算，返回 null，由界面展示占位符。
 */
export function computeAverageUploadSpeed(bytes: number, durationMs: number): number | null {
  if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  if (bytes === 0) {
    return 0;
  }
  if (durationMs <= 0) {
    return null;
  }
  return bytes / (durationMs / 1000);
}
