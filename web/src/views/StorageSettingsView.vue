<template>
  <div class="storage-settings-page">
    <header class="page-header">
      <h1 class="page-title">系统设置</h1>
      <p class="page-subtitle">存储设置</p>
    </header>
    <section class="placeholder-card">
      <h2 class="placeholder-title">存储设置</h2>
      <p class="placeholder-text">
        存储设置页面正在完善中，后续将提供当前上传目标查看、OSS 配置就绪信息与存储模式切换功能。
      </p>
    </section>
  </div>
</template>

<style scoped>
.storage-settings-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #1f2329;
}

.page-subtitle {
  margin: 0;
  color: #606266;
}

.placeholder-card {
  padding: 20px 24px;
  border-radius: 6px;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(31, 35, 41, 0.06);
}

.placeholder-title {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.placeholder-text {
  margin: 0;
  color: #606266;
}
</style>
