<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { useUploadStore } from '../stores/upload';
import UploadTargetInfo from './UploadTargetInfo.vue';

const uploadStore = useUploadStore();
const fileInputRef = ref<HTMLInputElement | null>(null);
const dragActive = ref(false);

function openFilePicker(): void {
  fileInputRef.value?.click();
}

function addSelectedFiles(files: File[] | FileList): void {
  if (!files || files.length === 0) {
    return;
  }
  const result = uploadStore.addFiles(files);
  for (const item of result.rejected) {
    ElMessage.warning({ message: `${item.fileName}：${item.reason}`, grouping: true });
  }
}

function handleInputChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (input.files && input.files.length > 0) {
    addSelectedFiles(input.files);
  }
  input.value = '';
}

function handleDragEnter(event: DragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  dragActive.value = true;
}

function handleDragOver(event: DragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
  dragActive.value = true;
}

function handleDragLeave(event: DragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  const currentTarget = event.currentTarget as HTMLElement | null;
  const relatedTarget = event.relatedTarget as Node | null;
  if (!currentTarget || !relatedTarget || !currentTarget.contains(relatedTarget)) {
    dragActive.value = false;
  }
}

function handleDrop(event: DragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  dragActive.value = false;
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    addSelectedFiles(files);
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    openFilePicker();
  }
}
</script>

<template>
  <div class="upload-area">
    <div class="upload-area-target">
      <UploadTargetInfo />
    </div>
    <div
      class="upload-drop-zone"
      :class="{ 'is-dragging': dragActive }"
      role="button"
      tabindex="0"
      aria-label="点击选择文件或拖拽文件到此处上传"
      @click="openFilePicker"
      @keydown="handleKeydown"
      @dragenter="handleDragEnter"
      @dragover="handleDragOver"
      @dragleave="handleDragLeave"
      @drop="handleDrop"
    >
      <input
        ref="fileInputRef"
        class="file-input"
        type="file"
        multiple
        @click.stop
        @change="handleInputChange"
      />
      <div class="drop-zone-icon">↑</div>
      <div class="drop-zone-text">
        <p class="drop-zone-title">
          {{ dragActive ? '松开鼠标即可开始上传' : '点击选择文件，或将文件拖拽到此处上传' }}
        </p>
        <p class="drop-zone-tip">
          支持单个/批量上传任意类型文件，大文件自动分片、断点续传；可在右上角「上传队列」查看进度。
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.upload-area {
  margin-bottom: 16px;
}

.upload-area-target {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.upload-drop-zone {
  display: flex;
  align-items: center;
  padding: 18px 22px;
  border: 1.5px dashed #c0c4cc;
  border-radius: 8px;
  background: #ffffff;
  cursor: pointer;
  gap: 16px;
  transition:
    border-color 0.2s,
    background-color 0.2s;
}

.upload-drop-zone:hover,
.upload-drop-zone:focus-visible {
  border-color: #409eff;
  outline: none;
}

.upload-drop-zone.is-dragging {
  border-color: #409eff;
  background: #ecf5ff;
}

.file-input {
  display: none;
}

.drop-zone-icon {
  display: flex;
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #ecf5ff;
  color: #409eff;
  font-size: 22px;
  font-weight: 600;
}

.drop-zone-text {
  min-width: 0;
}

.drop-zone-title {
  margin: 0;
  color: #303133;
  font-weight: 500;
}

.drop-zone-tip {
  margin: 4px 0 0;
  color: #909399;
  font-size: 12px;
}
</style>
