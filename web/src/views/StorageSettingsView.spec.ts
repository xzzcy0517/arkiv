// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import ElementPlus from 'element-plus';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import type {
  OssConfigIssue,
  OssConfigSnapshot,
  OssRequiredVariable,
  StorageSettingsResponse,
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

import StorageSettingsView from './StorageSettingsView.vue';

/** 仅用于断言页面 HTML 绝不渲染这些测试密钥字符串。 */
const SECRET_ACCESS_KEY_ID = 'LTAI5tTestAccessKeyIdExample123';
const SECRET_ACCESS_KEY_SECRET = 'TestAccessKeySecretValueExample456';

const FULL_SNAPSHOT: OssConfigSnapshot = {
  region: 'oss-cn-shenzhen',
  bucket: 'arkiv-files-prod-7k2m',
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
  useInternalEndpoint: false,
  internalEndpointConfigured: true,
  customDomain: 'https://oss.iwujiang.cc',
  uploadPrefix: 'arkiv/',
  accessKeyConfigured: true,
  roleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
  roleArnConfigured: true,
};

const LOCAL_MODE_NOTE =
  '切换只影响之后新建的上传会话，已有文件与进行中上传不受影响，不会自动迁移或重新上传';

function makeSettings(overrides: Partial<StorageSettingsResponse> = {}): StorageSettingsResponse {
  return {
    mode: 'LOCAL',
    ready: true,
    oss: {
      complete: true,
      valid: true,
      missingVariables: [],
      issues: [],
      snapshot: { ...FULL_SNAPSHOT },
    },
    updatedBy: { id: '1', username: 'admin', displayName: '超级管理员' },
    updatedAt: '2026-12-24T03:00:00.000Z',
    ...overrides,
  };
}

/**
 * 模拟服务端异常地多返回了密钥字段：页面只读取类型中声明的非敏感字段，
 * 不得把任何额外密钥字段渲染到页面 HTML。
 */
