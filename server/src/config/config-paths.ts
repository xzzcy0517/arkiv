import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * 从当前文件所在目录向上查找仓库根目录。
 * 判定依据：根 package.json 的 workspaces 包含 "server"。
 * 兼容 ts-node / jest（server/src/config）与构建产物（server/dist/config）。
 */
function findProjectRoot(startDir: string): string {
  let current = startDir;

  while (true) {
    const packageJsonPath = path.join(current, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as {
          workspaces?: unknown;
        };
        if (Array.isArray(parsed.workspaces) && parsed.workspaces.includes('server')) {
          return current;
        }
      } catch {
        // 忽略无法解析的 package.json，继续向上查找
      }
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return startDir;
    }
    current = parent;
  }
}

export const PROJECT_ROOT = findProjectRoot(__dirname);

/** 根目录 .env 优先，其次为 server/.env（用于本地覆盖）。 */
export const ENV_FILE_PATHS: string[] = [
  path.resolve(PROJECT_ROOT, '.env'),
  path.resolve(PROJECT_ROOT, 'server', '.env'),
];
