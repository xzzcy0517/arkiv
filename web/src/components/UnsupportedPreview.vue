<script setup lang="ts">
import type { FileItem } from '../types';
import { downloadFile } from '../utils/download';
import { FILE_CATEGORY_BADGES, formatFileSize, getCategoryLabel } from '../utils/file';

const props = defineProps<{ file: FileItem }>();
</script>

<template>
  <div class="unsupported-preview">
    <span class="type-badge" :class="`type-${props.file.category.toLowerCase()}`">
      {{ FILE_CATEGORY_BADGES[props.file.category] }}
    </span>
    <h3 class="unsupported-title">{{ props.file.originalName }}</h3>
    <p class="unsupported-meta">
      {{ getCategoryLabel(props.file.category) }} · {{ formatFileSize(props.file.size) }}
    </p>
    <p class="unsupported-tip">该文件类型暂不支持在线预览，请下载源文件后在本地软件中查看。</p>
    <el-button type="primary" @click="downloadFile(props.file.id)">下载源文件</el-button>
  </div>
</template>

<style scoped>
.unsupported-preview {
  display: flex;
  min-height: 320px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px;
  gap: 10px;
  text-align: center;
}

.type-badge {
  display: inline-flex;
  min-width: 52px;
  height: 36px;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
  border-radius: 6px;
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  background: #909399;
}

.type-pdf {
  background: #e5484d;
}

.type-word {
  background: #2b6cb0;
}

.type-excel {
  background: #2f855a;
}

.type-ppt {
  background: #dd6b20;
}

.type-image {
  background: #805ad5;
}

.type-video {
  background: #d53f8c;
}

.type-audio {
  background: #0f766e;
}

.type-other {
  background: #718096;
}

.unsupported-title {
  margin: 6px 0 0;
  max-width: 100%;
  color: #303133;
  font-size: 17px;
  word-break: break-all;
}

.unsupported-meta {
  margin: 0;
  color: #909399;
  font-size: 13px;
}

.unsupported-tip {
  margin: 10px 0 14px;
  color: #606266;
}
</style>
