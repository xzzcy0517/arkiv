<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, FormInstance, FormRules } from 'element-plus';
import {
  createAdmin,
  deleteAdmin,
  listAdmins,
  resetAdminPassword,
  updateAdminStatus,
} from '../api/admins';
import { getErrorMessage } from '../api/http';
import type { AdminUserItem } from '../types';
import { confirmAction } from '../utils/confirm';
import { formatDateTime } from '../utils/date';

const items = ref<AdminUserItem[]>([]);
const loading = ref(false);
const loadError = ref('');

async function loadAdmins(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await listAdmins();
    items.value = result.items;
  } catch (error) {
    loadError.value = getErrorMessage(error, '加载管理员列表失败');
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void loadAdmins();
});

// ===== 创建 =====
interface CreateFormModel {
  username: string;
  password: string;
  displayName: string;
}

const createVisible = ref(false);
const createSubmitting = ref(false);
const createError = ref('');
const createFormRef = ref<FormInstance>();
const createForm = reactive<CreateFormModel>({
  username: '',
  password: '',
  displayName: '',
});

function validateUsername(_rule: unknown, value: string, callback: (error?: Error) => void): void {
  const username = (value ?? '').trim();
  if (!username) {
    callback(new Error('请输入用户名'));
    return;
  }
  if (username.length < 3 || username.length > 32) {
    callback(new Error('用户名长度必须为 3-32 个字符'));
    return;
  }
  if (!/^[A-Za-z0-9_-]+$/.test(username)) {
    callback(new Error('用户名只能包含字母、数字、下划线和连字符'));
    return;
  }
  callback();
}

function validatePassword(_rule: unknown, value: string, callback: (error?: Error) => void): void {
  if (!value) {
    callback(new Error('请输入初始密码'));
    return;
  }
  const length = Array.from(value).length;
  if (length < 6 || length > 128) {
    callback(new Error('密码长度必须为 6-128 个字符'));
    return;
  }
  if (value.trim().length === 0) {
    callback(new Error('密码不能全部为空白字符'));
    return;
  }
  callback();
}

const createRules: FormRules<CreateFormModel> = {
  username: [{ required: true, validator: validateUsername, trigger: 'blur' }],
  password: [{ required: true, validator: validatePassword, trigger: 'blur' }],
  displayName: [{ max: 50, message: '显示名称长度不能超过 50 个字符', trigger: 'blur' }],
};

function openCreateDialog(): void {
  createForm.username = '';
  createForm.password = '';
  createForm.displayName = '';
  createError.value = '';
  createVisible.value = true;
}

async function submitCreate(): Promise<void> {
  if (createSubmitting.value) {
    return;
  }
  createError.value = '';
  const valid = await createFormRef.value?.validate().catch(() => false);
  if (!valid) {
    return;
  }
  createSubmitting.value = true;
  try {
    await createAdmin({
      username: createForm.username.trim(),
      password: createForm.password,
      displayName: createForm.displayName.trim() || null,
    });
    ElMessage.success('子管理员创建成功');
    createVisible.value = false;
    await loadAdmins();
  } catch (error) {
    createError.value = getErrorMessage(error, '创建失败，请稍后重试');
  } finally {
    createSubmitting.value = false;
  }
}

// ===== 启用/停用 =====
const statusUpdatingId = ref<string | null>(null);

async function toggleStatus(item: AdminUserItem): Promise<void> {
  const nextStatus = item.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
  const action = nextStatus === 'DISABLED' ? '停用' : '启用';
  const message =
    nextStatus === 'DISABLED'
      ? `确定停用管理员「${item.username}」吗？停用后该账号将无法登录，已登录的会话将立即失效。`
      : `确定启用管理员「${item.username}」吗？启用后该账号可恢复登录。`;
  const confirmed = await confirmAction(message, {
    title: `${action}账号`,
    confirmButtonText: action,
    type: nextStatus === 'DISABLED' ? 'warning' : 'info',
  });
  if (!confirmed) {
    return;
  }
  statusUpdatingId.value = item.id;
  try {
    await updateAdminStatus(item.id, nextStatus);
    ElMessage.success(`已${action}管理员「${item.username}」`);
    await loadAdmins();
  } catch {
    // 全局拦截器已提示错误
  } finally {
    statusUpdatingId.value = null;
  }
}

