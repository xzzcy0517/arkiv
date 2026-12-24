<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FileItem } from '../types';
import { usePreviewResourceUrl } from '../utils/preview-resource';
import PreviewFallback from './PreviewFallback.vue';

const props = defineProps<{ file: FileItem }>();

const mediaRef = ref<HTMLMediaElement | null>(null);
const loading = ref(true);
const mediaFailed = ref(false);
const attempt = ref(0);

const {
  url,
  errorMessage: urlError,
  usingSignedUrl,
  resolveUrl,
} = usePreviewResourceUrl(() => props.file);

const isVideo = computed(() => props.file.category === 'VIDEO');
const isOss = computed(() => props.file.storageType === 'OSS');

const fallbackMessage = computed(() => {
  if (urlError.value) {
    return urlError.value;
  }
  if (!mediaFailed.value) {
    return '';
  }
  if (usingSignedUrl.value) {
    return '媒体加载失败，可能是签名地址已过期或文件不可用，无法预览，请下载查看';
  }
  if (isOss.value) {
    return '文件加载失败，无法预览，请下载查看';
  }
  return '当前格式无法在线预览，请下载查看';
});

function releaseMedia(): void {
  const element = mediaRef.value;
  if (element) {
    element.pause();
    element.removeAttribute('src');
    element.load();
  }
}

function startLoad(): void {
  releaseMedia();
  attempt.value += 1;
  loading.value = true;
  mediaFailed.value = false;
  void resolveUrl();
}

function handleLoaded(): void {
  loading.value = false;
}

function handleError(): void {
  loading.value = false;
  mediaFailed.value = true;
}

function handleRetry(): void {
  if (!isOss.value) {
    return;
  }
  startLoad();
}

watch(
  () => [props.file.id, props.file.storageType] as const,
  () => {
    startLoad();
  },
);

onMounted(() => {
  startLoad();
});

onBeforeUnmount(() => {
  releaseMedia();
});
</script>

<template>
  <div class="media-preview">
    <PreviewFallback
      v-if="fallbackMessage"
      :file-id="props.file.id"
      :message="fallbackMessage"
      :show-retry="isOss"
      @retry="handleRetry"
    />
    <div v-else class="media-stage" :class="{ 'is-audio': !isVideo }">
      <template v-if="url">
        <video
          v-if="isVideo"
          :key="attempt"
          ref="mediaRef"
          class="video-player"
          :src="url"
          controls
          preload="metadata"
          @loadedmetadata="handleLoaded"
          @canplay="handleLoaded"
          @error="handleError"
        />
        <audio
          v-else
          :key="attempt"
          ref="mediaRef"
          class="audio-player"
          :src="url"
          controls
          preload="metadata"
          @loadedmetadata="handleLoaded"
          @canplay="handleLoaded"
          @error="handleError"
        />
      </template>
      <div v-if="loading" class="media-loading">正在加载媒体信息...</div>
    </div>
  </div>
</template>

<style scoped>
.media-preview {
  min-height: 260px;
}

.media-stage {
  position: relative;
  display: flex;
  min-height: 300px;
  align-items: center;
  justify-content: center;
  padding: 20px;
  border-radius: 6px;
  background: #14161a;
}

.media-stage.is-audio {
  background: #f5f7fa;
}

.video-player {
  max-width: 100%;
  max-height: 70vh;
  border-radius: 4px;
  background: #000000;
}

.audio-player {
  width: min(560px, 100%);
}

.media-loading {
  position: absolute;
  left: 50%;
  top: 50%;
  padding: 6px 12px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.6);
  color: #ffffff;
  font-size: 13px;
  transform: translate(-50%, -50%);
}
</style>
