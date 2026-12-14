<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { ElMessage, FormInstance, FormRules } from 'element-plus';
import { changePassword } from '../api/auth';
import { getErrorMessage, isApiError } from '../api/http';

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

interface PasswordFormModel {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const formRef = ref<FormInstance>();
const submitting = ref(false);
const errorMessage = ref('');
const form = reactive<PasswordFormModel>({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
});

function validateNewPassword(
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

function validateConfirmPassword(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  if (!value) {
    callback(new Error('请再次输入新密码'));
    return;
  }
  if (value !== form.newPassword) {
    callback(new Error('两次输入的新密码不一致'));
    return;
  }
  callback();
}

const rules: FormRules<PasswordFormModel> = {
  oldPassword: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [{ required: true, validator: validateNewPassword, trigger: 'blur' }],
  confirmPassword: [{ required: true, validator: validateConfirmPassword, trigger: 'blur' }],
};

function resetForm(): void {
  form.oldPassword = '';
  form.newPassword = '';
  form.confirmPassword = '';
  errorMessage.value = '';
  formRef.value?.clearValidate();
}

function close(): void {
  if (submitting.value) {
    return;
  }
  emit('update:modelValue', false);
  resetForm();
}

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
    await changePassword({
      oldPassword: form.oldPassword,
      newPassword: form.newPassword,
    });
    ElMessage.success('密码修改成功，其他设备上的登录已失效');
    emit('update:modelValue', false);
    resetForm();
  } catch (error) {
    if (isApiError(error) && error.status === 400) {
      errorMessage.value = error.message === '原密码不正确' ? '原密码不正确' : error.message;
    } else {
      errorMessage.value = getErrorMessage(error, '修改密码失败，请稍后重试');
    }
  } finally {
    submitting.value = false;
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      errorMessage.value = '';
    }
  },
);
</script>

<template>
  <el-dialog
    :model-value="props.modelValue"
    title="修改密码"
    width="440px"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
    @closed="resetForm"
  >
    <el-alert
      v-if="errorMessage"
      :title="errorMessage"
      type="error"
      show-icon
      :closable="false"
      class="dialog-alert"
    />
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="top"
      @keyup.enter="handleSubmit"
    >
      <el-form-item label="原密码" prop="oldPassword">
        <el-input
          v-model="form.oldPassword"
          type="password"
          show-password
          placeholder="请输入原密码"
          autocomplete="current-password"
        />
      </el-form-item>
      <el-form-item label="新密码" prop="newPassword">
        <el-input
          v-model="form.newPassword"
          type="password"
          show-password
          placeholder="6-128 位字符"
          autocomplete="new-password"
        />
      </el-form-item>
      <el-form-item label="确认新密码" prop="confirmPassword">
        <el-input
          v-model="form.confirmPassword"
          type="password"
          show-password
          placeholder="请再次输入新密码"
          autocomplete="new-password"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="close">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit"> 确认修改 </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-alert {
  margin-bottom: 16px;
}
</style>
