<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { FileItem } from '../types';
import { usePreviewResourceUrl } from '../utils/preview-resource';
import PreviewFallback from './PreviewFallback.vue';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const props = defineProps<{ file: FileItem }>();

const viewerRef = ref<HTMLElement | null>(null);
const canvasStageRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

const loading = ref(true);
const loadingProgress = ref<number | null>(null);
const pdfErrorMessage = ref('');
const numPages = ref(0);
const currentPage = ref(1);
const scale = ref(1);
const fitWidth = ref(true);
const fullscreen = ref(false);
const rendering = ref(false);

const {
  errorMessage: urlError,
  usingSignedUrl,
  resolveUrl,
} = usePreviewResourceUrl(() => props.file);

const fallbackMessage = computed(() => urlError.value || pdfErrorMessage.value);
const canRetry = computed(() => props.file.storageType === 'OSS');

let pdfDoc: PDFDocumentProxy | null = null;
let loadingTask: PDFDocumentLoadingTask | null = null;
let renderTask: RenderTask | null = null;
let disposed = false;
let loadSeq = 0;

function destroyDocument(): void {
  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }
  if (loadingTask) {
    void loadingTask.destroy().catch(() => undefined);
    loadingTask = null;
  }
  pdfDoc = null;
}

async function renderPage(): Promise<void> {
  const doc = pdfDoc;
  const canvas = canvasRef.value;
  if (!doc || !canvas || disposed) {
    return;
  }
  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }
  rendering.value = true;
  try {
    const page = await doc.getPage(currentPage.value);
    if (disposed || doc !== pdfDoc) {
      return;
    }
    const baseViewport = page.getViewport({ scale: 1 });
    if (fitWidth.value && canvasStageRef.value) {
      const availableWidth = Math.max(320, canvasStageRef.value.clientWidth - 40);
      scale.value = Math.min(3, Math.max(0.3, availableWidth / baseViewport.width));
    }
    const viewport = page.getViewport({ scale: scale.value });
    const outputScale = Math.max(1, window.devicePixelRatio || 1);
    const outputViewport = page.getViewport({ scale: scale.value * outputScale });
    canvas.width = Math.floor(outputViewport.width);
    canvas.height = Math.floor(outputViewport.height);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('无法获取画布上下文');
    }
    const task = page.render({
      canvas,
      canvasContext: context,
      viewport: outputViewport,
    });
    renderTask = task;
    await task.promise;
    if (renderTask === task) {
      renderTask = null;
    }
    rendering.value = false;
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'RenderingCancelledException' || disposed || doc !== pdfDoc) {
      return;
    }
    rendering.value = false;
    pdfErrorMessage.value = '无法渲染该 PDF 页面，请下载查看。';
  }
}

async function loadDocument(): Promise<void> {
  const seq = ++loadSeq;
  destroyDocument();
  loading.value = true;
  loadingProgress.value = null;
  pdfErrorMessage.value = '';
  numPages.value = 0;
  currentPage.value = 1;
  rendering.value = false;

  const targetUrl = await resolveUrl();
  if (disposed || seq !== loadSeq) {
    return;
  }
  if (!targetUrl) {
    loading.value = false;
    return;
  }

  const usesSignedUrl = usingSignedUrl.value;
  try {
    const task = pdfjsLib.getDocument({
      url: targetUrl,
      // OSS 签名 URL 自带鉴权且为跨域请求，不携带 Cookie；本地 /content 保持同源 Cookie。
      withCredentials: !usesSignedUrl,
    });
    loadingTask = task;
    task.onProgress = (params: { loaded: number; total: number }) => {
      if (seq !== loadSeq) {
        return;
      }
      if (params.total > 0) {
        loadingProgress.value = Math.min(99, Math.round((params.loaded / params.total) * 100));
      }
    };
    const doc = await task.promise;
    if (disposed || seq !== loadSeq) {
      void task.destroy().catch(() => undefined);
      return;
    }
    pdfDoc = doc;
    numPages.value = doc.numPages;
    loading.value = false;
    await nextTick();
    if (disposed || seq !== loadSeq) {
      return;
    }
    await renderPage();
  } catch (error) {
    if (disposed || seq !== loadSeq) {
      return;
    }
    if (loadingTask) {
      void loadingTask.destroy().catch(() => undefined);
      loadingTask = null;
    }
    pdfDoc = null;
    const name = error instanceof Error ? error.name : '';
    const isPasswordError =
      name === 'PasswordException' ||
      (typeof pdfjsLib.PasswordException === 'function' &&
        error instanceof pdfjsLib.PasswordException);
    if (isPasswordError) {
      pdfErrorMessage.value = '该 PDF 文件已加密，无法在线预览，请下载查看。';
    } else if (usesSignedUrl) {
      pdfErrorMessage.value =
        'PDF 加载失败，可能是签名地址已过期或文件不可用，无法预览，请下载查看。';
    } else if (props.file.storageType === 'OSS') {
      pdfErrorMessage.value = 'PDF 文件加载失败，可能是文件不可用，无法预览，请下载查看。';
    } else {
      pdfErrorMessage.value = 'PDF 文件损坏或无法解析，无法预览，请下载查看。';
    }
    loading.value = false;
  }
}

function handleRetry(): void {
  if (!canRetry.value) {
    return;
  }
  void loadDocument();
}

