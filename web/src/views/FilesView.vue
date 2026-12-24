<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter, LocationQueryRaw } from 'vue-router';
import { ElMessage } from 'element-plus';
import { deleteFile, listFiles } from '../api/files';
import { getErrorMessage } from '../api/http';
import { useConfigStore } from '../stores/config';
import { useUploadStore } from '../stores/upload';
import type { FileCategory, FileItem, StorageType } from '../types';
import UploadDropZone from '../components/UploadDropZone.vue';
import { confirmDeleteFile } from '../utils/confirm';
import { downloadFile } from '../utils/download';
import { formatDateTime } from '../utils/date';
import {
  FILE_CATEGORY_BADGES,
  FILE_CATEGORY_OPTIONS,
  FILE_STORAGE_OPTIONS,
  formatFileSize,
  getCategoryLabel,
  getStorageLabel,
} from '../utils/file';

const router = useRouter();
const configStore = useConfigStore();
const uploadStore = useUploadStore();

const items = ref<FileItem[]>([]);
const loading = ref(false);
const loadError = ref('');
const hasMore = ref(false);
const nextCursor = ref<string | null>(null);
const cursorStack = ref<string[]>(['']);
const keywordInput = ref('');
const keyword = ref('');
const category = ref<FileCategory | ''>('');
const storageType = ref<StorageType | ''>('');
const deletingId = ref<string | null>(null);

let requestSeq = 0;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

const currentPage = computed(() => cursorStack.value.length);
const hasActiveFilter = computed(
  () => keyword.value.trim().length > 0 || category.value !== '' || storageType.value !== '',
);
const pageSize = computed(() => configStore.config?.pageSize ?? 20);

function currentCursor(): string {
  return cursorStack.value[cursorStack.value.length - 1] ?? '';
}

function buildQuery(): LocationQueryRaw {
  const query: Record<string, string> = {};
  if (keyword.value.trim()) {
    query.keyword = keyword.value.trim();
  }
  if (category.value) {
    query.category = category.value;
  }
  if (storageType.value) {
    query.storageType = storageType.value;
  }
  const cursor = currentCursor();
  if (cursor) {
    query.cursor = cursor;
  }
  if (cursorStack.value.length > 1) {
    query.cursors = cursorStack.value.join(',');
  }
  return query;
}

async function syncUrl(): Promise<void> {
  await router.replace({ path: '/files', query: buildQuery() });
}

async function loadFiles(): Promise<void> {
  const seq = ++requestSeq;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await listFiles({
      keyword: keyword.value.trim() || undefined,
      category: category.value || undefined,
      storageType: storageType.value || undefined,
      cursor: currentCursor() || undefined,
      pageSize: pageSize.value,
    });
    if (seq !== requestSeq) {
      return;
    }
    items.value = result.items;
    hasMore.value = result.hasMore;
    nextCursor.value = result.nextCursor;
  } catch (error) {
    if (seq !== requestSeq) {
      return;
    }
    loadError.value = getErrorMessage(error, '加载文件列表失败，请稍后重试');
    items.value = [];
    hasMore.value = false;
    nextCursor.value = null;
  } finally {
    if (seq === requestSeq) {
      loading.value = false;
    }
  }
}

async function applyFilters(): Promise<void> {
  cursorStack.value = [''];
  await syncUrl();
  await loadFiles();
}

async function handleNextPage(): Promise<void> {
  if (!hasMore.value || !nextCursor.value || loading.value) {
    return;
  }
  cursorStack.value = [...cursorStack.value, nextCursor.value];
  await syncUrl();
  await loadFiles();
}

async function handlePrevPage(): Promise<void> {
  if (cursorStack.value.length <= 1 || loading.value) {
    return;
  }
  cursorStack.value = cursorStack.value.slice(0, -1);
  await syncUrl();
  await loadFiles();
}

function clearFilters(): void {
  keywordInput.value = '';
  keyword.value = '';
  category.value = '';
  storageType.value = '';
  void applyFilters();
}

function handleDownload(item: FileItem): void {
  void downloadFile(item.id);
}

async function handleDelete(item: FileItem): Promise<void> {
  const confirmed = await confirmDeleteFile(item.originalName);
  if (!confirmed) {
    return;
  }
  deletingId.value = item.id;
  try {
    await deleteFile(item.id);
    ElMessage.success('文件已删除');
    if (items.value.length === 1 && cursorStack.value.length > 1) {
      cursorStack.value = cursorStack.value.slice(0, -1);
      await syncUrl();
    }
    await loadFiles();
  } catch {
    // 全局拦截器已提示错误
  } finally {
    deletingId.value = null;
  }
}

function openPreview(item: FileItem): void {
  void router.push({ name: 'file-preview', params: { id: item.id } });
}

function parseStateFromRoute(): void {
  const query = router.currentRoute.value.query;
  keywordInput.value = typeof query.keyword === 'string' ? query.keyword : '';
  keyword.value = keywordInput.value.trim();
  const rawCategory = typeof query.category === 'string' ? query.category : '';
  category.value = FILE_CATEGORY_OPTIONS.some((item) => item.value === rawCategory)
    ? (rawCategory as FileCategory)
    : '';
  const rawStorageType = typeof query.storageType === 'string' ? query.storageType : '';
  storageType.value = FILE_STORAGE_OPTIONS.some((item) => item.value === rawStorageType)
    ? (rawStorageType as StorageType)
    : '';
  const cursor = typeof query.cursor === 'string' ? query.cursor : '';
  const cursors = typeof query.cursors === 'string' ? query.cursors : '';
  if (cursors) {
    const parsed = cursors.split(',');
    const normalized = parsed[0] === '' ? parsed : ['', ...parsed];
    if (cursor && normalized[normalized.length - 1] !== cursor) {
      normalized.push(cursor);
    }
    cursorStack.value = normalized.length > 0 ? normalized : [''];
  } else if (cursor) {
    cursorStack.value = ['', cursor];
  } else {
    cursorStack.value = [''];
  }
}

