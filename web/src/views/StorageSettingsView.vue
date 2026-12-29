<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { getErrorMessage } from '../api/http';
import { useStorageStore } from '../stores/storage';
import type { OssConfigIssue, StorageConnectionTestStep, StorageMode } from '../types';
import { confirmAction } from '../utils/confirm';
import { formatDateTime } from '../utils/date';
import {
  DEFAULT_STORAGE_SAVE_ERROR_MESSAGE,
  DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE,
  parseStorageConnectionTestError,
  sanitizeStorageConnectionTestMessage,
  type StorageConnectionTestErrorInfo,
} from '../utils/storage-connection-test';

const storageStore = useStorageStore();

const MODE_LABELS: Record<StorageMode, string> = {
  LOCAL: '本地磁盘',
  OSS: '阿里云 OSS',
};

const TEST_STEP_LABELS: Record<StorageConnectionTestStep, string> = {
  config: '配置校验',
  sts: 'STS 临时凭证',
  write: '写入探针对象',
  read: '读取探针对象',
  delete: '删除探针对象',
};

/** 切换存储模式二次确认的固定影响说明（与需求文案保持一致）。 */
const STORAGE_SWITCH_IMPACT_TEXT = '切换只影响之后新建的上传；已有文件与进行中的上传不受影响';
const STORAGE_SWITCH_CONFIRM_TITLE = '确认切换存储模式';

interface ConnectionTestDisplayResult {
  type: 'success' | 'error';
  message: string;
  code?: string;
  step?: StorageConnectionTestStep;
  ossCode?: string;
  requestId?: string;
  missingVariables?: string[];
  issues?: Array<{ variable: string; rule: string }>;
}

const loadError = ref('');
/** 页面单选中选中的模式，初始与当前生效模式同步。 */
const selectedMode = ref<StorageMode>('LOCAL');
/** 测试连接结果仅保存在组件本地状态：不写入 store，切换页面/刷新后不保留。 */
const testResult = ref<ConnectionTestDisplayResult | null>(null);
/** 保存模式失败的展示信息（页面内展示，复用测试连接的安全错误解析/脱敏）。 */
const saveError = ref<StorageConnectionTestErrorInfo | null>(null);
/** 保存流程本地忙碌状态：覆盖二次确认弹窗与保存请求，防止重复弹窗/重复提交。 */
const saveBusy = ref(false);
const testingConnection = computed(() => storageStore.settingsTesting);

const settings = computed(() => storageStore.settings);
const loading = computed(
  () => storageStore.settingsLoading || (!storageStore.settings && loadError.value === ''),
);
const loadFailed = computed(() => !loading.value && loadError.value !== '');
const saving = computed(() => saveBusy.value || storageStore.settingsSaving);
/** 单选值是否与当前生效模式不同；未变化时保存按钮禁用，不弹窗也不请求接口。 */
const modeChanged = computed(
  () => settings.value !== null && selectedMode.value !== settings.value.mode,
);

watch(
  () => storageStore.settings?.mode,
  (mode) => {
    if (mode) {
      selectedMode.value = mode;
    }
  },
  { immediate: true },
);

// 用户重新选择模式时清除上一次保存失败提示，避免错误与当前选择不一致
watch(selectedMode, () => {
  saveError.value = null;
});

const ossConfigState = computed<{
  type: 'success' | 'warning' | 'danger' | 'info';
  label: string;
}>(() => {
  const status = storageStore.settings?.oss;
  if (!status) {
    return { type: 'info', label: '未知' };
  }
  if (status.complete) {
    return { type: 'success', label: '配置完整' };
  }
  const hasMissing = status.missingVariables.length > 0;
  const hasIssues = status.issues.length > 0;
  if (hasMissing && hasIssues) {
    return { type: 'danger', label: '不完整且存在非法项' };
  }
  if (hasIssues) {
    return { type: 'danger', label: '存在非法配置' };
  }
  if (hasMissing) {
    return { type: 'warning', label: '配置不完整' };
  }
  return { type: 'warning', label: '未就绪' };
});

/** 当前模式为 OSS 但配置不完整/非法时展示醒目错误与处理建议。 */
const showOssBlockedAlert = computed(() => {
  const current = storageStore.settings;
  return current !== null && current.mode === 'OSS' && !current.ready;
});

const lastUpdatedBy = computed(() => {
  const updater = settings.value?.updatedBy;
  if (!updater) {
    return '';
  }
  const displayName = updater.displayName?.trim();
  return displayName ? `${displayName}（${updater.username}）` : updater.username;
});

