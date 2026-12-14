import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { PublicUser } from '../types';
import * as authApi from '../api/auth';

export const useUserStore = defineStore('user', () => {
  const user = ref<PublicUser | null>(null);
  const loading = ref(false);

  const isLoggedIn = computed(() => user.value !== null);
  const isSuperAdmin = computed(() => user.value?.role === 'SUPER_ADMIN');

  function setUser(value: PublicUser | null): void {
    user.value = value;
  }

  function reset(): void {
    user.value = null;
  }

  /** 拉取当前登录用户；401 时清空并抛出 ApiError。 */
  async function fetchMe(): Promise<PublicUser> {
    loading.value = true;
    try {
      const current = await authApi.fetchMe();
      user.value = current;
      return current;
    } catch (error) {
      user.value = null;
      throw error;
    } finally {
      loading.value = false;
    }
  }

  async function login(payload: authApi.LoginPayload): Promise<PublicUser> {
    const current = await authApi.login(payload);
    user.value = current;
    return current;
  }

  /** 退出登录：无论接口是否成功都清理本地状态。 */
  async function logout(): Promise<void> {
    try {
      await authApi.logout();
    } catch {
      // 退出接口失败不阻塞本地清理
    } finally {
      reset();
    }
  }

  return {
    user,
    loading,
    isLoggedIn,
    isSuperAdmin,
    setUser,
    reset,
    fetchMe,
    login,
    logout,
  };
});