watch(
  () => uploadStore.completedVersion,
  () => {
    void loadFiles();
  },
);

watch(keywordInput, (value) => {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer);
  }
  const trimmed = value.trim();
  debounceTimer = setTimeout(() => {
    if (keyword.value === trimmed) {
      return;
    }
    keyword.value = trimmed;
    void applyFilters();
  }, 300);
});

onMounted(async () => {
  parseStateFromRoute();
  try {
    await configStore.load();
  } catch {
    // 配置加载失败不影响默认分页
  }
  await loadFiles();
});

onBeforeUnmount(() => {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer);
  }
});
</script>

<template>
  <div class="files-page">
    <div class="page-toolbar">
      <div>
        <h2 class="page-title">文件管理</h2>
        <p class="page-desc">集中查看、上传、预览、下载和删除文件资源。</p>
      </div>
    </div>

    <UploadDropZone />

    <el-card shadow="never" class="list-card">
      <div class="filter-bar">
        <el-input
          v-model="keywordInput"
          class="search-input"
          placeholder="搜索文件名"
          clearable
          maxlength="255"
        />
        <el-select
          v-model="category"
          class="category-select"
          placeholder="全部类型"
          @change="applyFilters"
        >
          <el-option label="全部类型" value="" />
          <el-option
            v-for="option in FILE_CATEGORY_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-select
          v-model="storageType"
          class="storage-select"
          placeholder="全部存储"
          @change="applyFilters"
        >
          <el-option label="全部" value="" />
          <el-option
            v-for="option in FILE_STORAGE_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-button
          v-if="hasActiveFilter"
          link
          type="primary"
          class="clear-filter"
          @click="clearFilters"
        >
          清除筛选
        </el-button>
      </div>

      <el-alert
        v-if="loadError"
        :title="loadError"
        type="error"
        show-icon
        :closable="false"
        class="table-alert"
      >
        <template #default>
          <el-button size="small" @click="loadFiles">重新加载</el-button>
        </template>
      </el-alert>

      <el-table v-loading="loading" :data="items" stripe style="width: 100%">
        <template #empty>
          <el-empty :description="hasActiveFilter ? '没有找到匹配的文件' : '暂无文件'">
            <el-button v-if="hasActiveFilter" @click="clearFilters">清除筛选</el-button>
          </el-empty>
        </template>
        <el-table-column label="文件名" min-width="280">
          <template #default="{ row }: { row: FileItem }">
            <div class="file-name-cell">
              <span class="type-badge" :class="`type-${row.category.toLowerCase()}`">
                {{ FILE_CATEGORY_BADGES[row.category] }}
              </span>
              <el-link
                type="primary"
                :title="row.originalName"
                class="file-name-link"
                @click="openPreview(row)"
              >
                {{ row.originalName }}
              </el-link>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="100">
          <template #default="{ row }: { row: FileItem }">
            <el-tag size="small" effect="plain">{{ getCategoryLabel(row.category) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="存储" width="120">
          <template #default="{ row }: { row: FileItem }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.storageType === 'OSS' ? 'warning' : 'success'"
              class="storage-tag"
            >
              {{ getStorageLabel(row.storageType) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="大小" width="120">
          <template #default="{ row }: { row: FileItem }">
            {{ formatFileSize(row.size) }}
          </template>
        </el-table-column>
        <el-table-column
          prop="uploaderUsername"
          label="上传人"
          min-width="140"
          show-overflow-tooltip
        />
        <el-table-column label="上传时间" width="190">
          <template #default="{ row }: { row: FileItem }">
            {{ formatDateTime(row.uploadedAt) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }: { row: FileItem }">
            <el-button link type="primary" @click="openPreview(row)">预览</el-button>
            <el-button link type="primary" @click="handleDownload(row)">下载</el-button>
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

      <div class="pagination-bar">
        <span class="page-info">第 {{ currentPage }} 页</span>
        <el-button :disabled="currentPage <= 1 || loading" @click="handlePrevPage">
          上一页
        </el-button>
        <el-button :disabled="!hasMore || loading" @click="handleNextPage">下一页</el-button>
      </div>
    </el-card>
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

.list-card {
  border-radius: 8px;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: 16px;
  gap: 12px;
}

.search-input {
  width: 300px;
}

.category-select,
.storage-select {
  width: 160px;
}

.clear-filter {
  margin-left: -4px;
}

.table-alert {
  margin-bottom: 16px;
}

.file-name-cell {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.file-name-link {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.type-badge {
  display: inline-flex;
  min-width: 32px;
  height: 22px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
  border-radius: 4px;
  color: #ffffff;
  font-size: 11px;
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

.pagination-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: 16px;
  gap: 8px;
}

.page-info {
  margin-right: 8px;
  color: #606266;
}
</style>
