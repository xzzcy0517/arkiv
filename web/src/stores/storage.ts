import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type {
  StorageConnectionTestResult,
  StorageMode,
  StorageSettingsResponse,
  StorageTargetResponse,
} from '../types';
import {
  getStorageSettings,
  getStorageTarget,
  testStorageConnection as requestStorageConnectionTest,
  updateStorageSettings as requestUpdateStorageSettings,
} from '../api/storage';

/** 存储相关错误由调用页面按需展示，统一跳过全局 Toast，避免重复提示。 */
const STORAGE_API_OPTIONS = { skipErrorToast: true } as const;

/**
 * 系统存储设置与当前上传目标状态。
 * - 所有页面共享同一 Pinia 实例：切换成功或加载到最新设置后，各页面可立即读取新的目标模式。
 * - 上传目标接口支持缓存读取与强制刷新（并发非强制调用共享同一请求）。
 * - 更新设置成功后将服务端返回的最新设置与目标模式写回状态，覆盖任何更早发出的在途读取结果。
 */
export const useStorageStore = defineStore('storage', () => {
  const settings = ref<StorageSettingsResponse | null>(null);
  const settingsLoading = ref(false);
  const settingsSaving = ref(false);
  const settingsTesting = ref(false);
  let settingsPending: Promise<StorageSettingsResponse> | null = null;
  let settingsVersion = 0;
  let settingsRequestSeq = 0;

  const target = ref<StorageTargetResponse | null>(null);
  const targetLoading = ref(false);
  let targetPending: Promise<StorageTargetResponse> | null = null;
  let targetVersion = 0;
  let targetRequestSeq = 0;

  const targetMode = computed<StorageMode | null>(() => target.value?.mode ?? null);

  /** 写入新的上传目标模式，并使更早发出的在途目标请求失效。 */
  function setTargetMode(mode: StorageMode): void {
    targetVersion += 1;
    targetRequestSeq += 1;
    targetPending = null;
    targetLoading.value = false;
    target.value = { mode };
  }

  /**
   * 查询最新存储设置（并发调用共享同一请求）。
   * 成功后同步当前上传目标；失败保留已有状态并抛出错误，供页面重试。
   */
  async function loadSettings(): Promise<StorageSettingsResponse> {
    if (settingsPending) {
      return settingsPending;
    }
    const requestSeq = ++settingsRequestSeq;
    const version = settingsVersion;
    settingsLoading.value = true;
    const request = getStorageSettings(STORAGE_API_OPTIONS)
      .then((result) => {
        if (version === settingsVersion) {
          settingsVersion += 1;
          settings.value = result;
          setTargetMode(result.mode);
          return result;
        }
        // 更晚的更新已生效：返回当前最新设置，避免调用方拿到过期值
        return settings.value ?? result;
      })
      .finally(() => {
        if (requestSeq === settingsRequestSeq) {
          settingsLoading.value = false;
          settingsPending = null;
        }
      });
    settingsPending = request;
    return request;
  }

  /**
   * 读取当前上传目标：
   * - 默认命中内存缓存，不发请求；
   * - `force = true` 强制向服务端重新读取，忽略缓存；
   * - 并发非强制调用共享同一请求。
   * 失败时不覆盖已有目标并抛出错误，同时释放加载状态以便重试。
   */
  async function loadTarget(force = false): Promise<StorageTargetResponse> {
    const cached = target.value;
    if (cached && !force) {
      return cached;
    }
    if (targetPending && !force) {
      return targetPending;
    }
    const requestSeq = ++targetRequestSeq;
    const version = targetVersion;
    targetLoading.value = true;
    const request = getStorageTarget(STORAGE_API_OPTIONS)
      .then((result) => {
        if (requestSeq === targetRequestSeq && version === targetVersion) {
          targetVersion += 1;
          target.value = result;
          return result;
        }
        // 已被更新操作或更新后的设置结果覆盖：返回当前最新目标
        return target.value ?? result;
      })
      .finally(() => {
        if (requestSeq === targetRequestSeq) {
          targetLoading.value = false;
          targetPending = null;
        }
      });
    targetPending = request;
    return request;
  }

  /** 强制刷新当前上传目标（忽略缓存）。 */
  function refreshTarget(): Promise<StorageTargetResponse> {
    return loadTarget(true);
  }

  /**
   * 切换存储模式并保存。
   * 成功后更新设置状态与当前上传目标，各页面可立即读取新值；失败保持原状态并抛出错误。
   */
  async function updateStorageSettings(mode: StorageMode): Promise<StorageSettingsResponse> {
    settingsSaving.value = true;
    try {
      const updated = await requestUpdateStorageSettings(mode, STORAGE_API_OPTIONS);
      settingsVersion += 1;
      settings.value = updated;
      setTargetMode(updated.mode);
      return updated;
    } finally {
      settingsSaving.value = false;
    }
  }

  /** 测试 OSS 连接；只返回结果，不改变当前设置与上传目标状态。 */
  async function testStorageConnection(): Promise<StorageConnectionTestResult> {
    settingsTesting.value = true;
    try {
      return await requestStorageConnectionTest(STORAGE_API_OPTIONS);
    } finally {
      settingsTesting.value = false;
    }
  }

  /** 清空本地状态（退出登录或测试隔离时使用）。 */
  function reset(): void {
    settingsVersion += 1;
    targetVersion += 1;
    settingsRequestSeq += 1;
    targetRequestSeq += 1;
    settings.value = null;
    settingsLoading.value = false;
    settingsSaving.value = false;
    settingsTesting.value = false;
    settingsPending = null;
    target.value = null;
    targetLoading.value = false;
    targetPending = null;
  }

  return {
    settings,
    settingsLoading,
    settingsSaving,
    settingsTesting,
    target,
    targetLoading,
    targetMode,
    loadSettings,
    loadTarget,
    refreshTarget,
    updateStorageSettings,
    testStorageConnection,
    reset,
  };
});
