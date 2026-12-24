// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MainLayout from './MainLayout.vue';
import { useUserStore } from '../stores/user';
import type { PublicUser } from '../types';

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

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

const stubs = {
  ElMenu: {
    name: 'ElMenu',
    props: ['defaultActive', 'mode', 'ellipsis', 'router'],
    template: '<nav class="menu" :data-active="defaultActive"><slot /></nav>',
  },
  ElMenuItem: {
    name: 'ElMenuItem',
    props: ['index'],
    template: '<a class="menu-item" :data-index="index"><slot /></a>',
  },
  ElTag: {
    name: 'ElTag',
    template: '<span class="role-tag"><slot /></span>',
  },
  ElDropdown: {
    name: 'ElDropdown',
    template: '<div class="dropdown"><slot /><slot name="dropdown" /></div>',
  },
  ElDropdownMenu: {
    name: 'ElDropdownMenu',
    template: '<div><slot /></div>',
  },
  ElDropdownItem: {
    name: 'ElDropdownItem',
    props: ['command', 'divided'],
    template: '<button><slot /></button>',
  },
  UploadPanel: { name: 'UploadPanel', template: '<div class="upload-panel-stub" />' },
  ChangePasswordDialog: {
    name: 'ChangePasswordDialog',
    props: ['modelValue'],
    template: '<div class="change-password-dialog-stub" />',
  },
};

async function mountLayout(
  path: string,
  user: PublicUser,
): Promise<{ wrapper: ReturnType<typeof mount>; router: ReturnType<typeof createRouter> }> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useUserStore(pinia).setUser(user);

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/files' },
      { path: '/files', name: 'files', component: { template: '<div>files</div>' } },
      {
        path: '/files/:id/preview',
        name: 'file-preview',
        component: { template: '<div>preview</div>' },
      },
      { path: '/admins', name: 'admins', component: { template: '<div>admins</div>' } },
      {
        path: '/settings/storage',
        name: 'settings-storage',
        component: { template: '<div>settings</div>' },
      },
    ],
  });
  await router.push(path);
  await router.isReady();

  const wrapper = mount(MainLayout, {
    global: {
      plugins: [pinia, router],
      stubs,
    },
  });
  return { wrapper, router };
}

function menuIndexes(wrapper: ReturnType<typeof mount>): (string | undefined)[] {
  return wrapper.findAll('.menu-item').map((item) => item.attributes('data-index'));
}

describe('主布局导航菜单', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('超级管理员可见文件管理、管理员管理与系统设置入口', async () => {
    const { wrapper } = await mountLayout('/files', superAdmin);
    expect(menuIndexes(wrapper)).toEqual(['/files', '/admins', '/settings/storage']);
    expect(wrapper.text()).toContain('文件管理');
    expect(wrapper.text()).toContain('管理员管理');
    expect(wrapper.text()).toContain('系统设置');
  });

  it('子管理员不显示管理员管理与系统设置入口', async () => {
    const { wrapper } = await mountLayout('/files', subAdmin);
    expect(menuIndexes(wrapper)).toEqual(['/files']);
    expect(wrapper.text()).toContain('文件管理');
    expect(wrapper.text()).not.toContain('管理员管理');
    expect(wrapper.text()).not.toContain('系统设置');
  });

  it('按当前路由高亮对应菜单项', async () => {
    const settings = await mountLayout('/settings/storage', superAdmin);
    expect(settings.wrapper.find('.menu').attributes('data-active')).toBe('/settings/storage');

    const admins = await mountLayout('/admins', superAdmin);
    expect(admins.wrapper.find('.menu').attributes('data-active')).toBe('/admins');

    const preview = await mountLayout('/files/12/preview', superAdmin);
    expect(preview.wrapper.find('.menu').attributes('data-active')).toBe('/files');
  });
});
