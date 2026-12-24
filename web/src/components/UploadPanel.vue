<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useUploadStore, UploadTask, UploadTaskStatus } from '../stores/upload';
import { formatDateTime } from '../utils/date';
import { FILE_CATEGORY_BADGES, categoryFromFileName, formatFileSize } from '../utils/file';
import { STORAGE_TYPE_LABELS, formatUploadDuration, formatUploadSpeed } from '../utils/upload';
import UploadTargetInfo from './UploadTargetInfo.vue';

const uploadStore = useUploadStore();
const drawerVisible = ref(false);

const activeCount = computed(
  () =>
    uploadStore.tasks.filter(
      (task) =>
        task.status === 'waiting' ||
        task.status === 'hashing' ||
        task.status === 'uploading' ||
        task.status === 'merging',
    ).length,
);

const completedCount = computed(
  () => uploadStore.tasks.filter((task) => task.status === 'success').length,
);

const statusLabels: Record<UploadTaskStatus, string> = {
  waiting: '等待中',
  hashing: '计算指纹中',
  uploading: '上传中',
  paused: '已暂停',
  merging: '合并中',
  success: '上传成功',
  error: '上传失败',
};

function progressPercent(task: UploadTask): number {
  const raw = task.status === 'hashing' ? task.hashProgress : task.progress;
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

function progressStatus(task: UploadTask): 'success' | 'exception' | undefined {
  if (task.status === 'success') return 'success';
  if (task.status === 'error') return 'exception';
  return undefined;
}

function category(task: UploadTask) {
  return categoryFromFileName(task.fileName);
}

function displayFileName(task: UploadTask): string {
  if (task.status === 'success' && task.finalName) {
    return task.finalName;
  }
  return task.fileName;
}

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!uploadStore.hasUnfinishedTasks) {
    return;
  }
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', handleBeforeUnload);
  }
});

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', handleBeforeUnload);
  }
});

const previousStatuses = new Map<string, UploadTaskStatus>();

watch(
  () =>
    uploadStore.tasks.map((task) => ({
      id: task.id,
      status: task.status,
      fileName: task.fileName,
      finalName: task.finalName,
      errorMessage: task.errorMessage,
    })),
  (list) => {
    const seen = new Set<string>();
    for (const item of list) {
      seen.add(item.id);
      const previous = previousStatuses.get(item.id);
      previousStatuses.set(item.id, item.status);
      if (previous === item.status) {
        continue;
      }
      if (item.status === 'merging') {
        ElMessage.info({
          message: `「${item.fileName}」分片上传完成，正在合并...`,
          grouping: true,
        });
      } else if (item.status === 'success') {
        const finalName = item.finalName ?? item.fileName;
        ElMessage.success({
          message:
            finalName !== item.fileName
              ? `「${item.fileName}」上传成功，已保存为「${finalName}」`
              : `「${item.fileName}」上传成功`,
          grouping: true,
        });
      } else if (item.status === 'error' && previous !== undefined) {
        ElMessage.error({
          message: `「${item.fileName}」上传失败：${item.errorMessage || '请稍后重试'}`,
          grouping: true,
        });
      }
    }
    for (const id of [...previousStatuses.keys()]) {
      if (!seen.has(id)) {
        previousStatuses.delete(id);
      }
    }
  },
);
</script>

