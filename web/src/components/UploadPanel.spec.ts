// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import { useStorageStore } from '../stores/storage';
import { useUploadStore, type UploadTask } from '../stores/upload';
import { useUserStore } from '../stores/user';
import type {
  OssConfigSnapshot,
  PublicUser,
  StorageSettingsResponse,
  StorageTargetResponse,
} from '../types';

const mocks = vi.hoisted(() => ({
  getStorageSettings: vi.fn(),
  updateStorageSettings: vi.fn(),
  testStorageConnection: vi.fn(),
  getStorageTarget: vi.fn(),
}));

vi.mock('../api/storage', () => ({
  getStorageSettings: (...args: unknown[]) => mocks.getStorageSettings(...args),
  updateStorageSettings: (...args: unknown[]) => mocks.updateStorageSettings(...args),
  testStorageConnection: (...args: unknown[]) => mocks.testStorageConnection(...args),
  getStorageTarget: (...args: unknown[]) => mocks.getStorageTarget(...args),
}));

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), info: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import UploadPanel from './UploadPanel.vue';

const SNAPSHOT: OssConfigSnapshot = {
  region: 'oss-cn-shenzhen',
  bucket: 'arkiv-test-bucket',
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
  useInternalEndpoint: false,
  internalEndpointConfigured: true,
  customDomain: 'https://oss.iwujiang.cc',
  cdnDomain: null,
  signedUrlDomain: 'https://oss.iwujiang.cc',
  uploadPrefix: 'dev/',
  accessKeyConfigured: true,
  roleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
  roleArnConfigured: true,
};

function makeSettings(mode: 'LOCAL' | 'OSS'): StorageSettingsResponse {
  return {
    mode,
    ready: true,
    oss: {
      complete: true,
      valid: true,
      missingVariables: [],
      issues: [],
      snapshot: { ...SNAPSHOT },
    },
    updatedBy: null,
    updatedAt: null,
  };
}

const SUB_ADMIN: PublicUser = {
  id: '2',
  username: 'sub',
  displayName: null,
  role: 'SUB_ADMIN',
};

const stubs = {
  ElBadge: {
    name: 'ElBadge',
    props: ['value', 'hidden', 'max', 'type'],
    template: '<span class="badge"><slot /></span>',
  },
  ElButton: {
    name: 'ElButton',
    props: ['plain', 'disabled', 'loading', 'type', 'link', 'size'],
    emits: ['click'],
    template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
  },
  ElDrawer: {
    name: 'ElDrawer',
    props: ['modelValue', 'title', 'size', 'closeOnClickModal'],
    template: '<div v-if="modelValue" class="drawer-stub"><slot name="header" /><slot /></div>',
  },
  ElEmpty: {
    name: 'ElEmpty',
    props: ['description'],
    template: '<div class="empty-stub">{{ description }}</div>',
  },
  ElProgress: {
    name: 'ElProgress',
    props: ['percentage', 'status', 'strokeWidth', 'showText'],
    template: '<div class="progress-stub" />',
  },
  ElTag: {
    name: 'ElTag',
    props: ['size', 'type', 'effect'],
    template: '<span class="tag-stub"><slot /></span>',
  },
};

const RESUME_NOTICE = '已有未完成的本地上传会话，已继续续传；如需改用 OSS 请先取消该上传任务';
const OSS_UNAVAILABLE_NOTICE = 'OSS 存储暂不可用，请联系超级管理员切换存储方式或补全配置';

function makeUploadTask(overrides: Partial<UploadTask> = {}): UploadTask {
  const lastModified = 1700000000000;
  return {
    id: 'task-1',
    file: new File(['hello'], 'demo.bin', { lastModified }),
    fileName: 'demo.bin',
    size: 5,
    lastModified,
    status: 'uploading',
    fingerprint: '',
    fileHash: '',
    fileCrc64: '',
    hashProgress: 0,
    sessionId: null,
    storageType: null,
    ossSession: null,
    chunkSize: 5,
    totalChunks: 1,
    sessionExpiresAt: null,
    uploadedChunks: [],
    uploadedBytes: 0,
    progress: 50,
    errorMessage: '',
    pendingReportChunks: [],
    retryCount: 0,
    finalName: null,
    resumedSkipped: 0,
    resumeNotice: null,
    retryCompleteSameSession: false,
    createdAt: Date.now(),
    startedAt: null,
    completedAt: null,
    durationMs: null,
    averageBytesPerSecond: null,
    ...overrides,
  };
}

