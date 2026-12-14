import { ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchSetupStatus } from '../api/auth';

export const useSetupStore = defineStore('setup', () => {
  const initialized = ref<boolean | null>(null);
  const loading = ref(false);
  let pending: Promise<boolean> | null = null;

  /** 获取并缓存系统初始化状态（并发调用共享同一请求）。 */
  async function ensure(force = false): Promise<boolean> {
    if (initialized.value !== null && !force) {
      return initialized.value;
    }
    if (pending && !force) {
      return pending;
    }
    loading.value = true;
    const request = fetchSetupStatus()
      .then((result) => {
        initialized.value = result.initialized;
        return result.initialized;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    pending = request;
    return request;
  }

  function setInitialized(value: boolean): void {
    initialized.value = value;
  }

  function reset(): void {
    initialized.value = null;
  }

  return { initialized, loading, ensure, setInitialized, reset };
});