<template>
  <div class="upload-panel-anchor">
    <el-badge :value="activeCount" :hidden="activeCount === 0" :max="99" type="primary">
      <el-button plain @click="drawerVisible = true">
        上传队列<span v-if="uploadStore.tasks.length > 0">（{{ uploadStore.tasks.length }}）</span>
      </el-button>
    </el-badge>
    <el-drawer
      v-model="drawerVisible"
      title="上传任务"
      size="540px"
      :close-on-click-modal="false"
      class="upload-drawer"
    >
      <template #header>
        <div class="drawer-header">
          <span class="drawer-title">上传任务</span>
          <el-button
            size="small"
            :disabled="completedCount === 0"
            @click="uploadStore.clearCompleted()"
          >
            清除已完成
          </el-button>
        </div>
      </template>
      <div class="drawer-target-bar">
        <UploadTargetInfo />
      </div>
      <template v-if="uploadStore.tasks.length > 0">
        <div class="task-list">
          <div v-for="task in uploadStore.tasks" :key="task.id" class="task-item">
            <div class="task-row">
              <span class="type-badge" :class="`type-${category(task).toLowerCase()}`">
                {{ FILE_CATEGORY_BADGES[category(task)] }}
              </span>
              <div class="task-main">
                <div class="task-name-row">
                  <div class="task-name" :title="displayFileName(task)">
                    {{ displayFileName(task) }}
                  </div>
                  <el-tag
                    v-if="task.storageType"
                    size="small"
                    :type="task.storageType === 'OSS' ? 'warning' : 'success'"
                    effect="plain"
                    class="task-storage-tag"
                  >
                    {{ STORAGE_TYPE_LABELS[task.storageType] }}
                  </el-tag>
                </div>
                <div class="task-meta">
                  <span>{{ formatFileSize(task.size) }}</span>
                  <span>·</span>
                  <span>{{ statusLabels[task.status] }}</span>
                  <span v-if="task.status === 'hashing'"> {{ progressPercent(task) }}%</span>
                  <span v-else-if="task.status !== 'waiting'"> {{ progressPercent(task) }}%</span>
                </div>
              </div>
              <div class="task-actions">
                <template v-if="task.status === 'hashing' || task.status === 'uploading'">
                  <el-button
                    link
                    type="primary"
                    size="small"
                    @click="uploadStore.pauseTask(task.id)"
                  >
                    暂停
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="uploadStore.cancelTask(task.id)"
                  >
                    取消
                  </el-button>
                </template>
                <template v-else-if="task.status === 'paused'">
                  <el-button
                    link
                    type="primary"
                    size="small"
                    @click="uploadStore.resumeTask(task.id)"
                  >
                    继续
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="uploadStore.cancelTask(task.id)"
                  >
                    取消
                  </el-button>
                </template>
                <template v-else-if="task.status === 'merging'">
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="uploadStore.cancelTask(task.id)"
                  >
                    取消
                  </el-button>
                </template>
                <template v-else-if="task.status === 'waiting'">
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="uploadStore.cancelTask(task.id)"
                  >
                    取消
                  </el-button>
                </template>
                <template v-else-if="task.status === 'error'">
                  <el-button
                    link
                    type="primary"
                    size="small"
                    @click="uploadStore.retryTask(task.id)"
                  >
                    重试
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="uploadStore.removeTask(task.id)"
                  >
                    移除
                  </el-button>
                </template>
                <template v-else>
                  <el-button
                    link
                    type="primary"
                    size="small"
                    @click="uploadStore.removeTask(task.id)"
                  >
                    移除
                  </el-button>
                </template>
              </div>
            </div>
            <el-progress
              :percentage="progressPercent(task)"
              :status="progressStatus(task)"
              :stroke-width="8"
              :show-text="false"
            />
            <div class="task-detail">
              <span v-if="task.status === 'hashing'">
                正在计算文件指纹（{{ progressPercent(task) }}%）
              </span>
              <span v-else-if="task.status === 'waiting'">等待上传...</span>
              <span v-else-if="task.status === 'paused'">
                已传 {{ formatFileSize(task.uploadedBytes) }} / {{ formatFileSize(task.size) }}
              </span>
              <span v-else-if="task.status === 'merging' || task.status === 'success'">
                {{ task.status === 'success' ? '文件已保存' : '服务端正在合并分片' }} ·
                {{ formatFileSize(task.uploadedBytes) }} / {{ formatFileSize(task.size) }}
              </span>
              <span v-else-if="task.status === 'error'" class="task-error">
                失败原因：{{ task.errorMessage || '上传失败' }}（已传
                {{ formatFileSize(task.uploadedBytes) }} / {{ formatFileSize(task.size) }}）
              </span>
              <span v-else>
                已传 {{ formatFileSize(task.uploadedBytes) }} / {{ formatFileSize(task.size) }}
              </span>
              <span v-if="task.resumedSkipped > 0" class="task-resumed">
                已跳过 {{ task.resumedSkipped }} 个已完成分片
              </span>
            </div>
            <div v-if="task.status === 'success' && task.durationMs !== null" class="task-stats">
              <span class="task-duration"> 耗时 {{ formatUploadDuration(task.durationMs) }} </span>
              <span class="task-stats-sep" aria-hidden="true">·</span>
              <span class="task-speed">
                平均速度 {{ formatUploadSpeed(task.averageBytesPerSecond) }}
              </span>
            </div>
            <div
              v-if="task.resumeNotice && task.status !== 'success'"
              class="task-resume-notice"
              role="status"
            >
              {{ task.resumeNotice }}
            </div>
            <div
              v-if="task.status === 'success' && task.finalName && task.finalName !== task.fileName"
              class="task-renamed"
            >
              原文件名：{{ task.fileName }}
            </div>
            <div v-if="task.status === 'error'" class="task-meta-sub">
              加入时间：{{ formatDateTime(new Date(task.createdAt)) }}
            </div>
          </div>
        </div>
      </template>
      <el-empty v-else description="暂无上传任务" />
    </el-drawer>
  </div>
</template>

<style scoped>
.upload-panel-anchor {
  display: inline-flex;
  align-items: center;
}

.drawer-header {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.drawer-title {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.drawer-target-bar {
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid #ebeef5;
}

.task-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.task-item {
  padding: 12px;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  background: #fafafa;
}

.task-row {
  display: flex;
  align-items: flex-start;
  margin-bottom: 10px;
  gap: 10px;
}

.task-main {
  min-width: 0;
  flex: 1;
}

.task-name-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.task-name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: #303133;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-storage-tag {
  flex-shrink: 0;
}

.task-meta {
  display: flex;
  flex-wrap: wrap;
  margin-top: 3px;
  align-items: center;
  color: #909399;
  font-size: 12px;
  gap: 4px;
}

.task-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
}

.task-detail {
  display: flex;
  flex-wrap: wrap;
  margin-top: 6px;
  color: #606266;
  font-size: 12px;
  justify-content: space-between;
  gap: 6px;
}

.task-error {
  color: #f56c6c;
}

.task-resumed {
  color: #409eff;
}

.task-stats {
  display: flex;
  flex-wrap: wrap;
  margin-top: 4px;
  align-items: center;
  color: #606266;
  font-size: 12px;
  gap: 6px;
}

.task-stats-sep {
  color: #c0c4cc;
}

.task-resume-notice {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 4px;
  background: #fdf6ec;
  color: #b88230;
  font-size: 12px;
  line-height: 1.5;
}

.task-renamed,
.task-meta-sub {
  margin-top: 4px;
  color: #909399;
  font-size: 12px;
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
</style>
