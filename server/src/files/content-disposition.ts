/**
 * 编码 RFC 5987 的 UTF-8 文件名（attr-char 之外的字符百分号编码）。
 */
export function encodeRfc5987(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '%20');
}

/** 生成 ASCII 安全回退文件名（非 ASCII/引号/控制字符替换为下划线）。 */
export function asciiFallbackFileName(fileName: string): string {
  let result = '';
  for (const char of fileName) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e && char !== '"' && char !== '\\') {
      result += char;
    } else {
      result += '_';
    }
  }
  return result.length > 0 ? result : 'download';
}

function stripControlCharacters(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 0x1f && code !== 0x7f) {
      result += value[index];
    }
  }
  return result;
}

/**
 * 生成 Content-Disposition 响应头值，兼容中文文件名并防止响应头注入：
 * `type; filename="ascii-fallback"; filename*=UTF-8''<encoded>`
 */
export function buildContentDisposition(
  type: 'inline' | 'attachment',
  originalName: string,
): string {
  const safeName = stripControlCharacters(originalName);
  const fallback = asciiFallbackFileName(safeName);
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(safeName)}`;
}
