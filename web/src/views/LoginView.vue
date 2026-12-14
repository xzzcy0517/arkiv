<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, FormInstance, FormRules } from 'element-plus';
import { getErrorMessage, isApiError } from '../api/http';
import { useUserStore } from '../stores/user';
import { resolveSafeRedirect } from '../utils/navigation';

interface LoginFormModel {
  username: string;
  password: string;
}

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();

const formRef = ref<FormInstance>();
const submitting = ref(false);
const errorMessage = ref('');

const form = reactive<LoginFormModel>({
  username: '',
  password: '',
});

const rules: FormRules<LoginFormModel> = {
  username: [
    {
      required: true,
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        if (!(value ?? '').trim()) {
          callback(new Error('请输入用户名'));
          return;
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
  password: [
    {
      required: true,
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        if (!value) {
          callback(new Error('请输入密码'));
          return;
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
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
    await userStore.login({
      username: form.username.trim(),
      password: form.password,
    });
    ElMessage.success('登录成功');
    await router.replace(resolveSafeRedirect(route.query.redirect));
  } catch (error) {
    if (isApiError(error) && (error.status === 401 || error.code === 'INVALID_CREDENTIALS')) {
      errorMessage.value = '用户名或密码错误';
    } else {
      errorMessage.value = getErrorMessage(error, '登录失败，请稍后重试');
    }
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
        <p>文档资源管理系统</p>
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
        <el-form-item label="用户名" prop="username">
          <el-input
            v-model="form.username"
            placeholder="请输入用户名"
            autocomplete="username"
            clearable
          />
        </el-form-item>
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            placeholder="请输入密码"
            autocomplete="current-password"
          />
        </el-form-item>
        <el-button
          type="primary"
          class="auth-submit"
          :loading="submitting"
          native-type="button"
          @click="handleSubmit"
        >
          登录
        </el-button>
      </el-form>
      <p class="auth-tip">请使用管理员账号登录；忘记密码请联系超级管理员重置。</p>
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
  max-width: 420px;
  padding: 36px 40px 28px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 18px 48px rgba(31, 35, 41, 0.1);
}

.auth-brand {
  margin-bottom: 26px;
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
