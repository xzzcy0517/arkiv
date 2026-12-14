<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { getFileContentUrl } from '../api/files';
import type { FileItem } from '../types';
import PreviewFallback from './PreviewFallback.vue';

const props = defineProps<{ file: FileItem }>();

const mediaRef = ref<HTMLMediaElement | null>(null);
const loading = ref(true);
const failed = ref(false);

const isVideo = computed(() => props.file.category === 'VIDEO');
const contentUrl = computed(() => getFileContentUrl(props.file.id));

function handleLoaded(): void {
  loading.value = false;
}

function handleError(): void {
  loading.value = false;
  failed.value = true;
}

onBeforeUnmount(() => {
  const element = mediaRef.value;
  if (element) {
    element.pause();
    element.removeAttribute('src');
    element.load();
  }
});
</script>

<template>
  <div class="media-preview">
    <PreviewFallback
      v-if="failed"
      :file-id="props.file.id"
      message="当前格式无法在线预览，请下载查看"
    />
    <div v-else class="media-stage" :class="{ 'is-audio': !isVideo }">
      <video
        v-if="isVideo"
        ref="mediaRef"
        class="video-player"
        :src="contentUrl"
        controls
        preload="metadata"
        @loadedmetadata="handleLoaded"
        @canplay="handleLoaded"
        @error="handleError"
      />
      <audio
        v-else
        ref="mediaRef"
        class="audio-player"
        :src="contentUrl"
        controls
        preload="metadata"
        @loadedmetadata="handleLoaded"
        @canplay="handleLoaded"
        @error="handleError"
      />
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
