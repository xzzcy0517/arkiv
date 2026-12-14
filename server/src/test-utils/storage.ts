import { rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { StorageService } from '../storage/storage.types';

export function getTestDataDir(): string {
  return process.env.DATA_DIR || path.join(os.tmpdir(), 'arkiv-test-data');
}

/** 清空测试数据目录并重新初始化存储目录结构。 */
export async function resetTestStorage(storage: StorageService): Promise<void> {
  await rm(getTestDataDir(), { recursive: true, force: true });
  await storage.init();
}
