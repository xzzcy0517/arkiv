import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { PublicUser } from '../types';
import { isApiError } from '../api/http';
import * as authApi from '../api/auth';

export const useUserStore = defineStore('user', () => {
  const user = ref<PublicUser | null>(null);
  const loading = ref(false);
  /** 是否已尝试恢复/校验过登录态，避免路由守卫重复请求 /auth/me */
  const checked = ref(false);

  const isLoggedIn = computed(() => user.value !== null);
  const isSuperAdmin = computed(() => user.value?.role === 'SUPER_ADMIN');

  function setUser(value: PublicUser | null): void {
    user.value = value;
  }

  function reset(): void {
    user.value = null;
    checked.value = true;
  }

  /** 拉取当前登录用户；401 时清空并抛出 ApiError。 */
  async function fetchMe(): Promise<PublicUser> {
    loading.value = true;
    try {
      const current = await authApi.fetchMe();
      user.value = current;
      checked.value = true;
      return current;
    } catch (error) {
      user.value = null;
      // 401 表示确认未登录；网络等错误保留未校验标记以便后续重试
      checked.value = isApiError(error) && error.status === 401;
      throw error;
    } finally {
      loading.value = false;
    }
  }

  async function login(payload: authApi.LoginPayload): Promise<PublicUser> {
    const current = await authApi.login(payload);
    user.value = current;
    checked.value = true;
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
    checked,
    isLoggedIn,
    isSuperAdmin,
    setUser,
    reset,
    fetchMe,
    login,
    logout,
  };
});
