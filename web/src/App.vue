<script setup lang="ts">
import { onMounted, ref } from 'vue';

const health = ref<'loading' | 'ok' | 'error'>('loading');

onMounted(async () => {
  try {
    const response = await fetch('/api/health');
    health.value = response.ok ? 'ok' : 'error';
  } catch {
    health.value = 'error';
  }
});
</script>

<template>
  <main class="boot-page">
    <h1>arkiv</h1>
    <p>文档资源管理系统</p>
    <p class="boot-status" :data-status="health">
      后端服务状态：
      {{ health === 'loading' ? '检测中...' : health === 'ok' ? '正常（/api/health）' : '不可用' }}
    </p>
  </main>
</template>

<style scoped>
.boot-page {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.boot-page h1 {
  margin: 0;
  font-size: 32px;
}

.boot-page p {
  margin: 0;
  color: #606266;
}

.boot-status[data-status='ok'] {
  color: #67c23a;
}

.boot-status[data-status='error'] {
  color: #f56c6c;
}
</style>
