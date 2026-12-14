import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { PROJECT_ROOT } from './config-paths';

/** 读取 server/package.json 的版本号，用于启动日志。 */
export function readAppVersion(): string {
  try {
    const content = readFileSync(path.resolve(PROJECT_ROOT, 'server', 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(content);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as { version?: unknown }).version === 'string'
    ) {
      return (parsed as { version: string }).version;
    }
  } catch {
    // 忽略读取失败，使用兜底版本号
  }
  return '0.0.0';
}
