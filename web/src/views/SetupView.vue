<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, FormInstance, FormRules } from 'element-plus';
import { setupInit } from '../api/auth';
import { getErrorMessage, isApiError } from '../api/http';
import { useSetupStore } from '../stores/setup';
import { useUserStore } from '../stores/user';

interface SetupFormModel {
  username: string;
  password: string;
  confirmPassword: string;
  displayName: string;
}

const router = useRouter();
const setupStore = useSetupStore();
const userStore = useUserStore();

const formRef = ref<FormInstance>();
const submitting = ref(false);
const errorMessage = ref('');

const form = reactive<SetupFormModel>({
  username: '',
  password: '',
  confirmPassword: '',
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
  if (value === undefined || value === null || value === '') {
    callback(new Error('请输入密码'));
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

function validateConfirmPassword(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  if (!value) {
    callback(new Error('请再次输入密码'));
    return;
  }
  if (value !== form.password) {
    callback(new Error('两次输入的密码不一致'));
    return;
  }
  callback();
}

function validateDisplayName(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  const displayName = (value ?? '').trim();
  if (Array.from(displayName).length > 50) {
    callback(new Error('显示名称长度不能超过 50 个字符'));
    return;
  }
  callback();
}

const rules: FormRules<SetupFormModel> = {
  username: [{ required: true, validator: validateUsername, trigger: 'blur' }],
  password: [{ required: true, validator: validatePassword, trigger: 'blur' }],
  confirmPassword: [{ required: true, validator: validateConfirmPassword, trigger: 'blur' }],
  displayName: [{ validator: validateDisplayName, trigger: 'blur' }],
};

async function handleSubmit(): Promise<void> {
  if (submitting.value) {
    return;
  }
  errorMessage.value = '';
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    return;
  }
  submitting.value = true;
  try {
    const user = await setupInit({
      username: form.username.trim(),
      password: form.password,
      displayName: form.displayName.trim() || null,
    });
    userStore.setUser(user);
    setupStore.setInitialized(true);
    ElMessage.success('初始化完成，欢迎使用 arkiv');
    await router.replace('/files');
  } catch (error) {
    if (isApiError(error) && (error.status === 409 || error.code === 'SETUP_ALREADY_DONE')) {
      setupStore.setInitialized(true);
      ElMessage.warning('系统已完成初始化，请直接登录');
      await router.replace('/login');
      return;
    }
    errorMessage.value = getErrorMessage(error, '初始化失败，请稍后重试');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card">
      <div class="auth-brand">
        <h1>arkiv</h1>
        <p>文档资源管理系统 · 首次初始化</p>
      </div>
      <el-alert
        v-if="errorMessage"
        :title="errorMessage"
        type="error"
        show-icon
        :closable="false"
        class="auth-alert"
      />
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        size="large"
        @keyup.enter="handleSubmit"
      >
        <el-form-item label="超级管理员用户名" prop="username">
          <el-input
            v-model="form.username"
            placeholder="3-32 位字母、数字、下划线或连字符"
            autocomplete="username"
            clearable
          />
        </el-form-item>
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            placeholder="6-128 位字符"
            autocomplete="new-password"
          />
        </el-form-item>
        <el-form-item label="确认密码" prop="confirmPassword">
          <el-input
            v-model="form.confirmPassword"
            type="password"
            show-password
            placeholder="请再次输入密码"
            autocomplete="new-password"
          />
        </el-form-item>
        <el-form-item label="显示名称（可选）" prop="displayName">
          <el-input
            v-model="form.displayName"
            placeholder="最多 50 个字符"
            maxlength="50"
            show-word-limit
          />
        </el-form-item>
        <el-button
          type="primary"
          class="auth-submit"
          :loading="submitting"
          native-type="button"
          @click="handleSubmit"
        >
          创建超级管理员并进入系统
        </el-button>
      </el-form>
      <p class="auth-tip">初始化完成后该入口将永久关闭，请妥善保管管理员账号密码。</p>
    </div>
  </div>
</template>

<style scoped>
.auth-page {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: linear-gradient(135deg, #eef4ff 0%, #f7f9fc 55%, #eef7f3 100%);
}

.auth-card {
  width: 100%;
  max-width: 460px;
  padding: 36px 40px 28px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 18px 48px rgba(31, 35, 41, 0.1);
}

.auth-brand {
  margin-bottom: 24px;
  text-align: center;
}

.auth-brand h1 {
  margin: 0;
  font-size: 30px;
  letter-spacing: 1px;
  color: #1f2329;
}

.auth-brand p {
  margin: 8px 0 0;
  color: #606266;
}

.auth-alert {
  margin-bottom: 18px;
}

.auth-submit {
  width: 100%;
  margin-top: 6px;
}

.auth-tip {
  margin: 18px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: #909399;
  text-align: center;
}
</style>