function dispatchBeforeUnload(): Event {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

function mountPanel(
  pinia = createPinia(),
  user: PublicUser | null = null,
): ReturnType<typeof mount> {
  setActivePinia(pinia);
  if (user) {
    useUserStore(pinia).setUser(user);
  }
  return mount(UploadPanel, {
    global: {
      plugins: [pinia],
      stubs,
    },
  });
}

async function openQueue(wrapper: ReturnType<typeof mount>): Promise<void> {
  await wrapper.find('button').trigger('click');
  await flushPromises();
}

describe('上传队列抽屉当前目标展示', () => {
  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it('打开上传队列展示当前目标，切换模式成功后自动刷新', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountPanel();
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();

    await openQueue(wrapper);

    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageTarget).toHaveBeenCalledWith({ skipErrorToast: true });
    expect(wrapper.find('.drawer-target-bar').exists()).toBe(true);
    expect(wrapper.find('.drawer-target-bar').text()).toContain('当前上传目标：');
    expect(wrapper.find('.upload-target-tag').text()).toBe('本地磁盘');
    expect(wrapper.text()).toContain('暂无上传任务');

    const store = useStorageStore();
    mocks.updateStorageSettings.mockResolvedValueOnce(makeSettings('OSS'));
    await store.updateStorageSettings('OSS');
    await flushPromises();

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.text()).not.toContain('本地磁盘');
    expect(mocks.getStorageTarget).toHaveBeenCalledTimes(1);
  });

  it('目标获取失败时队列展示兜底提示，上传队列内容保持可用', async () => {
    mocks.getStorageTarget.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '网络异常'));
    const wrapper = mountPanel();
    await openQueue(wrapper);

    expect(wrapper.find('.upload-target-fallback').text()).toBe('获取失败（不影响上传）');
    expect(wrapper.text()).toContain('暂无上传任务');
  });

  it('子管理员可只读看到当前目标，队列抽屉不出现修改/切换入口', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel(createPinia(), SUB_ADMIN);
    await openQueue(wrapper);

    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
    expect(wrapper.find('a').exists()).toBe(false);
    for (const action of ['修改', '切换', '保存', '系统设置', '存储设置']) {
      expect(wrapper.text()).not.toContain(action);
    }
    expect(wrapper.html()).not.toContain('/settings');
  });

  it('接口异常多返回敏感字段时，队列区域不渲染配置细节或密钥', async () => {
    const leakedFields = {
      bucket: 'arkiv-secret-queue-bucket',
      endpoint: 'https://oss-cn-secret-queue.aliyuncs.com',
      accessKeyId: 'LTAI5tQueueAccessKeyIdMarker',
      accessKeySecret: 'QueueAccessKeySecretMarker',
      securityToken: 'queue-security-token-marker',
    };
    const secretTarget = { mode: 'OSS', ...leakedFields } as unknown as StorageTargetResponse;
    mocks.getStorageTarget.mockResolvedValueOnce(secretTarget);
    const wrapper = mountPanel();
    await openQueue(wrapper);

    const html = wrapper.html();
    for (const marker of Object.values(leakedFields)) {
      expect(html).not.toContain(marker);
    }
    expect(wrapper.find('.upload-target-tag').text()).toBe('阿里云 OSS');
  });

  it('跨存储续传任务展示旧本地会话续传提示文案', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({
        status: 'paused',
        uploadedBytes: 2,
        progress: 40,
        resumedSkipped: 1,
        resumeNotice: RESUME_NOTICE,
      }),
    );

    await openQueue(wrapper);

    expect(wrapper.find('.task-resume-notice').text()).toBe(RESUME_NOTICE);
    wrapper.unmount();
  });

  it('上传成功后不再展示“请先取消”的续传提示', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({
        status: 'success',
        storageType: 'LOCAL',
        progress: 100,
        uploadedBytes: 5,
        resumeNotice: RESUME_NOTICE,
        durationMs: 500,
        averageBytesPerSecond: 10,
      }),
    );

    await openQueue(wrapper);

    expect(wrapper.find('.task-resume-notice').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('请先取消');
    wrapper.unmount();
  });

  it('存在未完成任务时阻止 beforeunload 离开，全部结束或组件卸载后放行', () => {
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);

    uploadStore.tasks.push(makeUploadTask({ status: 'waiting' }));
    for (const status of ['waiting', 'hashing', 'uploading', 'paused', 'merging'] as const) {
      uploadStore.tasks[0]!.status = status;
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true);
    }
    for (const status of ['success', 'error'] as const) {
      uploadStore.tasks[0]!.status = status;
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false);
    }

    uploadStore.tasks[0]!.status = 'uploading';
    wrapper.unmount();
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);
  });
});

