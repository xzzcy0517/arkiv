<script setup lang="ts">
import { downloadFile } from '../utils/download';

const props = defineProps<{
  fileId: string;
  message: string;
}>();
</script>

<template>
  <div class="preview-fallback">
    <div class="fallback-icon">!</div>
    <p class="fallback-message">{{ props.message }}</p>
    <el-button type="primary" @click="downloadFile(props.fileId)">下载源文件</el-button>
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
</style>
