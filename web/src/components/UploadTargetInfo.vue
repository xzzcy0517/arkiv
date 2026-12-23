<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useStorageStore } from '../stores/storage';
import type { StorageMode } from '../types';

/** 当前上传目标中文文案（与系统设置页保持一致）。 */
const MODE_LABELS: Record<StorageMode, string> = {
  LOCAL: '本地磁盘',
  OSS: '阿里云 OSS',
};

const storageStore = useStorageStore();
const settled = ref(false);

const mode = computed(() => storageStore.targetMode);
/** 首次加载或重试中展示占位，避免在目标未知时误显示默认值。 */
const loading = computed(
  () => mode.value === null && (storageStore.targetLoading || !settled.value),
);

async function loadTarget(force = false): Promise<void> {
  try {
    await storageStore.loadTarget(force);
  } catch {
    // 目标读取失败只做页面内兜底提示，不弹出全局错误，也不影响上传流程
  } finally {
    settled.value = true;
  }
}

function handleRetry(): void {
  if (storageStore.targetLoading) {
    return;
  }
  void loadTarget(true);
}

onMounted(() => {
  // 优先复用 store 缓存（切换存储模式成功后已同步），无缓存时读取 GET /api/storage/target
  void loadTarget();
});
</script>

<template>
  <div class="upload-target-info" :aria-busy="loading">
    <span class="upload-target-label">当前上传目标：</span>
    <el-tag
      v-if="mode"
      size="small"
      :type="mode === 'OSS' ? 'warning' : 'success'"
      effect="light"
      class="upload-target-tag"
    >
      {{ MODE_LABELS[mode] }}
    </el-tag>
    <span v-else-if="loading" class="upload-target-loading">加载中…</span>
    <template v-else>
      <span class="upload-target-fallback" title="当前上传目标获取失败，不影响上传；可点击重试">
        获取失败（不影响上传）
      </span>
      <el-button link type="primary" size="small" class="upload-target-retry" @click="handleRetry">
        重试
      </el-button>
    </template>
  </div>
</template>

<style scoped>
.upload-target-info {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: #606266;
  font-size: 13px;
  line-height: 1.5;
}

.upload-target-label {
  color: #606266;
}

.upload-target-tag {
  font-weight: 500;
}

.upload-target-loading {
  color: #909399;
}

.upload-target-fallback {
  color: #e6a23c;
}

.upload-target-retry {
  vertical-align: baseline;
}
</style>
