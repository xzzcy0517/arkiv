<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import ChangePasswordDialog from '../components/ChangePasswordDialog.vue';
import UploadPanel from '../components/UploadPanel.vue';
import { useUserStore } from '../stores/user';

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();

const passwordDialogVisible = ref(false);

const activeMenu = computed(() => {
  if (route.path.startsWith('/admins')) {
    return '/admins';
  }
  if (route.path.startsWith('/settings')) {
    return '/settings/storage';
  }
  return '/files';
});

const displayName = computed(() => {
  const user = userStore.user;
  if (!user) return '';
  return user.displayName?.trim() ? user.displayName : user.username;
});

const roleLabel = computed(() => (userStore.isSuperAdmin ? '超级管理员' : '子管理员'));

async function handleLogout(): Promise<void> {
  await userStore.logout();
  ElMessage.success('已退出登录');
  await router.replace('/login');
}

function handleCommand(command: string | number | object): void {
  if (command === 'change-password') {
    passwordDialogVisible.value = true;
    return;
  }
  if (command === 'logout') {
    void handleLogout();
  }
}
</script>

<template>
  <div class="main-layout">
    <header class="app-header">
      <div class="header-left">
        <span class="brand">arkiv</span>
        <span class="brand-sub">文档资源管理系统</span>
        <el-menu
          :default-active="activeMenu"
          mode="horizontal"
          :ellipsis="false"
          router
          class="header-menu"
        >
          <el-menu-item index="/files">文件管理</el-menu-item>
          <el-menu-item v-if="userStore.isSuperAdmin" index="/admins">管理员管理</el-menu-item>
          <el-menu-item v-if="userStore.isSuperAdmin" index="/settings/storage"
            >系统设置</el-menu-item
          >
        </el-menu>
      </div>
      <div class="header-right">
        <UploadPanel />
        <el-tag size="small" type="info" effect="plain">{{ roleLabel }}</el-tag>
        <span class="user-name">{{ displayName }}</span>
        <el-dropdown trigger="click" @command="handleCommand">
          <span class="user-dropdown-trigger">
            账号操作
            <span class="caret">▾</span>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="change-password">修改密码</el-dropdown-item>
              <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>
    <main class="main-content">
      <router-view />
    </main>
    <ChangePasswordDialog v-model="passwordDialogVisible" />
  </div>
</template>

<style scoped>
.main-layout {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  background: #f5f7fa;
}

.app-header {
  display: flex;
  height: 58px;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  border-bottom: 1px solid #ebeef5;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(31, 35, 41, 0.04);
}

.header-left {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
}

.brand {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #409eff;
}

.brand-sub {
  padding-right: 12px;
  border-right: 1px solid #ebeef5;
  color: #606266;
  white-space: nowrap;
}

.header-menu {
  height: 57px;
  border-bottom: none;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  color: #303133;
  white-space: nowrap;
}

.user-name {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-dropdown-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #409eff;
  cursor: pointer;
  outline: none;
}

.caret {
  font-size: 12px;
}

.main-content {
  flex: 1;
  min-height: 0;
  padding: 20px 24px;
}
</style>