describe('上传任务面板存储标签、完成指标与错误提示', () => {
  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it.each([
    ['LOCAL', '本地'],
    ['OSS', 'OSS'],
  ] as const)('任务按 init 返回的 storageType=%s 显示「%s」标签', async (storageType, label) => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({ status: 'uploading', storageType, uploadedBytes: 2, progress: 40 }),
    );

    await openQueue(wrapper);

    const item = wrapper.find('.task-item');
    expect(item.find('.task-storage-tag').text()).toBe(label);
    // 现有状态与进度展示保持不变
    expect(item.find('.task-meta').text()).toContain('上传中');
    expect(item.find('.task-meta').text()).toContain('40%');
    expect(item.find('.task-detail').text()).toContain('已传');
    wrapper.unmount();
  });

  it('init 前无 storageType 不显示标签，不同任务各自展示存储类型', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({ id: 'pending', fileName: 'pending.bin', status: 'hashing' }),
      makeUploadTask({
        id: 'local',
        fileName: 'local.bin',
        status: 'paused',
        storageType: 'LOCAL',
      }),
      makeUploadTask({ id: 'oss', fileName: 'oss.bin', status: 'merging', storageType: 'OSS' }),
    );

    await openQueue(wrapper);

    const items = wrapper.findAll('.task-item');
    expect(items).toHaveLength(3);
    expect(items[0]?.find('.task-storage-tag').exists()).toBe(false);
    expect(items[1]?.find('.task-storage-tag').text()).toBe('本地');
    expect(items[2]?.find('.task-storage-tag').text()).toBe('OSS');
    wrapper.unmount();
  });

  it('任务完成后展示耗时与平均速度，不改变现有进度/状态展示', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    const size = 3 * 1024 * 1024;
    uploadStore.tasks.push(
      makeUploadTask({
        status: 'success',
        storageType: 'OSS',
        size,
        uploadedBytes: size,
        progress: 100,
        finalName: '报告.bin',
        durationMs: 1200,
        averageBytesPerSecond: 2.5 * 1024 * 1024,
        startedAt: 1700000000000,
        completedAt: 1700000001200,
      }),
    );

    await openQueue(wrapper);

    const item = wrapper.find('.task-item');
    expect(item.find('.task-storage-tag').text()).toBe('OSS');
    expect(item.find('.task-name').text()).toBe('报告.bin');
    expect(item.find('.task-meta').text()).toContain('上传成功');
    expect(item.find('.task-meta').text()).toContain('100%');
    expect(item.find('.task-detail').text()).toContain('文件已保存');
    expect(item.find('.task-detail').text()).toContain('3 MB / 3 MB');
    expect(item.find('.task-duration').text()).toBe('耗时 1.2s');
    expect(item.find('.task-speed').text()).toBe('平均速度 2.5 MB/s');
    expect(item.find('.task-stats').text()).toContain('耗时 1.2s');
    expect(item.find('.task-stats').text()).toContain('平均速度 2.5 MB/s');
    wrapper.unmount();
  });

  it('0 字节、0ms 与极短耗时边界展示合理，平均速度为 null 时展示占位符', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({
        id: 'empty',
        fileName: 'empty.bin',
        status: 'success',
        storageType: 'LOCAL',
        size: 0,
        uploadedBytes: 0,
        progress: 100,
        durationMs: 0,
        averageBytesPerSecond: 0,
      }),
      makeUploadTask({
        id: 'zero-ms',
        fileName: 'zero-ms.bin',
        status: 'success',
        storageType: 'OSS',
        size: 1024,
        uploadedBytes: 1024,
        progress: 100,
        durationMs: 0,
        averageBytesPerSecond: null,
      }),
      makeUploadTask({
        id: 'short',
        fileName: 'short.bin',
        status: 'success',
        storageType: 'LOCAL',
        size: 1000,
        uploadedBytes: 1000,
        progress: 100,
        durationMs: 850,
        averageBytesPerSecond: 1176.47,
      }),
    );

    await openQueue(wrapper);

    const items = wrapper.findAll('.task-item');
    expect(items[0]?.find('.task-duration').text()).toBe('耗时 0ms');
    expect(items[0]?.find('.task-speed').text()).toBe('平均速度 0 B/s');
    expect(items[1]?.find('.task-duration').text()).toBe('耗时 0ms');
    expect(items[1]?.find('.task-speed').text()).toBe('平均速度 —');
    expect(items[2]?.find('.task-duration').text()).toBe('耗时 850ms');
    expect(items[2]?.find('.task-speed').text()).toBe('平均速度 1.15 KB/s');
    wrapper.unmount();
  });

  it('未完成任务不展示完成耗时与平均速度', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({
        status: 'uploading',
        storageType: 'LOCAL',
        size: 1024,
        uploadedBytes: 512,
        progress: 50,
        durationMs: 500,
        averageBytesPerSecond: 1000,
      }),
      makeUploadTask({
        id: 'failed',
        fileName: 'failed.bin',
        status: 'error',
        storageType: 'OSS',
        errorMessage: '网络异常',
      }),
    );

    await openQueue(wrapper);

    const items = wrapper.findAll('.task-item');
    expect(items[0]?.find('.task-stats').exists()).toBe(false);
    expect(items[1]?.find('.task-stats').exists()).toBe(false);
    wrapper.unmount();
  });

  it('OSS 存储不可用时任务错误区域展示指定中文提示', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'OSS' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({
        status: 'error',
        storageType: null,
        errorMessage: OSS_UNAVAILABLE_NOTICE,
      }),
    );

    await openQueue(wrapper);

    const item = wrapper.find('.task-item');
    expect(item.find('.task-error').text()).toContain(OSS_UNAVAILABLE_NOTICE);
    expect(item.find('.task-detail').text()).toContain(`失败原因：${OSS_UNAVAILABLE_NOTICE}`);
    const actions = item.find('.task-actions').text();
    expect(actions).toContain('重试');
    expect(actions).toContain('移除');
    wrapper.unmount();
  });

  it('现有暂停/继续/取消/重试/移除/清理已完成操作保持可用', async () => {
    mocks.getStorageTarget.mockResolvedValueOnce({ mode: 'LOCAL' });
    const wrapper = mountPanel();
    const uploadStore = useUploadStore();
    uploadStore.tasks.push(
      makeUploadTask({ id: 'uploading-task', fileName: 'uploading.bin', status: 'uploading' }),
      makeUploadTask({ id: 'paused-task', fileName: 'paused.bin', status: 'paused' }),
      makeUploadTask({ id: 'error-task', fileName: 'error.bin', status: 'error' }),
      makeUploadTask({
        id: 'success-task',
        fileName: 'success.bin',
        status: 'success',
        durationMs: 1000,
        averageBytesPerSecond: 10,
      }),
    );

    await openQueue(wrapper);

    const pauseSpy = vi.spyOn(uploadStore, 'pauseTask').mockImplementation(() => undefined);
    const resumeSpy = vi.spyOn(uploadStore, 'resumeTask').mockImplementation(() => undefined);
    const cancelSpy = vi.spyOn(uploadStore, 'cancelTask').mockResolvedValue(undefined);
    const retrySpy = vi.spyOn(uploadStore, 'retryTask').mockImplementation(() => undefined);
    const removeSpy = vi.spyOn(uploadStore, 'removeTask').mockResolvedValue(undefined);
    const clearSpy = vi.spyOn(uploadStore, 'clearCompleted').mockImplementation(() => undefined);

    const items = wrapper.findAll('.task-item');
    const buttonByText = (item: (typeof items)[number], text: string) => {
      const button = item.findAll('button').find((candidate) => candidate.text() === text);
      expect(button).toBeDefined();
      return button!;
    };

    await buttonByText(items[0]!, '暂停').trigger('click');
    expect(pauseSpy).toHaveBeenCalledWith('uploading-task');
    await buttonByText(items[0]!, '取消').trigger('click');
    expect(cancelSpy).toHaveBeenCalledWith('uploading-task');
    await buttonByText(items[1]!, '继续').trigger('click');
    expect(resumeSpy).toHaveBeenCalledWith('paused-task');
    await buttonByText(items[1]!, '取消').trigger('click');
    expect(cancelSpy).toHaveBeenCalledWith('paused-task');
    await buttonByText(items[2]!, '重试').trigger('click');
    expect(retrySpy).toHaveBeenCalledWith('error-task');
    await buttonByText(items[2]!, '移除').trigger('click');
    expect(removeSpy).toHaveBeenCalledWith('error-task');
    await buttonByText(items[3]!, '移除').trigger('click');
    expect(removeSpy).toHaveBeenCalledWith('success-task');

    const clearButton = wrapper
      .find('.drawer-header')
      .findAll('button')
      .find((candidate) => candidate.text() === '清除已完成');
    expect(clearButton).toBeDefined();
    await clearButton!.trigger('click');
    expect(clearSpy).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});
