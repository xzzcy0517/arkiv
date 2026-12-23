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
