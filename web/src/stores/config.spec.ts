import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicConfig } from '../types';

const fetchPublicConfig = vi.fn<() => Promise<PublicConfig>>();
vi.mock('../api/config', () => ({
  fetchPublicConfig: () => fetchPublicConfig(),
}));

import { useConfigStore } from './config';

describe('配置 store', () => {
  const config: PublicConfig = {
    maxFileSize: 10737418240,
    chunkSize: 5242880,
    uploadMaxFiles: 3,
    uploadChunkConcurrency: 3,
    uploadChunkRetry: 3,
    pageSize: 20,
  };

  beforeEach(() => {
    setActivePinia(createPinia());
    fetchPublicConfig.mockReset();
  });

  it('加载一次并缓存；并发调用共享请求', async () => {
    let resolveRequest: ((value: PublicConfig) => void) | undefined;
    fetchPublicConfig.mockReturnValue(
      new Promise<PublicConfig>((resolve) => {
        resolveRequest = resolve;
      }),
    );
    const store = useConfigStore();
    const first = store.load();
    const second = store.load();
    expect(fetchPublicConfig).toHaveBeenCalledTimes(1);
    resolveRequest?.(config);
    await expect(first).resolves.toEqual(config);
    await expect(second).resolves.toEqual(config);
    expect(store.config).toEqual(config);
    await expect(store.load()).resolves.toEqual(config);
    expect(fetchPublicConfig).toHaveBeenCalledTimes(1);
  });

  it('支持强制刷新', async () => {
    fetchPublicConfig.mockResolvedValue(config);
    const store = useConfigStore();
    await store.load();
    fetchPublicConfig.mockResolvedValue({ ...config, pageSize: 50 });
    await store.load(true);
    expect(store.config?.pageSize).toBe(50);
    expect(fetchPublicConfig).toHaveBeenCalledTimes(2);
  });
});