const lastUpdatedText = computed(() => {
  const current = settings.value;
  if (!current?.updatedAt) {
    return '尚未切换过存储模式（默认使用本地磁盘）';
  }
  const formatted = formatDateTime(current.updatedAt);
  return lastUpdatedBy.value ? `${lastUpdatedBy.value} · ${formatted}` : formatted;
});

/** 服务端 Endpoint 使用情况说明（外网/内网、开关值与内网 Endpoint 配置状态）。 */
const endpointUsageText = computed(() => {
  const snap = storageStore.settings?.oss.snapshot;
  if (!snap) {
    return '';
  }
  const typeLabel = snap.useInternalEndpoint ? '内网' : '外网';
  const switchValue = snap.useInternalEndpoint ? 'true' : 'false';
  const internalLabel = snap.internalEndpointConfigured ? '已配置' : '未配置';
  return `使用${typeLabel} Endpoint（OSS_USE_INTERNAL_ENDPOINT=${switchValue}）；内网 Endpoint ${internalLabel}`;
});

function formatIssues(list: OssConfigIssue[]): string {
  return list.map((issue) => `${issue.variable}（${issue.rule}）`).join('；');
}

async function loadSettings(): Promise<void> {
  loadError.value = '';
  try {
    await storageStore.loadSettings();
  } catch (error) {
    loadError.value = getErrorMessage(error, '加载存储设置失败，请稍后重试');
  }
}

function getStepLabel(step: StorageConnectionTestStep | undefined): string {
  return step ? TEST_STEP_LABELS[step] : '';
}

/**
 * 测试 OSS 连接：
 * - loading 期间忽略重复点击；
 * - 仅调用测试接口并更新组件本地结果，不修改当前设置、模式单选或上传目标状态；
 * - 失败原因来自接口返回的统一错误体（已跳过全局 Toast，避免重复提示）。
 */
async function handleTestConnection(): Promise<void> {
  if (testingConnection.value) {
    return;
  }
  testResult.value = null;
  try {
    const result = await storageStore.testStorageConnection();
    const message = sanitizeStorageConnectionTestMessage(
      result?.message,
      DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE,
    );
    testResult.value = { type: 'success', message };
    ElMessage.success(message);
  } catch (error) {
    testResult.value = { type: 'error', ...parseStorageConnectionTestError(error) };
  }
}

/** 构造切换存储模式的二次确认文案，始终包含切换影响范围说明。 */
function buildSwitchConfirmMessage(from: StorageMode, to: StorageMode): string {
  const base = `确定将当前上传目标从「${MODE_LABELS[from]}」切换为「${MODE_LABELS[to]}」吗？\n${STORAGE_SWITCH_IMPACT_TEXT}。`;
  if (to === 'OSS') {
    return `${base}\n确认后服务端将校验 OSS 配置与连接（STS 临时凭证与 Bucket 读写删检查）；校验失败时保持当前生效模式不变。`;
  }
  return `${base}\n切回本地磁盘无需校验 OSS 配置与连接，确认后立即生效。`;
}

function confirmStorageModeSwitch(from: StorageMode, to: StorageMode): Promise<boolean> {
  return confirmAction(buildSwitchConfirmMessage(from, to), {
    title: STORAGE_SWITCH_CONFIRM_TITLE,
    confirmButtonText: '确认切换',
    cancelButtonText: '取消',
    type: 'warning',
  });
}

/**
 * 保存存储模式切换：
 * - 仅当单选值与当前生效模式不同才进入保存流程，否则不弹窗也不请求接口；
 * - 先二次确认，取消不请求接口；确认后调用 PUT /api/settings/storage；
 * - 保存中按钮 loading/禁用，防止重复弹窗与重复请求；
 * - 成功后由 store 更新设置与当前上传目标（并同步最后更新人/时间），提示成功；
 * - 失败保持原生效模式不变，在页面内展示脱敏后的中文错误（跳过全局 Toast，避免重复提示）；
 * - 切回 LOCAL 不做任何前端前置校验，直接交由服务端处理（服务端始终允许切回本地）。
 */
