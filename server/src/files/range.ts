export type RangeParseResult =
  | { kind: 'none' }
  | { kind: 'range'; start: number; end: number; length: number }
  | { kind: 'unsatisfiable' };

const INTEGER_PATTERN = /^\d+$/;

function unsatisfiable(): RangeParseResult {
  return { kind: 'unsatisfiable' };
}

/**
 * 解析 HTTP Range 请求头（仅支持单个 bytes 区间）：
 * - `bytes=start-end`（闭区间，end 超出文件大小时按 RFC 截断为 size-1）
 * - `bytes=start-`（从 start 到末尾）
 * - `bytes=-suffix`（最后 suffix 字节）
 * 多区间、非法语法、起始越界、空文件带 Range 均返回 unsatisfiable（416）。
 */
export function parseRangeHeader(header: string | undefined, fileSize: number): RangeParseResult {
  if (header === undefined || header === '') {
    return { kind: 'none' };
  }
  if (!Number.isSafeInteger(fileSize) || fileSize < 0) {
    return unsatisfiable();
  }

  const match = /^bytes=(.+)$/i.exec(header);
  if (!match) {
    return unsatisfiable();
  }
  const spec = match[1] ?? '';
  if (spec.length === 0 || spec.includes(',')) {
    return unsatisfiable();
  }
  if (fileSize === 0) {
    return unsatisfiable();
  }

  const dashIndex = spec.indexOf('-');
  if (dashIndex === -1 || spec.indexOf('-', dashIndex + 1) !== -1) {
    return unsatisfiable();
  }
  const startPart = spec.slice(0, dashIndex);
  const endPart = spec.slice(dashIndex + 1);

  if (startPart === '' && endPart === '') {
    return unsatisfiable();
  }

  if (startPart === '') {
    if (!INTEGER_PATTERN.test(endPart)) {
      return unsatisfiable();
    }
    const suffix = Number(endPart);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return unsatisfiable();
    }
    const start = suffix >= fileSize ? 0 : fileSize - suffix;
    const end = fileSize - 1;
    return { kind: 'range', start, end, length: end - start + 1 };
  }

  if (!INTEGER_PATTERN.test(startPart)) {
    return unsatisfiable();
  }
  const start = Number(startPart);
  if (!Number.isSafeInteger(start) || start >= fileSize) {
    return unsatisfiable();
  }

  if (endPart === '') {
    const end = fileSize - 1;
    return { kind: 'range', start, end, length: end - start + 1 };
  }

  if (!INTEGER_PATTERN.test(endPart)) {
    return unsatisfiable();
  }
  const rawEnd = Number(endPart);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) {
    return unsatisfiable();
  }
  const end = Math.min(rawEnd, fileSize - 1);
  return { kind: 'range', start, end, length: end - start + 1 };
}