function goToPage(page: number): void {
  const target = Math.min(Math.max(1, page), Math.max(1, numPages.value));
  if (target === currentPage.value || rendering.value) {
    return;
  }
  currentPage.value = target;
  void renderPage();
}

function handlePageInput(value: number | undefined): void {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return;
  }
  const target = Math.min(Math.max(1, Math.round(value)), Math.max(1, numPages.value));
  currentPage.value = target;
  void renderPage();
}

function zoomIn(): void {
  fitWidth.value = false;
  scale.value = Math.min(4, Math.round((scale.value + 0.2) * 100) / 100);
  void renderPage();
}

function zoomOut(): void {
  fitWidth.value = false;
  scale.value = Math.max(0.3, Math.round((scale.value - 0.2) * 100) / 100);
  void renderPage();
}

function fitToWidth(): void {
  fitWidth.value = true;
  void renderPage();
}

function toggleFullscreen(): void {
  const element = viewerRef.value;
  if (!element) return;
  if (!document.fullscreenElement) {
    void element.requestFullscreen?.().catch(() => undefined);
  } else {
    void document.exitFullscreen?.().catch(() => undefined);
  }
}

function handleFullscreenChange(): void {
  fullscreen.value = document.fullscreenElement === viewerRef.value;
  if (fullscreen.value) {
    fitWidth.value = true;
    void nextTick(() => renderPage());
  }
}

watch(
  () => [props.file.id, props.file.storageType] as const,
  () => {
    void loadDocument();
  },
);

onMounted(() => {
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  void loadDocument();
});

onBeforeUnmount(() => {
  disposed = true;
  loadSeq += 1;
  document.removeEventListener('fullscreenchange', handleFullscreenChange);
  destroyDocument();
});
</script>

<template>
  <div ref="viewerRef" class="pdf-viewer">
    <div v-if="fallbackMessage" class="pdf-fallback-wrap">
      <PreviewFallback
        :file-id="props.file.id"
        :message="fallbackMessage"
        :show-retry="canRetry"
        @retry="handleRetry"
      />
    </div>
    <div v-else-if="loading" class="pdf-loading">
      <el-progress
        :percentage="loadingProgress ?? 0"
        :indeterminate="loadingProgress === null"
        :stroke-width="10"
        style="width: 280px"
      />
      <p class="pdf-loading-text">
        正在加载 PDF{{ loadingProgress !== null ? `（${loadingProgress}%）` : '...' }}
      </p>
    </div>
    <template v-else>
      <div class="pdf-toolbar">
        <el-button-group size="small">
          <el-button :disabled="currentPage <= 1 || rendering" @click="goToPage(currentPage - 1)">
            上一页
          </el-button>
          <el-button
            :disabled="currentPage >= numPages || rendering"
            @click="goToPage(currentPage + 1)"
          >
            下一页
          </el-button>
        </el-button-group>
        <span class="pdf-page-control">
          第
          <el-input-number
            :model-value="currentPage"
            :min="1"
            :max="Math.max(1, numPages)"
            :controls="false"
            size="small"
            class="page-input"
            @change="handlePageInput"
          />
          / {{ numPages }} 页
        </span>
        <el-button-group size="small">
          <el-button :disabled="rendering" @click="zoomOut">缩小</el-button>
          <el-button :disabled="rendering" @click="zoomIn">放大</el-button>
          <el-button :disabled="rendering" @click="fitToWidth">适应宽度</el-button>
          <el-button @click="toggleFullscreen">{{ fullscreen ? '退出全屏' : '全屏' }}</el-button>
        </el-button-group>
        <span class="pdf-zoom">{{ Math.round(scale * 100) }}%</span>
      </div>
      <div ref="canvasStageRef" class="pdf-canvas-stage" v-loading="rendering">
        <canvas ref="canvasRef" class="pdf-canvas" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.pdf-viewer {
  display: flex;
  flex-direction: column;
  min-height: 420px;
  background: #f5f7fa;
  border-radius: 6px;
  overflow: hidden;
}

.pdf-viewer:fullscreen {
  height: 100vh;
  border-radius: 0;
  background: #1f2329;
}

.pdf-fallback-wrap {
  display: flex;
  min-height: 300px;
  flex: 1;
  align-items: center;
  justify-content: center;
  background: #ffffff;
}

.pdf-loading {
  display: flex;
  min-height: 320px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: #ffffff;
}

.pdf-loading-text {
  margin: 0;
  color: #606266;
  font-size: 13px;
}

.pdf-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 10px 14px;
  border-bottom: 1px solid #ebeef5;
  background: #ffffff;
  gap: 14px;
}

.pdf-page-control {
  display: inline-flex;
  align-items: center;
  color: #606266;
  font-size: 13px;
  gap: 4px;
}

.page-input {
  width: 68px;
}

.pdf-zoom {
  margin-left: auto;
  color: #909399;
  font-size: 13px;
}

.pdf-canvas-stage {
  display: flex;
  flex: 1;
  min-height: 340px;
  max-height: 75vh;
  align-items: flex-start;
  justify-content: center;
  padding: 20px;
  overflow: auto;
}

.pdf-viewer:fullscreen .pdf-canvas-stage {
  max-height: none;
}

.pdf-canvas {
  display: block;
  flex-shrink: 0;
  background: #ffffff;
  box-shadow: 0 4px 18px rgba(31, 35, 41, 0.14);
}
</style>