// ===== 重置密码 =====
const resetVisible = ref(false);
const resetSubmitting = ref(false);
const resetError = ref('');
const resetTarget = ref<AdminUserItem | null>(null);
const resetFormRef = ref<FormInstance>();
const resetForm = reactive({ password: '', confirmPassword: '' });

function validateResetPassword(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  if (!value) {
    callback(new Error('请输入新密码'));
    return;
  }
  const length = Array.from(value).length;
  if (length < 6 || length > 128) {
    callback(new Error('新密码长度必须为 6-128 个字符'));
    return;
  }
  if (value.trim().length === 0) {
    callback(new Error('新密码不能全部为空白字符'));
    return;
  }
  callback();
}

function validateResetConfirm(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  if (!value) {
    callback(new Error('请再次输入新密码'));
    return;
  }
  if (value !== resetForm.password) {
    callback(new Error('两次输入的新密码不一致'));
    return;
  }
  callback();
}

const resetRules: FormRules<{ password: string; confirmPassword: string }> = {
  password: [{ required: true, validator: validateResetPassword, trigger: 'blur' }],
  confirmPassword: [{ required: true, validator: validateResetConfirm, trigger: 'blur' }],
};

function openResetDialog(item: AdminUserItem): void {
  resetTarget.value = item;
  resetForm.password = '';
  resetForm.confirmPassword = '';
  resetError.value = '';
  resetVisible.value = true;
}

async function submitReset(): Promise<void> {
  const target = resetTarget.value;
  if (!target || resetSubmitting.value) {
    return;
  }
  resetError.value = '';
  const valid = await resetFormRef.value?.validate().catch(() => false);
  if (!valid) {
    return;
  }
  resetSubmitting.value = true;
  try {
    await resetAdminPassword(target.id, resetForm.password);
    ElMessage.success(`已重置管理员「${target.username}」的密码，其历史会话已失效`);
    resetVisible.value = false;
  } catch (error) {
    resetError.value = getErrorMessage(error, '重置密码失败，请稍后重试');
  } finally {
    resetSubmitting.value = false;
  }
}

// ===== 删除 =====
const deletingId = ref<string | null>(null);

async function handleDelete(item: AdminUserItem): Promise<void> {
  const confirmed = await confirmAction(
    `确定删除管理员账号「${item.username}」吗？\n删除后账号不可恢复，其上传过的文件仍会保留并显示原用户名。`,
    {
      title: '删除账号',
      confirmButtonText: '删除',
      type: 'warning',
    },
  );
  if (!confirmed) {
    return;
  }
  deletingId.value = item.id;
  try {
    await deleteAdmin(item.id);
    ElMessage.success(`已删除管理员「${item.username}」`);
    await loadAdmins();
  } catch {
    // 全局拦截器已提示错误
  } finally {
    deletingId.value = null;
  }
}
</script>

