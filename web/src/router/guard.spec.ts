import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, Router } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import type { PublicUser } from '../types';

const mocks = vi.hoisted(() => ({
  fetchSetupStatus: vi.fn(),
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  setupInit: vi.fn(),
  changePassword: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../api/auth', () => ({
  fetchSetupStatus: () => mocks.fetchSetupStatus(),
  fetchMe: () => mocks.fetchMe(),
  login: () => mocks.login(),
  logout: () => mocks.logout(),
  setupInit: () => mocks.setupInit(),
  changePassword: () => mocks.changePassword(),
}));

vi.mock('element-plus', () => ({
  ElMessage: {
    warning: (message: unknown) => mocks.warning(message),
    error: (message: unknown) => mocks.error(message),
  },
  ElMessageBox: {},
}));

import { installRouteGuards, routes } from './guards';

const superAdmin: PublicUser = {
  id: '1',
  username: 'admin',
  displayName: '超级管理员',
  role: 'SUPER_ADMIN',
};
const subAdmin: PublicUser = {
  id: '2',
  username: 'sub',
  displayName: null,
  role: 'SUB_ADMIN',
};

async function createGuardRouter(): Promise<Router> {
  setActivePinia(createPinia());
  const router = createRouter({ history: createMemoryHistory(), routes });
  installRouteGuards(router);
  await router.push('/');
  return router;
}

describe('路由守卫', () => {
  beforeEach(() => {
    mocks.fetchSetupStatus.mockReset();
    mocks.fetchMe.mockReset();
    mocks.warning.mockReset();
    mocks.error.mockReset();
  });

  it('未初始化时非 /setup 全部重定向到初始化页，且缓存状态只请求一次', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: false });
    const router = await createGuardRouter();
    // 初始 '/' 重定向到 /files 后被守卫导向 /setup
    expect(router.currentRoute.value.path).toBe('/setup');

    await router.push('/login');
    expect(router.currentRoute.value.path).toBe('/setup');
    await router.push('/files');
    expect(router.currentRoute.value.path).toBe('/setup');
    await router.push('/anything');
    expect(router.currentRoute.value.path).toBe('/setup');
    expect(mocks.fetchSetupStatus).toHaveBeenCalledTimes(1);
    expect(mocks.fetchMe).not.toHaveBeenCalled();
  });

  it('已初始化未登录：业务路由带 redirect 跳登录，/setup 跳登录，/login 可访问', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockRejectedValue(new ApiError('UNAUTHENTICATED', '请先登录', 401));
    const router = await createGuardRouter();
    expect(router.currentRoute.value.path).toBe('/login');
    expect(router.currentRoute.value.query.redirect).toBe('/files');

    await router.push('/files/12/preview?from=list');
    expect(router.currentRoute.value.path).toBe('/login');
    expect(router.currentRoute.value.query.redirect).toBe('/files/12/preview?from=list');

    await router.push('/setup');
    expect(router.currentRoute.value.path).toBe('/login');
    expect(mocks.fetchMe).toHaveBeenCalledTimes(1);
  });

  it('已登录：访问 /login 与 /setup 重定向 /files；业务路由放行', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockResolvedValue(superAdmin);
    const router = await createGuardRouter();
    expect(router.currentRoute.value.path).toBe('/files');

    await router.push('/login');
    expect(router.currentRoute.value.path).toBe('/files');
    await router.push('/setup');
    expect(router.currentRoute.value.path).toBe('/files');
    await router.push('/files/3/preview');
    expect(router.currentRoute.value.path).toBe('/files/3/preview');
    await router.push('/admins');
    expect(router.currentRoute.value.path).toBe('/admins');
    expect(mocks.fetchMe).toHaveBeenCalledTimes(1);
  });

  it('子管理员访问 /admins 被重定向到 /files 并提示无权限', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockResolvedValue(subAdmin);
    const router = await createGuardRouter();
    expect(router.currentRoute.value.path).toBe('/files');
    await router.push('/admins');
    expect(router.currentRoute.value.path).toBe('/files');
    expect(mocks.warning).toHaveBeenCalledWith('没有权限访问该页面');
  });

  it('超级管理员可进入系统设置路由', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockResolvedValue(superAdmin);
    const router = await createGuardRouter();
    await router.push('/settings/storage');
    expect(router.currentRoute.value.path).toBe('/settings/storage');
    expect(router.currentRoute.value.name).toBe('settings-storage');
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('子管理员访问 /settings/storage 被重定向到 /files 并提示无权限', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockResolvedValue(subAdmin);
    const router = await createGuardRouter();
    expect(router.currentRoute.value.path).toBe('/files');
    await router.push('/settings/storage');
    expect(router.currentRoute.value.path).toBe('/files');
    expect(mocks.warning).toHaveBeenCalledWith('没有权限访问该页面');
  });

  it('未登录访问 /settings/storage 跳转登录页并携带 redirect', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockRejectedValue(new ApiError('UNAUTHENTICATED', '请先登录', 401));
    const router = await createGuardRouter();
    await router.push('/settings/storage');
    expect(router.currentRoute.value.path).toBe('/login');
    expect(router.currentRoute.value.query.redirect).toBe('/settings/storage');
  });

  it('未登录访问未知路径显示 404 页面', async () => {
    mocks.fetchSetupStatus.mockResolvedValue({ initialized: true });
    mocks.fetchMe.mockRejectedValue(new ApiError('UNAUTHENTICATED', '请先登录', 401));
    const router = await createGuardRouter();
    await router.push('/not-exists');
    expect(router.currentRoute.value.name).toBe('not-found');
  });

  it('初始化状态接口失败时提示错误并阻止导航', async () => {
    mocks.fetchSetupStatus.mockRejectedValue(new Error('network'));
    setActivePinia(createPinia());
    const router = createRouter({ history: createMemoryHistory(), routes });
    installRouteGuards(router);
    await router.push('/files');
    expect(mocks.error).toHaveBeenCalledWith('无法获取系统状态，请检查后端服务是否正常');
    expect(router.currentRoute.value.path).toBe('/');
  });
});
