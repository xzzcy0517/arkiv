import { Router, RouteRecordRaw } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useSetupStore } from '../stores/setup';
import { useUserStore } from '../stores/user';

export const routes: RouteRecordRaw[] = [
  {
    path: '/setup',
    name: 'setup',
    component: () => import('../views/SetupView.vue'),
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
  },
  {
    path: '/',
    component: () => import('../layouts/MainLayout.vue'),
    redirect: '/files',
    children: [
      {
        path: 'files',
        name: 'files',
        component: () => import('../views/FilesView.vue'),
      },
      {
        path: 'files/:id/preview',
        name: 'file-preview',
        component: () => import('../views/PreviewView.vue'),
      },
      {
        path: 'admins',
        name: 'admins',
        component: () => import('../views/AdminsView.vue'),
        meta: { requiresSuperAdmin: true },
      },
      {
        path: 'settings/storage',
        name: 'settings-storage',
        component: () => import('../views/StorageSettingsView.vue'),
        meta: { requiresSuperAdmin: true },
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
  },
];

export function installRouteGuards(router: Router): void {
  router.beforeEach(async (to) => {
    const setupStore = useSetupStore();
    const userStore = useUserStore();

    let initialized: boolean;
    try {
      initialized = await setupStore.ensure();
    } catch {
      ElMessage.error('无法获取系统状态，请检查后端服务是否正常');
      return false;
    }

    // 未初始化：除 /setup 外全部进入初始化页
    if (!initialized) {
      return to.path === '/setup' ? true : { path: '/setup', replace: true };
    }

    // 首次进入需要判断登录态（无缓存时请求 /auth/me；失败不打扰，由后续逻辑决定跳转）
    const ensureUserChecked = async (): Promise<void> => {
      if (userStore.checked) {
        return;
      }
      try {
        await userStore.fetchMe();
      } catch {
        // 401/网络错误均按未登录处理
      }
    };

    if (to.path === '/setup') {
      await ensureUserChecked();
      return userStore.user ? { path: '/files', replace: true } : { path: '/login', replace: true };
    }

    if (to.path === '/login') {
      await ensureUserChecked();
      return userStore.user ? { path: '/files', replace: true } : true;
    }

    // 404 等公开页面匿名可访问
    if (to.name === 'not-found') {
      return true;
    }

    await ensureUserChecked();
    if (!userStore.user) {
      const redirect = to.fullPath && to.fullPath !== '/' ? to.fullPath : undefined;
      return { path: '/login', query: redirect ? { redirect } : undefined, replace: true };
    }

    if (to.meta.requiresSuperAdmin && !userStore.isSuperAdmin) {
      ElMessage.warning('没有权限访问该页面');
      return { path: '/files', replace: true };
    }

    return true;
  });
}
