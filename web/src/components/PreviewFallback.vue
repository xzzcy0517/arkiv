<script setup lang="ts">
import { downloadFile } from '../utils/download';

const props = withDefaults(
  defineProps<{
    fileId: string;
    message: string;
    /** 仅 OSS 预览失败时展示重试入口（本地保持原兜底行为）。 */
    showRetry?: boolean;
    retryLabel?: string;
  }>(),
  {
    showRetry: false,
    retryLabel: '重试',
  },
);

const emit = defineEmits<{
  (event: 'retry'): void;
}>();

function handleRetry(): void {
  emit('retry');
}
</script>

<template>
  <div class="preview-fallback">
    <div class="fallback-icon">!</div>
    <p class="fallback-message">{{ props.message }}</p>
    <div class="fallback-actions">
      <el-button v-if="props.showRetry" class="fallback-retry" @click="handleRetry">
        {{ props.retryLabel }}
      </el-button>
      <el-button type="primary" class="fallback-download" @click="downloadFile(props.fileId)">
        下载源文件
      </el-button>
    </div>
  </div>
</template>

<style scoped>
.preview-fallback {
  display: flex;
  min-height: 260px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px;
  gap: 14px;
  color: #606266;
}

.fallback-icon {
  display: flex;
  width: 52px;
  height: 52px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fdf6ec;
  color: #e6a23c;
  font-size: 26px;
  font-weight: 700;
}

.fallback-message {
  margin: 0;
  font-size: 15px;
  color: #303133;
  text-align: center;
}

.fallback-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
}
</style>