function withLeakedSecretFields(settings: StorageSettingsResponse): StorageSettingsResponse {
  return {
    ...settings,
    accessKeyId: SECRET_ACCESS_KEY_ID,
    accessKeySecret: SECRET_ACCESS_KEY_SECRET,
    oss: {
      ...settings.oss,
      accessKeyId: SECRET_ACCESS_KEY_ID,
      accessKeySecret: SECRET_ACCESS_KEY_SECRET,
      snapshot: {
        ...settings.oss.snapshot,
        accessKeyId: SECRET_ACCESS_KEY_ID,
        accessKeySecret: SECRET_ACCESS_KEY_SECRET,
      },
    },
  } as unknown as StorageSettingsResponse;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function mountView(): ReturnType<typeof mount> {
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(StorageSettingsView, {
    global: {
      plugins: [pinia, ElementPlus],
    },
  });
}

function assertNoSecretRendered(wrapper: ReturnType<typeof mount>): void {
  const html = wrapper.html();
  expect(html).not.toContain(SECRET_ACCESS_KEY_ID);
  expect(html).not.toContain(SECRET_ACCESS_KEY_SECRET);
  expect(html).not.toContain('LTAI5t');
  expect(html).not.toContain('SuperSecret');
  expect(wrapper.text()).not.toContain(SECRET_ACCESS_KEY_ID);
  expect(wrapper.text()).not.toContain(SECRET_ACCESS_KEY_SECRET);
}

describe('系统存储设置页面展示', () => {
  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
  });

  it('加载中展示骨架屏，加载完成后展示完整配置与当前生效模式', async () => {
    const pending = deferred<StorageSettingsResponse>();
    mocks.getStorageSettings.mockReturnValueOnce(pending.promise);
    const wrapper = mountView();

    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageSettings).toHaveBeenCalledWith({ skipErrorToast: true });
    expect(wrapper.find('.page-loading').exists()).toBe(true);
    expect(wrapper.find('.el-skeleton').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('当前存储模式');

    pending.resolve(withLeakedSecretFields(makeSettings()));
    await flushPromises();

    expect(wrapper.find('.page-loading').exists()).toBe(false);
    expect(wrapper.find('.page-load-error').exists()).toBe(false);

    const text = wrapper.text();
    expect(text).toContain('系统设置');
    expect(text).toContain('存储设置');
    expect(text).toContain('当前生效：本地磁盘');
    expect(text).toContain('本地磁盘');
    expect(text).toContain('阿里云 OSS');
    expect(text).toContain(LOCAL_MODE_NOTE);
    expect(text).toContain('超级管理员（admin）');

    // 完整 OSS 配置只读区
    expect(text).toContain('Region');
    expect(text).toContain('oss-cn-shenzhen');
    expect(text).toContain('Bucket');
    expect(text).toContain('arkiv-files-prod-7k2m');
    expect(text).toContain('服务端 Endpoint');
    expect(text).toContain('外网');
    expect(text).toContain('https://oss-cn-shenzhen.aliyuncs.com');
    expect(text).toContain(
      '使用外网 Endpoint（OSS_USE_INTERNAL_ENDPOINT=false）；内网 Endpoint 已配置',
    );
    expect(text).toContain('自定义访问域名');
    expect(text).toContain('https://oss.iwujiang.cc');
    expect(text).toContain('上传前缀');
    expect(text).toContain('arkiv/');
    expect(text).toContain('acs:ram::1234567890123456:role/arkiv-oss-upload-role');
    expect(text).toContain('OSS 配置：配置完整');

    expect(wrapper.find('.access-key-status').text()).toBe('已配置');
    expect(wrapper.find('.role-arn-status').text()).toBe('已配置');
    expect(wrapper.find('.missing-variables').text()).toBe('无');
    expect(wrapper.find('.issue-list').text()).toBe('无');
    expect(wrapper.find('.oss-error-banner').exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('LOCAL');

    assertNoSecretRendered(wrapper);
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
  });

  it('当前模式为 OSS 且配置完整时展示阿里云 OSS 当前生效与内网 Endpoint 使用情况', async () => {
    const snapshot: OssConfigSnapshot = {
      ...FULL_SNAPSHOT,
      serverEndpointType: 'INTERNAL',
      serverEndpoint: 'https://oss-cn-shenzhen-internal.aliyuncs.com',
      useInternalEndpoint: true,
      internalEndpointConfigured: true,
    };
    mocks.getStorageSettings.mockResolvedValueOnce(
      withLeakedSecretFields(
        makeSettings({
          mode: 'OSS',
          ready: true,
          oss: {
            complete: true,
            valid: true,
            missingVariables: [],
            issues: [],
            snapshot,
          },
        }),
      ),
    );

    const wrapper = mountView();
    await flushPromises();

    const text = wrapper.text();
    expect(text).toContain('当前生效：阿里云 OSS');
    expect(wrapper.find('.effective-mode-tag .el-tag--warning').exists()).toBe(true);
    expect(text).toContain('内网');
    expect(text).toContain('https://oss-cn-shenzhen-internal.aliyuncs.com');
    expect(text).toContain(
      '使用内网 Endpoint（OSS_USE_INTERNAL_ENDPOINT=true）；内网 Endpoint 已配置',
    );
    expect(text).toContain(LOCAL_MODE_NOTE);
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(wrapper.find('.oss-error-banner').exists()).toBe(false);
    expect(wrapper.find('.oss-config-state-tag').text()).toContain('配置完整');

    assertNoSecretRendered(wrapper);
  });

  it('本地模式下 OSS 配置缺项时展示缺失变量与未配置项，不显示 OSS 异常横幅', async () => {
    const missingVariables: OssRequiredVariable[] = [
      'OSS_REGION',
      'OSS_BUCKET',
      'OSS_ACCESS_KEY_ID',
      'OSS_ACCESS_KEY_SECRET',
    ];
    const snapshot: OssConfigSnapshot = {
      region: null,
      bucket: null,
      serverEndpointType: 'EXTERNAL',
      serverEndpoint: null,
      useInternalEndpoint: false,
      internalEndpointConfigured: false,
      customDomain: null,
      uploadPrefix: 'dev/',
      accessKeyConfigured: false,
      roleArn: null,
      roleArnConfigured: false,
    };
    mocks.getStorageSettings.mockResolvedValueOnce(
      withLeakedSecretFields(
        makeSettings({
          mode: 'LOCAL',
          ready: true,
          updatedBy: null,
          updatedAt: null,
          oss: {
            complete: false,
            valid: true,
            missingVariables,
            issues: [],
            snapshot,
          },
        }),
      ),
    );

    const wrapper = mountView();
    await flushPromises();

    const text = wrapper.text();
    expect(text).toContain('当前生效：本地磁盘');
    expect(text).toContain('尚未切换过存储模式');
    expect(wrapper.find('.oss-error-banner').exists()).toBe(false);
    expect(wrapper.find('.oss-config-state-tag').text()).toContain('配置不完整');
    expect(wrapper.find('.access-key-status').text()).toBe('未配置');
    expect(wrapper.find('.role-arn-status').text()).toBe('未配置');
    expect(wrapper.find('.missing-variables').findAll('.el-tag')).toHaveLength(
      missingVariables.length,
    );
    const missingText = wrapper.find('.missing-variables').text();
    for (const variable of missingVariables) {
      expect(missingText).toContain(variable);
    }
    const descriptionsText = wrapper.find('.oss-descriptions').text();
    expect(descriptionsText).toContain('未配置');
    expect(descriptionsText).toContain('dev/');
    expect(descriptionsText).toContain('内网 Endpoint 未配置');

    assertNoSecretRendered(wrapper);
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
  });

  it('当前模式为 OSS 但配置不完整/非法时显示醒目错误状态与处理建议', async () => {
    const missingVariables: OssRequiredVariable[] = ['OSS_REGION', 'OSS_ACCESS_KEY_SECRET'];
    const issues: OssConfigIssue[] = [
      { variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址且不带结尾 /' },
      { variable: 'OSS_UPLOAD_PREFIX', rule: '不能包含 .. 或控制字符' },
    ];
    const snapshot: OssConfigSnapshot = {
      ...FULL_SNAPSHOT,
      region: null,
      customDomain: null,
      accessKeyConfigured: false,
    };
    mocks.getStorageSettings.mockResolvedValueOnce(
      withLeakedSecretFields(
        makeSettings({
          mode: 'OSS',
          ready: false,
          oss: {
            complete: false,
            valid: false,
            missingVariables,
            issues,
            snapshot,
          },
        }),
      ),
    );

    const wrapper = mountView();
    await flushPromises();

    const banner = wrapper.find('.oss-error-banner');
    expect(banner.exists()).toBe(true);
    expect(banner.find('.el-alert--error').exists()).toBe(true);
    expect(banner.find('[role="alert"]').exists()).toBe(true);
    const bannerText = banner.text();
    expect(bannerText).toContain('当前存储模式为阿里云 OSS');
    expect(bannerText).toContain('配置不完整或非法');
    expect(bannerText).toContain('缺失的必填变量');
    expect(bannerText).toContain('OSS_REGION');
    expect(bannerText).toContain('OSS_ACCESS_KEY_SECRET');
    expect(bannerText).toContain('配置问题');
    expect(bannerText).toContain('OSS_CUSTOM_DOMAIN');
    expect(bannerText).toContain('必须为 HTTPS 地址且不带结尾 /');
    expect(bannerText).toContain('.env');
    expect(bannerText).toContain('补全');
    expect(bannerText).toContain('切换回');
    expect(bannerText).toContain('本地磁盘');

    expect(wrapper.text()).toContain('当前生效：阿里云 OSS');
    expect(wrapper.find('.oss-config-state-tag').text()).toContain('不完整且存在非法项');
    expect(wrapper.find('.access-key-status').text()).toBe('未配置');
    expect(wrapper.find('.issue-list').text()).toContain('OSS_UPLOAD_PREFIX');
    expect(wrapper.find('.issue-list').text()).toContain('不能包含 .. 或控制字符');
    expect(wrapper.find('.missing-variables').text()).toContain('OSS_REGION');
    expect(wrapper.find('.oss-descriptions').text()).toContain('arkiv/');

    assertNoSecretRendered(wrapper);
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
  });

  it('配置存在非法项但无缺失变量时展示非法配置状态与规则', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(
      makeSettings({
        mode: 'OSS',
        ready: false,
        oss: {
          complete: false,
          valid: false,
          missingVariables: [],
          issues: [{ variable: 'OSS_ENDPOINT', rule: '必须为合法的 HTTPS URL' }],
          snapshot: { ...FULL_SNAPSHOT, serverEndpoint: null },
        },
      }),
    );

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.find('.oss-config-state-tag').text()).toContain('存在非法配置');
    const banner = wrapper.find('.oss-error-banner');
    expect(banner.exists()).toBe(true);
    expect(banner.text()).not.toContain('缺失的必填变量');
    expect(banner.text()).toContain('OSS_ENDPOINT');
    expect(banner.text()).toContain('必须为合法的 HTTPS URL');
    expect(wrapper.find('.missing-variables').text()).toBe('无');
    expect(wrapper.find('.issue-list').text()).toContain('OSS_ENDPOINT');
  });

  it.each([
    [true, '已配置'],
    [false, '未配置'],
  ] as const)(
    'AccessKey 已配置=%s 时仅显示「%s」，不渲染响应中的任何密钥值',
    async (accessKeyConfigured, expectedLabel) => {
      const snapshot: OssConfigSnapshot = {
        ...FULL_SNAPSHOT,
        accessKeyConfigured,
        roleArnConfigured: accessKeyConfigured,
        roleArn: accessKeyConfigured ? FULL_SNAPSHOT.roleArn : null,
      };
      mocks.getStorageSettings.mockResolvedValueOnce(
        withLeakedSecretFields(
          makeSettings({
            mode: accessKeyConfigured ? 'OSS' : 'LOCAL',
            ready: true,
            oss: {
              complete: accessKeyConfigured,
              valid: true,
              missingVariables: accessKeyConfigured
                ? []
                : ['OSS_ACCESS_KEY_ID', 'OSS_ACCESS_KEY_SECRET'],
              issues: [],
              snapshot,
            },
          }),
        ),
      );

      const wrapper = mountView();
      await flushPromises();

      expect(wrapper.find('.access-key-status').text()).toBe(expectedLabel);
      expect(wrapper.find('.role-arn-status').text()).toBe(expectedLabel);
      assertNoSecretRendered(wrapper);
      expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
      expect(mocks.testStorageConnection).not.toHaveBeenCalled();
      expect(mocks.getStorageTarget).not.toHaveBeenCalled();
    },
  );

  it('加载失败时展示错误与重试按钮，点击重试进入加载态并重新展示设置', async () => {
    mocks.getStorageSettings.mockRejectedValueOnce(
      new ApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试'),
    );
    const wrapper = mountView();
    await flushPromises();

    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    const errorCard = wrapper.find('.page-load-error');
    expect(errorCard.exists()).toBe(true);
    expect(errorCard.text()).toContain('加载存储设置失败');
    expect(errorCard.text()).toContain('网络异常，请检查网络连接后重试');
    expect(wrapper.find('.page-loading').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('当前存储模式');

    const retryButton = wrapper.findAll('button').find((button) => button.text() === '重试');
    expect(retryButton).toBeDefined();

    const pending = deferred<StorageSettingsResponse>();
    mocks.getStorageSettings.mockReturnValueOnce(pending.promise);
    await retryButton?.trigger('click');
    await flushPromises();

    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.page-loading').exists()).toBe(true);
    expect(wrapper.find('.page-load-error').exists()).toBe(false);

    pending.resolve(makeSettings());
    await flushPromises();

    expect(wrapper.find('.page-loading').exists()).toBe(false);
    expect(wrapper.find('.page-load-error').exists()).toBe(false);
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(wrapper.find('.access-key-status').text()).toBe('已配置');
  });

  it('单选可切换选中项但不直接保存，页面不包含测试连接/保存按钮', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    const buttonTexts = wrapper.findAll('button').map((button) => button.text());
    expect(buttonTexts.some((text) => text.includes('保存'))).toBe(false);
    expect(buttonTexts.some((text) => text.includes('测试 OSS 连接'))).toBe(false);
    expect(buttonTexts.some((text) => text.includes('测试连接'))).toBe(false);

    const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' });
    expect(radioGroup.props('modelValue')).toBe('LOCAL');
    radioGroup.vm.$emit('update:modelValue', 'OSS');
    await flushPromises();

    expect(radioGroup.props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
  });
});