async function handleSaveMode(): Promise<void> {
  const current = settings.value;
  if (!current || saving.value) {
    return;
  }
  const targetMode = selectedMode.value;
  if (targetMode === current.mode) {
    return;
  }
  saveBusy.value = true;
  try {
    const confirmed = await confirmStorageModeSwitch(current.mode, targetMode);
    if (!confirmed) {
      return;
    }
    saveError.value = null;
    const updated = await storageStore.updateStorageSettings(targetMode);
    selectedMode.value = updated.mode;
    ElMessage.success(`存储模式已切换为「${MODE_LABELS[updated.mode]}」`);
  } catch (error) {
    saveError.value = parseStorageConnectionTestError(error, DEFAULT_STORAGE_SAVE_ERROR_MESSAGE);
  } finally {
    saveBusy.value = false;
  }
}

onMounted(() => {
  void loadSettings();
});
</script>

<template>
  <div class="storage-settings-page">
    <div class="page-toolbar">
      <div>
        <h2 class="page-title">系统设置</h2>
        <p class="page-desc">存储设置 · 查看当前上传目标与 OSS 配置就绪信息</p>
      </div>
    </div>

    <el-card v-if="loading" shadow="never" class="state-card page-loading">
      <el-skeleton :rows="7" animated />
    </el-card>

    <el-card v-else-if="loadFailed" shadow="never" class="state-card page-load-error">
      <el-result icon="error" title="加载存储设置失败" :sub-title="loadError">
        <template #extra>
          <el-button type="primary" :loading="storageStore.settingsLoading" @click="loadSettings">
            重试
          </el-button>
        </template>
      </el-result>
    </el-card>

    <template v-else-if="settings">
      <el-alert
        v-if="showOssBlockedAlert"
        type="error"
        show-icon
        :closable="false"
        class="oss-error-banner"
        title="当前存储模式为阿里云 OSS，但 OSS 配置不完整或非法，上传功能暂不可用"
      >
        <div class="oss-error-content">
          <p v-if="settings.oss.missingVariables.length > 0" class="oss-error-line">
            <span class="oss-error-label">缺失的必填变量：</span>
            <span>{{ settings.oss.missingVariables.join('、') }}</span>
          </p>
          <p v-if="settings.oss.issues.length > 0" class="oss-error-line">
            <span class="oss-error-label">配置问题：</span>
            <span>{{ formatIssues(settings.oss.issues) }}</span>
          </p>
          <p class="oss-error-advice">
            处理建议：请在服务器 <code>.env</code> 中补全或修正上述 OSS
            配置并重启服务，或将存储模式切换回「本地磁盘」。
          </p>
        </div>
      </el-alert>

      <el-card shadow="never" class="settings-card mode-card">
        <template #header>
          <div class="card-header">
            <div>
              <h3 class="card-title">当前存储模式</h3>
              <p class="card-desc">选择之后新建上传会话使用的存储目标。</p>
            </div>
            <el-tag
              :type="settings.mode === 'OSS' ? 'warning' : 'success'"
              effect="light"
              class="effective-mode-tag"
            >
              当前生效：{{ MODE_LABELS[settings.mode] }}
            </el-tag>
          </div>
        </template>

        <div class="mode-content">
          <el-radio-group v-model="selectedMode" class="mode-radio-group">
            <el-radio value="LOCAL" border class="mode-radio">本地磁盘</el-radio>
            <el-radio value="OSS" border class="mode-radio">阿里云 OSS</el-radio>
          </el-radio-group>

          <p class="mode-impact-note">
            切换只影响之后新建的上传会话，已有文件与进行中上传不受影响，不会自动迁移或重新上传。
          </p>

          <div class="mode-meta">最后更新：{{ lastUpdatedText }}</div>

          <div class="mode-actions">
            <el-button
              type="primary"
              class="save-mode-button"
              :loading="saving"
              :disabled="saving || !modeChanged"
              @click="handleSaveMode"
            >
              保存
            </el-button>
            <span class="mode-save-hint">
              {{
                modeChanged
                  ? `保存前需二次确认，确认后将切换为「${MODE_LABELS[selectedMode]}」`
                  : '当前已选中生效的存储模式'
              }}
            </span>
          </div>
        </div>

        <el-alert
          v-if="saveError"
          class="test-result save-result save-error"
          type="error"
          show-icon
          :closable="false"
          title="保存存储模式失败，当前生效模式保持不变"
        >
          <div class="test-result-content">
            <p class="test-result-message">{{ saveError.message }}</p>
            <div
              v-if="saveError.code || saveError.step || saveError.ossCode || saveError.requestId"
              class="test-result-meta"
            >
              <span v-if="saveError.code" class="test-result-meta-item test-result-code">
                <span class="meta-label">错误码：</span>
                <code class="meta-value">{{ saveError.code }}</code>
              </span>
              <span v-if="saveError.step" class="test-result-meta-item test-result-step">
                <span class="meta-label">失败步骤：</span>
                <span class="meta-value">{{ getStepLabel(saveError.step) }}</span>
              </span>
              <span v-if="saveError.ossCode" class="test-result-meta-item test-result-oss-code">
                <span class="meta-label">OSS 错误码：</span>
                <code class="meta-value">{{ saveError.ossCode }}</code>
              </span>
              <span v-if="saveError.requestId" class="test-result-meta-item test-result-request-id">
                <span class="meta-label">RequestId：</span>
                <code class="meta-value">{{ saveError.requestId }}</code>
              </span>
            </div>
            <p
              v-if="saveError.missingVariables?.length"
              class="test-result-line test-result-missing"
            >
              <span class="test-result-label">缺失的必填变量：</span>
              <span>{{ saveError.missingVariables.join('、') }}</span>
            </p>
            <div v-if="saveError.issues?.length" class="test-result-line test-result-issues">
              <span class="test-result-label">配置问题：</span>
              <span class="test-result-issues-list">
                <span
                  v-for="issue in saveError.issues"
                  :key="`${issue.variable}:${issue.rule}`"
                  class="test-result-issue"
                >
                  {{ issue.variable }}（{{ issue.rule }}）
                </span>
              </span>
            </div>
          </div>
        </el-alert>
      </el-card>

      <el-card shadow="never" class="settings-card oss-config-card">
        <template #header>
          <div class="card-header">
            <div>
              <h3 class="card-title">OSS 配置就绪信息</h3>
              <p class="card-desc">
                只读信息来自服务器环境变量，仅展示非敏感配置与就绪状态，不包含任何密钥值。
              </p>
            </div>
            <el-tag :type="ossConfigState.type" effect="light" class="oss-config-state-tag">
              OSS 配置：{{ ossConfigState.label }}
            </el-tag>
          </div>
        </template>

        <el-descriptions :column="1" border class="oss-descriptions">
          <el-descriptions-item label="Region">
            <span v-if="settings.oss.snapshot.region" class="config-value">
              {{ settings.oss.snapshot.region }}
            </span>
            <span v-else class="config-empty">未配置</span>
          </el-descriptions-item>

          <el-descriptions-item label="Bucket">
            <span v-if="settings.oss.snapshot.bucket" class="config-value">
              {{ settings.oss.snapshot.bucket }}
            </span>
            <span v-else class="config-empty">未配置</span>
          </el-descriptions-item>

          <el-descriptions-item label="服务端 Endpoint">
            <div class="config-inline endpoint-line">
              <el-tag
                size="small"
                :type="settings.oss.snapshot.serverEndpointType === 'INTERNAL' ? 'warning' : 'info'"
                effect="plain"
              >
                {{ settings.oss.snapshot.serverEndpointType === 'INTERNAL' ? '内网' : '外网' }}
              </el-tag>
              <span v-if="settings.oss.snapshot.serverEndpoint" class="config-value">
                {{ settings.oss.snapshot.serverEndpoint }}
              </span>
              <span v-else class="config-empty">未配置</span>
            </div>
            <div class="field-hint">{{ endpointUsageText }}</div>
            <div class="field-hint">
              浏览器直传与签名 URL 始终使用自定义访问域名，不使用服务端 Endpoint。
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="自定义访问域名">
            <span v-if="settings.oss.snapshot.customDomain" class="config-value">
              {{ settings.oss.snapshot.customDomain }}
            </span>
            <span v-else class="config-empty">未配置</span>
            <div class="field-hint">
              浏览器分片直传使用的 HTTPS 域名；未配置 CDN 时也用于预览与下载签名 URL。
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="预览 / 下载签名域名">
            <div class="config-inline endpoint-line">
              <el-tag
                size="small"
                :type="settings.oss.snapshot.cdnDomain ? 'success' : 'info'"
                effect="plain"
                class="signed-url-source-tag"
              >
                {{ settings.oss.snapshot.cdnDomain ? 'CDN 加速' : 'OSS 直连' }}
              </el-tag>
              <span v-if="settings.oss.snapshot.signedUrlDomain" class="config-value">
                {{ settings.oss.snapshot.signedUrlDomain }}
              </span>
              <span v-else class="config-empty">未配置</span>
            </div>
            <div class="field-hint">
              <template v-if="settings.oss.snapshot.cdnDomain">
                已配置 OSS_CDN_DOMAIN，预览/下载签名 URL 与 302 跳转使用 CDN
                域名；上传仍直传自定义访问域名。
              </template>
              <template v-else>
                未配置 OSS_CDN_DOMAIN，签名 URL 回退自定义访问域名；配置 CDN
                后仅影响预览/下载读取，不影响上传。
              </template>
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="上传前缀">
            <code class="config-code">{{ settings.oss.snapshot.uploadPrefix }}</code>
            <div class="field-hint">对象键前缀，本地开发与生产环境需保持隔离。</div>
          </el-descriptions-item>

          <el-descriptions-item label="AccessKey">
            <div class="config-inline">
              <el-tag
                size="small"
                :type="settings.oss.snapshot.accessKeyConfigured ? 'success' : 'warning'"
                effect="plain"
                class="access-key-status"
              >
                {{ settings.oss.snapshot.accessKeyConfigured ? '已配置' : '未配置' }}
              </el-tag>
              <span class="field-hint">仅显示配置状态，不展示 AccessKey ID / Secret 值。</span>
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="Role ARN">
            <div class="config-inline">
              <el-tag
                size="small"
                :type="
                  settings.oss.snapshot.roleArnConfigured && settings.oss.snapshot.roleArn
                    ? 'success'
                    : 'warning'
                "
                effect="plain"
                class="role-arn-status"
              >
                {{
                  settings.oss.snapshot.roleArnConfigured && settings.oss.snapshot.roleArn
                    ? '已配置'
                    : '未配置'
                }}
              </el-tag>
              <span v-if="settings.oss.snapshot.roleArn" class="config-value role-arn-value">
                {{ settings.oss.snapshot.roleArn }}
              </span>
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="缺失的必填变量">
            <div class="variable-list missing-variables">
              <el-tag
                v-for="variable in settings.oss.missingVariables"
                :key="variable"
                size="small"
                type="danger"
                effect="plain"
                class="variable-tag"
              >
                {{ variable }}
              </el-tag>
              <span v-if="settings.oss.missingVariables.length === 0" class="config-empty">
                无
              </span>
            </div>
          </el-descriptions-item>

          <el-descriptions-item label="配置问题">
            <div class="variable-list issue-list">
              <div
                v-for="issue in settings.oss.issues"
                :key="`${issue.variable}:${issue.rule}`"
                class="issue-item"
              >
                <el-tag size="small" type="warning" effect="plain">{{ issue.variable }}</el-tag>
                <span class="issue-rule">{{ issue.rule }}</span>
              </div>
              <span v-if="settings.oss.issues.length === 0" class="config-empty">无</span>
            </div>
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="settings-card test-connection-card">
        <template #header>
          <div class="card-header">
            <div>
              <h3 class="card-title">测试 OSS 连接</h3>
              <p class="card-desc">
                服务端将校验 OSS 配置、获取短期 STS
                临时凭证，并在上传前缀下创建随机测试对象完成写入、读取与删除检查。
              </p>
            </div>
          </div>
        </template>

        <div class="test-connection-body">
          <div class="test-connection-info">
            <p class="test-connection-note">
              测试只使用随机探针对象并会自动清理，不会创建或修改用户文件与上传会话，也不会改变当前存储模式与生效设置。
            </p>
            <p class="test-connection-note">测试结果仅在当前页面展示，切换页面或刷新后不保留。</p>
          </div>
          <div class="test-connection-actions">
            <el-button
              type="primary"
              plain
              class="test-connection-button"
              :loading="testingConnection"
              :disabled="testingConnection"
              @click="handleTestConnection"
            >
              测试 OSS 连接
            </el-button>
          </div>
        </div>

        <el-alert
          v-if="testResult && testResult.type === 'success'"
          class="test-result test-result-success"
          type="success"
          show-icon
          :closable="false"
          :title="testResult.message"
        >
          <p class="test-result-note">
            已通过配置校验、STS 临时凭证与 Bucket
            读写删探针检查，测试对象已清理；当前存储模式与生效设置未被修改。
          </p>
        </el-alert>

        <el-alert
          v-else-if="testResult"
          class="test-result test-result-error"
          type="error"
          show-icon
          :closable="false"
          title="OSS 连接测试失败"
        >
          <div class="test-result-content">
            <p class="test-result-message">{{ testResult.message }}</p>
            <div
              v-if="
                testResult.code || testResult.step || testResult.ossCode || testResult.requestId
              "
              class="test-result-meta"
            >
              <span v-if="testResult.code" class="test-result-meta-item test-result-code">
                <span class="meta-label">错误码：</span>
                <code class="meta-value">{{ testResult.code }}</code>
              </span>
              <span v-if="testResult.step" class="test-result-meta-item test-result-step">
                <span class="meta-label">失败步骤：</span>
                <span class="meta-value">{{ getStepLabel(testResult.step) }}</span>
              </span>
              <span v-if="testResult.ossCode" class="test-result-meta-item test-result-oss-code">
                <span class="meta-label">OSS 错误码：</span>
                <code class="meta-value">{{ testResult.ossCode }}</code>
              </span>
              <span
                v-if="testResult.requestId"
                class="test-result-meta-item test-result-request-id"
              >
                <span class="meta-label">RequestId：</span>
                <code class="meta-value">{{ testResult.requestId }}</code>
              </span>
            </div>
            <p
              v-if="testResult.missingVariables?.length"
              class="test-result-line test-result-missing"
            >
              <span class="test-result-label">缺失的必填变量：</span>
              <span>{{ testResult.missingVariables.join('、') }}</span>
            </p>
            <div v-if="testResult.issues?.length" class="test-result-line test-result-issues">
              <span class="test-result-label">配置问题：</span>
              <span class="test-result-issues-list">
                <span
                  v-for="issue in testResult.issues"
                  :key="`${issue.variable}:${issue.rule}`"
                  class="test-result-issue"
                >
                  {{ issue.variable }}（{{ issue.rule }}）
                </span>
              </span>
            </div>
          </div>
        </el-alert>
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.storage-settings-page {
  display: flex;
  flex-direction: column;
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

.state-card {
  border-radius: 8px;
}

.state-card :deep(.el-card__body) {
  padding: 24px;
}

.settings-card {
  border-radius: 8px;
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.card-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.card-desc {
  margin: 4px 0 0;
  color: #909399;
  font-size: 13px;
}

.effective-mode-tag,
.oss-config-state-tag {
  flex-shrink: 0;
}

.oss-error-banner {
  border-radius: 8px;
}

.oss-error-content {
  line-height: 1.7;
}

.oss-error-line {
  margin: 0 0 4px;
}

.oss-error-label {
  font-weight: 600;
}

.oss-error-advice {
  margin: 8px 0 0;
}

.oss-error-advice code,
.config-code {
  padding: 1px 5px;
  border-radius: 4px;
  background: #f5f7fa;
  color: #303133;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.mode-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.mode-radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.mode-radio {
  margin-right: 0;
}

.mode-impact-note {
  margin: 0;
  padding: 10px 12px;
  border-left: 3px solid #409eff;
  border-radius: 4px;
  background: #f2f8ff;
  color: #606266;
  font-size: 13px;
  line-height: 1.6;
}

.mode-meta {
  color: #909399;
  font-size: 13px;
}

.mode-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.mode-save-hint {
  color: #909399;
  font-size: 13px;
}

.oss-descriptions :deep(.el-descriptions__label) {
  width: 190px;
  color: #606266;
  font-weight: 500;
  background: #fafafa;
}

.config-value {
  color: #1f2329;
  word-break: break-all;
}

.config-empty {
  color: #a8abb2;
}

.config-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.role-arn-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
}

.field-hint {
  margin-top: 4px;
  color: #909399;
  font-size: 12px;
  line-height: 1.5;
}

.config-inline .field-hint {
  margin-top: 0;
}

.variable-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.issue-list {
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.issue-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.issue-rule {
  color: #606266;
  font-size: 13px;
}

.test-connection-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.test-connection-info {
  flex: 1;
  min-width: 260px;
}

.test-connection-note {
  margin: 0;
  color: #606266;
  font-size: 13px;
  line-height: 1.7;
}

.test-connection-note + .test-connection-note {
  margin-top: 4px;
}

.test-connection-actions {
  flex-shrink: 0;
}

.test-result {
  margin-top: 16px;
  border-radius: 6px;
}

.test-result-content {
  line-height: 1.7;
}

.test-result-message {
  margin: 0;
  word-break: break-word;
}

.test-result-note {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.6;
}

.test-result-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 8px;
  font-size: 12px;
}

.test-result-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.meta-label,
.test-result-label {
  color: #606266;
  font-weight: 600;
}

.meta-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.test-result-line {
  margin: 8px 0 0;
  font-size: 13px;
}

.test-result-issues-list {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
}
</style>