<template>
  <div class="admins-page">
    <div class="page-toolbar">
      <div>
        <h2 class="page-title">子管理员管理</h2>
        <p class="page-desc">超级管理员可创建、启用/停用、重置密码或删除子管理员账号。</p>
      </div>
      <el-button type="primary" @click="openCreateDialog">创建子管理员</el-button>
    </div>

    <el-card shadow="never" class="table-card">
      <el-alert
        v-if="loadError"
        :title="loadError"
        type="error"
        show-icon
        :closable="false"
        class="table-alert"
      >
        <template #default>
          <el-button size="small" @click="loadAdmins">重新加载</el-button>
        </template>
      </el-alert>
      <el-table v-loading="loading" :data="items" stripe style="width: 100%">
        <template #empty>
          <el-empty description="暂无子管理员账号" />
        </template>
        <el-table-column prop="username" label="用户名" min-width="150" show-overflow-tooltip />
        <el-table-column label="显示名称" min-width="150" show-overflow-tooltip>
          <template #default="{ row }: { row: AdminUserItem }">
            {{ row.displayName || '—' }}
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }: { row: AdminUserItem }">
            <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'" size="small">
              {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="190">
          <template #default="{ row }: { row: AdminUserItem }">
            {{ formatDateTime(row.createdAt) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="270" fixed="right">
          <template #default="{ row }: { row: AdminUserItem }">
            <el-button
              link
              type="primary"
              :loading="statusUpdatingId === row.id"
              @click="toggleStatus(row)"
            >
              {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
            </el-button>
            <el-button link type="primary" @click="openResetDialog(row)">重置密码</el-button>
            <el-button
              link
              type="danger"
              :loading="deletingId === row.id"
              @click="handleDelete(row)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog
      v-model="createVisible"
      title="创建子管理员"
      width="460px"
      :close-on-click-modal="false"
      :close-on-press-escape="!createSubmitting"
    >
      <el-alert
        v-if="createError"
        :title="createError"
        type="error"
        show-icon
        :closable="false"
        class="dialog-alert"
      />
      <el-form
        ref="createFormRef"
        :model="createForm"
        :rules="createRules"
        label-position="top"
        @keyup.enter="submitCreate"
      >
        <el-form-item label="用户名" prop="username">
          <el-input
            v-model="createForm.username"
            placeholder="3-32 位字母、数字、下划线或连字符"
            clearable
          />
        </el-form-item>
        <el-form-item label="初始密码" prop="password">
          <el-input
            v-model="createForm.password"
            type="password"
            show-password
            placeholder="6-128 位字符"
            autocomplete="new-password"
          />
        </el-form-item>
        <el-form-item label="显示名称（可选）" prop="displayName">
          <el-input
            v-model="createForm.displayName"
            placeholder="最多 50 个字符"
            maxlength="50"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="createSubmitting" @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="resetVisible"
      :title="`重置密码${resetTarget ? ` · ${resetTarget.username}` : ''}`"
      width="440px"
      :close-on-click-modal="false"
      :close-on-press-escape="!resetSubmitting"
    >
      <el-alert
        v-if="resetError"
        :title="resetError"
        type="error"
        show-icon
        :closable="false"
        class="dialog-alert"
      />
      <p class="dialog-tip">重置后该管理员的所有登录会话将立即失效，需要使用新密码重新登录。</p>
      <el-form
        ref="resetFormRef"
        :model="resetForm"
        :rules="resetRules"
        label-position="top"
        @keyup.enter="submitReset"
      >
        <el-form-item label="新密码" prop="password">
          <el-input
            v-model="resetForm.password"
            type="password"
            show-password
            placeholder="6-128 位字符"
            autocomplete="new-password"
          />
        </el-form-item>
        <el-form-item label="确认新密码" prop="confirmPassword">
          <el-input
            v-model="resetForm.confirmPassword"
            type="password"
            show-password
            placeholder="请再次输入新密码"
            autocomplete="new-password"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="resetSubmitting" @click="resetVisible = false">取消</el-button>
        <el-button type="primary" :loading="resetSubmitting" @click="submitReset">
          确认重置
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 16px;
  gap: 16px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  color: #1f2329;
}

.page-desc {
  margin: 6px 0 0;
  color: #909399;
}

.table-card {
  border-radius: 8px;
}

.table-alert {
  margin-bottom: 16px;
}

.dialog-alert {
  margin-bottom: 16px;
}

.dialog-tip {
  margin: 0 0 16px;
  color: #606266;
  font-size: 13px;
}
</style>
