import { randomUUID } from 'node:crypto';
import { AppException } from '../../common/errors/app.exception';
import { storageNotConfigured } from '../../common/errors/storage-errors';
import { normalizeOssUploadPrefix } from '../../config/oss-config';
import { extractExtension } from '../../files/file-utils';
import { assertSessionId, sanitizeExtension } from '../storage-path';
import { isValidOssObjectKey } from './oss-protocol';

/** 对象键中固定使用的文件目录段（与本地存储 files/ 语义一致）。 */
export const OSS_OBJECT_KEY_FILES_SEGMENT = 'files';
/**
 * 与 files.storage_key VARCHAR(255) 对齐（upload_sessions.oss_object_key 为 VARCHAR(512)，
 * 但完成上传时会写入 files.storage_key，因此按更严格的 255 上限校验最终对象键长度）。
 */
export const OSS_OBJECT_KEY_STORAGE_MAX_LENGTH = 255;

/** 随机对象名必须是 UUID，避免自定义生成器向对象键注入非法片段。 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GenerateOssObjectKeyInput {
  /** OSS_UPLOAD_PREFIX 配置值；会按 0.1 规则规范化（去开头 /、补结尾 /）。 */
  uploadPrefix: string;
  /** 上传会话 ID（UUID，仅安全字符）；作为对象键路径段，绝不使用用户输入路径。 */
  sessionId: string;
  /** 原始文件名：仅用于提取扩展名并清洗，文件名主体不会进入对象键。 */
  fileName?: string;
  /** 已提取的扩展名（可带点、大写或非法字符，会按白名单清洗）；提供时优先于 fileName。 */
  extension?: string;
  /** 随机 UUID 生成器（测试可注入）；默认使用 crypto.randomUUID。 */
  generateUuid?: () => string;
}

/** 构造不包含任何配置值的明确配置错误（HTTP 503 / STORAGE_NOT_CONFIGURED）。 */
function invalidPrefix(rule?: string): AppException {
  const suffix = rule !== undefined ? `（${rule}）` : '';
  return storageNotConfigured({
    message: `OSS 上传前缀配置不合法${suffix}，请检查 OSS_UPLOAD_PREFIX 配置`,
  });
}

/**
 * 规范化并校验对象键使用的 OSS 上传前缀。
 * 复用 0.1 的 `normalizeOssUploadPrefix`（去开头 `/`、补结尾 `/`、拒绝 `..`/控制字符/空字符/
 * 通配符与路径字符 `*`、`?`、`\`、`#`），再按 OSS 对象键安全规则确认前缀不含 `.` 路径段等
 * 非法内容；非法时抛出配置错误。
 */
export function resolveOssObjectKeyPrefix(uploadPrefix: string): string {
  if (typeof uploadPrefix !== 'string') {
    throw invalidPrefix();
  }
  const normalized = normalizeOssUploadPrefix(uploadPrefix);
  if (!normalized.ok) {
    throw invalidPrefix(normalized.rule);
  }
  // 前缀去掉末尾 `/` 后应可作为合法对象键；避免 `./`、`dev/?x` 等生成非法对象键。
  if (!isValidOssObjectKey(normalized.value.slice(0, -1))) {
    throw invalidPrefix('包含 OSS 对象键不允许的字符或路径段');
  }
  return normalized.value;
}

/**
 * 清洗扩展名：复用现有本地存储白名单规则
 * （小写字母与数字、最长 16 位、去掉点号与其他字符），空值/全非法返回空串。
 */
export function sanitizeOssObjectKeyExtension(extension: string): string {
  if (typeof extension !== 'string') {
    throw new TypeError('OSS 对象键扩展名必须为字符串');
  }
  return sanitizeExtension(extension);
}

/** 从原始文件名提取并清洗扩展名；文件名主体不会保留，无扩展名返回空串。 */
export function extractOssObjectKeyExtension(fileName: string): string {
  if (typeof fileName !== 'string') {
    throw new TypeError('OSS 对象键文件名必须为字符串');
  }
  return sanitizeExtension(extractExtension(fileName));
}

function resolveObjectExtension(input: GenerateOssObjectKeyInput): string {
  if (input.extension !== undefined) {
    return sanitizeOssObjectKeyExtension(input.extension);
  }
  if (input.fileName !== undefined) {
    return extractOssObjectKeyExtension(input.fileName);
  }
  return '';
}

function resolveObjectUuid(input: GenerateOssObjectKeyInput): string {
  if (input.generateUuid !== undefined && typeof input.generateUuid !== 'function') {
    throw new TypeError('OSS 对象键 UUID 生成器必须为函数');
  }
  const uuid = input.generateUuid ? input.generateUuid() : randomUUID();
  if (typeof uuid !== 'string' || !UUID_PATTERN.test(uuid)) {
    throw new Error('生成 OSS 对象键失败：随机 UUID 格式不合法');
  }
  return uuid.toLowerCase();
}

/**
 * 服务端安全生成 OSS 对象键：
 * `<规范化后的 OSS_UPLOAD_PREFIX>files/<sessionId>/<randomUUID><.清洗后的扩展名>`。
 * - 原始文件名仅用于提取扩展名，文件名主体与用户路径片段绝不拼入；
 * - sessionId 必须是 UUID（复用 assertSessionId，仅含 `[0-9a-f-]`）；
 * - 最终对象键通过 `isValidOssObjectKey` 与 files.storage_key 的 255 字符上限校验
 *   （超长直接返回配置错误，不截断以避免碰撞），防止路径穿越/非法字符。
 */
export function generateOssObjectKey(input: GenerateOssObjectKeyInput): string {
  if (typeof input !== 'object' || input === null) {
    throw invalidPrefix();
  }
  const prefix = resolveOssObjectKeyPrefix(input.uploadPrefix);
  const sessionId = assertSessionId(input.sessionId);
  const extension = resolveObjectExtension(input);
  const uuid = resolveObjectUuid(input);
  const objectKey = `${prefix}${OSS_OBJECT_KEY_FILES_SEGMENT}/${sessionId}/${uuid}${
    extension ? `.${extension}` : ''
  }`;
  if (objectKey.length > OSS_OBJECT_KEY_STORAGE_MAX_LENGTH || !isValidOssObjectKey(objectKey)) {
    throw invalidPrefix(
      `生成的对象键长度超过 ${OSS_OBJECT_KEY_STORAGE_MAX_LENGTH} 字符上限或包含非法字符`,
    );
  }
  return objectKey;
}
