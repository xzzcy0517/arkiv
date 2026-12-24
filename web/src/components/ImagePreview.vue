<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FileItem } from '../types';
import { usePreviewResourceUrl } from '../utils/preview-resource';
import PreviewFallback from './PreviewFallback.vue';

const props = defineProps<{ file: FileItem }>();

const containerRef = ref<HTMLElement | null>(null);
const scale = ref(1);
const loaded = ref(false);
const mediaFailed = ref(false);
const fullscreen = ref(false);
const attempt = ref(0);

const {
  url,
  errorMessage: urlError,
  usingSignedUrl,
  resolveUrl,
} = usePreviewResourceUrl(() => props.file);

const isOss = computed(() => props.file.storageType === 'OSS');

const imageStyle = computed(() => {
  if (scale.value === 1) {
    return { maxWidth: '100%', maxHeight: '70vh' };
  }
  return {
    maxWidth: 'none',
    maxHeight: 'none',
    width: `${Math.round(scale.value * 100)}%`,
  };
});

const fallbackMessage = computed(() => {
  if (urlError.value) {
    return urlError.value;
  }
  if (!mediaFailed.value) {
    return '';
  }
  if (usingSignedUrl.value) {
    return '图片加载失败，可能是签名地址已过期或文件不可用，无法预览，请下载查看';
  }
  return '图片加载失败，无法预览，请下载查看';
});

const failed = computed(() => Boolean(fallbackMessage.value));

async function startLoad(): Promise<void> {
  attempt.value += 1;
  loaded.value = false;
  mediaFailed.value = false;
  await resolveUrl();
}

function handleLoad(): void {
  loaded.value = true;
  mediaFailed.value = false;
}

function handleError(): void {
  loaded.value = false;
  mediaFailed.value = true;
}

function handleRetry(): void {
  if (!isOss.value) {
    return;
  }
  void startLoad();
}

function zoomIn(): void {
  scale.value = Math.min(5, Math.round((scale.value + 0.25) * 100) / 100);
}

function zoomOut(): void {
  scale.value = Math.max(0.25, Math.round((scale.value - 0.25) * 100) / 100);
}

function resetZoom(): void {
  scale.value = 1;
}

function toggleFullscreen(): void {
  const element = containerRef.value;
  if (!element) return;
  if (!document.fullscreenElement) {
    void element.requestFullscreen?.().catch(() => undefined);
  } else {
    void document.exitFullscreen?.().catch(() => undefined);
  }
}

function handleFullscreenChange(): void {
  fullscreen.value = document.fullscreenElement === containerRef.value;
}

watch(
  () => [props.file.id, props.file.storageType] as const,
  () => {
    void startLoad();
  },
);

onMounted(() => {
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  void startLoad();
});

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', handleFullscreenChange);
});
</script>

<template>
  <div ref="containerRef" class="image-preview">
    <div class="preview-toolbar">
      <el-button-group size="small">
        <el-button :disabled="failed" @click="zoomOut">缩小</el-button>
        <el-button :disabled="failed" @click="resetZoom">重置缩放</el-button>
        <el-button :disabled="failed" @click="zoomIn">放大</el-button>
        <el-button :disabled="failed" @click="toggleFullscreen">
          {{ fullscreen ? '退出全屏' : '全屏' }}
        </el-button>
      </el-button-group>
      <span class="zoom-indicator">{{ Math.round(scale * 100) }}%</span>
    </div>
    <div v-if="fallbackMessage" class="preview-body">
      <PreviewFallback
        :file-id="props.file.id"
        :message="fallbackMessage"
        :show-retry="isOss"
        @retry="handleRetry"
      />
    </div>
    <div v-else class="preview-body image-stage" v-loading="!loaded">
      <img
        v-if="url"
        :key="attempt"
        :src="url"
        :alt="props.file.originalName"
        :style="imageStyle"
        class="preview-image"
        @load="handleLoad"
        @error="handleError"
      />
    </div>
  </div>
</template>

<style scoped>
.image-preview {
  display: flex;
  flex-direction: column;
  min-height: 360px;
}

.preview-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid #ebeef5;
  background: #fafafa;
}

.zoom-indicator {
  color: #909399;
  font-size: 13px;
}

.preview-body {
  flex: 1;
  min-height: 300px;
}

.image-stage {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  max-height: 75vh;
  padding: 20px;
  overflow: auto;
  background: #f5f7fa;
}

.preview-image {
  display: block;
  height: auto;
  border-radius: 4px;
  box-shadow: 0 2px 10px rgba(31, 35, 41, 0.08);
}

.image-preview:fullscreen {
  background: #1f2329;
}

.image-preview:fullscreen .image-stage {
  max-height: calc(100vh - 48px);
  background: #1f2329;
}
</style>
