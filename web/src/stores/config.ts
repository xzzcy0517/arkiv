import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { PublicConfig } from '../types';
import { fetchPublicConfig } from '../api/config';

export const useConfigStore = defineStore('config', () => {
  const config = ref<PublicConfig | null>(null);
  const loading = ref(false);
  let pending: Promise<PublicConfig> | null = null;

  /** 加载公共运行时配置（缓存；并发调用共享同一请求）。 */
  async function load(force = false): Promise<PublicConfig> {
    if (config.value && !force) {
      return config.value;
    }
    if (pending && !force) {
      return pending;
    }
    loading.value = true;
    const request = fetchPublicConfig()
      .then((result) => {
        config.value = result;
        return result;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    pending = request;
    return request;
  }

  function reset(): void {
    config.value = null;
  }

  return { config, loading, load, reset };
});
