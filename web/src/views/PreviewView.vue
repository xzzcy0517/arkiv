<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { deleteFile, getFile } from '../api/files';
import { getErrorMessage, isApiError } from '../api/http';
import ImagePreview from '../components/ImagePreview.vue';
import MediaPreview from '../components/MediaPreview.vue';
import PdfPreview from '../components/PdfPreview.vue';
import UnsupportedPreview from '../components/UnsupportedPreview.vue';
import type { FileItem } from '../types';
import { confirmDeleteFile } from '../utils/confirm';
import { formatDateTime } from '../utils/date';
import { downloadFile } from '../utils/download';
import { formatFileSize, getCategoryLabel, getStorageLabel } from '../utils/file';

const route = useRoute();
const router = useRouter();

const file = ref<FileItem | null>(null);
const loading = ref(true);
const errorMessage = ref('');
const deleting = ref(false);
let loadSeq = 0;

const fileId = computed(() => String(route.params.id ?? ''));

async function loadFile(): Promise<void> {
  const seq = ++loadSeq;
  loading.value = true;
  errorMessage.value = '';
  try {
    const result = await getFile(fileId.value);
    if (seq !== loadSeq) {
      return;
    }
    file.value = result;
  } catch (error) {
    if (seq !== loadSeq) {
      return;
    }
    file.value = null;
    if (isApiError(error) && error.status === 404) {
      errorMessage.value = '文件不存在或已被删除';
    } else {
      errorMessage.value = getErrorMessage(error, '加载文件信息失败，请稍后重试');
    }
  } finally {
    if (seq === loadSeq) {
      loading.value = false;
    }
  }
}

function goBackToList(): void {
  const state = window.history.state as { back?: string | null } | null;
  const back = typeof state?.back === 'string' ? state.back : '';
  if (back.startsWith('/files')) {
    router.back();
  } else {
    void router.push('/files');
  }
}

function handleDownload(): void {
  if (file.value) {
    void downloadFile(file.value.id);
  }
}

async function handleDelete(): Promise<void> {
  const target = file.value;
  if (!target || deleting.value) {
    return;
  }
  const confirmed = await confirmDeleteFile(target.originalName);
  if (!confirmed) {
    return;
  }
  deleting.value = true;
  try {
    await deleteFile(target.id);
    ElMessage.success('文件已删除');
    goBackToList();
  } catch {
    // 全局拦截器已提示错误
  } finally {
    deleting.value = false;
  }
}

watch(
  () => route.params.id,
  () => {
    if (route.name === 'file-preview') {
      void loadFile();
    }
  },
);

onMounted(() => {
  void loadFile();
});
</script>

<template>
  <div class="preview-page">
    <div v-if="loading" class="preview-state-card">
      <el-skeleton :rows="4" animated />
    </div>

    <div v-else-if="errorMessage || !file" class="preview-state-card">
      <el-result icon="warning" title="无法打开预览" :sub-title="errorMessage">
        <template #extra>
          <el-button type="primary" @click="goBackToList">返回文件列表</el-button>
        </template>
      </el-result>
    </div>

    <template v-else>
      <div class="preview-header-card">
        <div class="preview-header-main">
          <div class="preview-title-row">
            <el-button link type="primary" class="back-button" @click="goBackToList">
              ← 返回文件列表
            </el-button>
            <el-tag size="small" effect="plain">{{ getCategoryLabel(file.category) }}</el-tag>
          </div>
          <h2 class="preview-file-name" :title="file.originalName">{{ file.originalName }}</h2>
          <div class="preview-meta">
            <span class="preview-size">大小：{{ formatFileSize(file.size) }}</span>
            <span class="preview-uploader">上传人：{{ file.uploaderUsername }}</span>
            <span class="preview-uploaded-at">上传时间：{{ formatDateTime(file.uploadedAt) }}</span>
            <span class="preview-category">类型：{{ getCategoryLabel(file.category) }}</span>
            <span class="preview-storage">存储位置：{{ getStorageLabel(file.storageType) }}</span>
          </div>
        </div>
        <div class="preview-actions">
          <el-button type="primary" @click="handleDownload">下载源文件</el-button>
          <el-button type="danger" plain :loading="deleting" @click="handleDelete">
            删除
          </el-button>
        </div>
      </div>

      <el-card shadow="never" class="preview-content-card">
        <PdfPreview v-if="file.category === 'PDF'" :file="file" />
        <ImagePreview v-else-if="file.category === 'IMAGE'" :file="file" />
        <MediaPreview
          v-else-if="file.category === 'VIDEO' || file.category === 'AUDIO'"
          :file="file"
        />
        <UnsupportedPreview v-else :file="file" />
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.preview-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preview-state-card {
  padding: 32px;
  border-radius: 8px;
  background: #ffffff;
}

.preview-header-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 18px 22px;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  background: #ffffff;
  gap: 20px;
}

.preview-header-main {
  min-width: 0;
  flex: 1;
}

.preview-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.back-button {
  padding: 0;
}

.preview-file-name {
  margin: 8px 0 6px;
  overflow: hidden;
  color: #1f2329;
  font-size: 19px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-meta {
  display: flex;
  flex-wrap: wrap;
  color: #909399;
  font-size: 13px;
  gap: 18px;
}

.preview-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 10px;
}

.preview-content-card {
  border-radius: 8px;
}

.preview-content-card :deep(.el-card__body) {
  padding: 0;
}
</style>
