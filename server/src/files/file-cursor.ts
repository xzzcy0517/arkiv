import { parseBigIntId } from '../common/bigint';

export interface FileCursor {
  uploadedAt: Date;
  id: bigint;
}

/** 编码文件列表游标：base64url(JSON{uploadedAt, id})，不暴露明文。 */
export function encodeFileCursor(cursor: FileCursor): string {
  return Buffer.from(
    JSON.stringify({ t: cursor.uploadedAt.toISOString(), i: cursor.id.toString() }),
    'utf8',
  ).toString('base64url');
}

/** 解码并校验游标，非法返回 null。 */
export function decodeFileCursor(raw: string): FileCursor | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) {
    return null;
  }
  try {
    const json = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const record = parsed as { t?: unknown; i?: unknown };
    if (typeof record.t !== 'string' || typeof record.i !== 'string') {
      return null;
    }
    const uploadedAt = new Date(record.t);
    if (Number.isNaN(uploadedAt.getTime())) {
      return null;
    }
    const id = parseBigIntId(record.i);
    if (!id) {
      return null;
    }
    return { uploadedAt, id };
  } catch {
    return null;
  }
}
