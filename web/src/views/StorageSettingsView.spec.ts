// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/http';
import { useStorageStore } from '../stores/storage';
import type {
  OssConfigIssue,
  OssConfigSnapshot,
  OssRequiredVariable,
  StorageConnectionTestResult,
  StorageMode,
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
const SECRET_STS_KEY_ID = 'STS.testTemporaryAccessKeyIdMarker';
const SECRET_SECURITY_TOKEN = 'test-temporary-security-token-marker';
const SECRET_SIGNED_URL = 'signed-url-signature-secret-marker';

const FULL_SNAPSHOT: OssConfigSnapshot = {
  region: 'oss-cn-shenzhen',
  bucket: 'arkiv-files-prod-7k2m',
  serverEndpointType: 'EXTERNAL',
  serverEndpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
  useInternalEndpoint: false,
  internalEndpointConfigured: true,
  customDomain: 'https://oss.iwujiang.cc',
  cdnDomain: null,
  signedUrlDomain: 'https://oss.iwujiang.cc',
  uploadPrefix: 'arkiv/',
  accessKeyConfigured: true,
  roleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
  roleArnConfigured: true,
};

const LOCAL_MODE_NOTE =
  '切换只影响之后新建的上传会话，已有文件与进行中上传不受影响，不会自动迁移或重新上传';

/** 二次确认弹窗必须包含的固定影响说明文案。 */
const SWITCH_CONFIRM_FRAGMENT = '切换只影响之后新建的上传；已有文件与进行中的上传不受影响';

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

function mountView(pinia = createPinia()): ReturnType<typeof mount> {
  setActivePinia(pinia);
  return mount(StorageSettingsView, {
    global: {
      plugins: [pinia, ElementPlus],
    },
  });
}

/** 切换页面模式单选并等待视图更新。 */
async function selectMode(wrapper: ReturnType<typeof mount>, mode: StorageMode): Promise<void> {
  const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' });
  radioGroup.vm.$emit('update:modelValue', mode);
  await flushPromises();
}

/** 模拟二次确认弹窗结果：true 确认，false 取消/关闭。 */
function mockConfirm(isConfirmed: boolean) {
  const spy = vi.spyOn(ElMessageBox, 'confirm');
  if (isConfirmed) {
    spy.mockResolvedValueOnce('confirm' as never);
  } else {
    spy.mockRejectedValueOnce(new Error('cancel'));
  }
  return spy;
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
  let messageCalls: { success: string[]; error: string[] };

  beforeEach(() => {
    mocks.getStorageSettings.mockReset();
    mocks.updateStorageSettings.mockReset();
    mocks.testStorageConnection.mockReset();
    mocks.getStorageTarget.mockReset();
    messageCalls = { success: [], error: [] };
    vi.spyOn(ElMessage, 'success').mockImplementation((options) => {
      messageCalls.success.push(typeof options === 'string' ? options : '');
      return undefined as never;
    });
    vi.spyOn(ElMessage, 'error').mockImplementation((options) => {
      messageCalls.error.push(typeof options === 'string' ? options : '');
      return undefined as never;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
    expect(text).toContain('预览 / 下载签名域名');
    expect(wrapper.find('.signed-url-source-tag').text()).toBe('OSS 直连');
    expect(text).toContain('未配置 OSS_CDN_DOMAIN');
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

  it('配置 OSS_CDN_DOMAIN 时展示 CDN 加速域名与生效签名域名，上传域名保持不变', async () => {
    const snapshot: OssConfigSnapshot = {
      ...FULL_SNAPSHOT,
      cdnDomain: 'https://cdn.iwujiang.cc',
      signedUrlDomain: 'https://cdn.iwujiang.cc',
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
    expect(text).toContain('自定义访问域名');
    expect(text).toContain('https://oss.iwujiang.cc');
    expect(wrapper.find('.signed-url-source-tag').text()).toBe('CDN 加速');
    expect(text).toContain('预览 / 下载签名域名');
    expect(text).toContain('https://cdn.iwujiang.cc');
    expect(text).toContain('已配置 OSS_CDN_DOMAIN');
    expect(text).toContain('上传仍直传自定义访问域名');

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
      cdnDomain: null,
      signedUrlDomain: null,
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
      cdnDomain: null,
      signedUrlDomain: null,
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

  it('单选可切换选中项但不直接保存，仅模式变化时启用保存按钮', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    const buttonTexts = wrapper.findAll('button').map((button) => button.text());
    expect(buttonTexts.some((text) => text.includes('测试 OSS 连接'))).toBe(true);
    const saveButton = wrapper.find('.save-mode-button');
    expect(saveButton.exists()).toBe(true);
    expect(saveButton.text()).toBe('保存');
    expect(saveButton.attributes('disabled')).toBeDefined();

    const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' });
    expect(radioGroup.props('modelValue')).toBe('LOCAL');
    radioGroup.vm.$emit('update:modelValue', 'OSS');
    await flushPromises();

    expect(radioGroup.props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(saveButton.attributes('disabled')).toBeUndefined();
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
  });

  it('点击测试按钮进入 loading 并防重复调用，成功后展示成功状态且不修改设置与单选', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    const settingsSnapshot: unknown = JSON.parse(JSON.stringify(store.settings));
    const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' });
    expect(radioGroup.props('modelValue')).toBe('LOCAL');

    const pending = deferred<StorageConnectionTestResult>();
    mocks.testStorageConnection.mockReturnValueOnce(pending.promise);
    const button = wrapper.find('.test-connection-button');
    expect(button.exists()).toBe(true);
    expect(button.text()).toContain('测试 OSS 连接');

    await button.trigger('click');
    expect(mocks.testStorageConnection).toHaveBeenCalledTimes(1);
    expect(mocks.testStorageConnection).toHaveBeenCalledWith({ skipErrorToast: true });
    expect(store.settingsTesting).toBe(true);
    expect(button.classes()).toContain('is-loading');
    expect(button.attributes('disabled')).toBeDefined();
    expect(wrapper.find('.test-result').exists()).toBe(false);

    // loading 期间重复点击不会重复调用接口
    await button.trigger('click');
    expect(mocks.testStorageConnection).toHaveBeenCalledTimes(1);

    // 测试过程中切换单选：用户选择保留，当前生效值与设置状态不因测试改变
    radioGroup.vm.$emit('update:modelValue', 'OSS');
    await flushPromises();
    expect(radioGroup.props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(store.settings).toEqual(settingsSnapshot);
    expect(store.targetMode).toBe('LOCAL');
    expect(store.target).toEqual({ mode: 'LOCAL' });

    pending.resolve({ success: true, message: 'OSS 连接测试成功' });
    await flushPromises();

    expect(store.settingsTesting).toBe(false);
    expect(button.classes()).not.toContain('is-loading');
    expect(button.attributes('disabled')).toBeUndefined();
    const successAlert = wrapper.find('.test-result-success');
    expect(successAlert.exists()).toBe(true);
    expect(wrapper.find('.test-result-error').exists()).toBe(false);
    expect(successAlert.text()).toContain('OSS 连接测试成功');
    expect(successAlert.text()).toContain('当前存储模式与生效设置未被修改');
    expect(messageCalls.success).toEqual(['OSS 连接测试成功']);
    expect(messageCalls.error).toEqual([]);

    // 测试完成后单选仍为用户选择，当前生效值、设置与上传目标均未被测试修改
    expect(radioGroup.props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(store.settings).toEqual(settingsSnapshot);
    expect(store.targetMode).toBe('LOCAL');
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
  });

  it('测试失败展示接口中文原因、错误码、失败步骤与 RequestId，并保持原设置与单选不变', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    const settingsSnapshot: unknown = JSON.parse(JSON.stringify(store.settings));
    const radioGroup = wrapper.findComponent({ name: 'ElRadioGroup' });
    radioGroup.vm.$emit('update:modelValue', 'OSS');
    await flushPromises();

    const pending = deferred<StorageConnectionTestResult>();
    mocks.testStorageConnection.mockReturnValueOnce(pending.promise);
    const button = wrapper.find('.test-connection-button');
    await button.trigger('click');
    expect(button.classes()).toContain('is-loading');
    expect(button.attributes('disabled')).toBeDefined();
    pending.reject(
      new ApiError(
        'OSS_UPLOAD_FAILED',
        '写入 OSS 探针对象失败，请检查 OSS 写入权限或网络后重试（错误码：AccessDenied，RequestId：probe-put-req-001）',
        502,
        {
          step: 'write',
          ossCode: 'AccessDenied',
          requestId: 'probe-put-req-001',
        },
      ),
    );
    await flushPromises();

    const errorAlert = wrapper.find('.test-result-error');
    expect(errorAlert.exists()).toBe(true);
    expect(wrapper.find('.test-result-success').exists()).toBe(false);
    expect(errorAlert.text()).toContain('OSS 连接测试失败');
    expect(errorAlert.text()).toContain('写入 OSS 探针对象失败，请检查 OSS 写入权限或网络后重试');
    expect(errorAlert.find('.test-result-code').text()).toContain('OSS_UPLOAD_FAILED');
    expect(errorAlert.find('.test-result-step').text()).toContain('写入探针对象');
    expect(errorAlert.find('.test-result-oss-code').text()).toContain('AccessDenied');
    expect(errorAlert.find('.test-result-request-id').text()).toContain('probe-put-req-001');

    expect(store.settingsTesting).toBe(false);
    expect(button.classes()).not.toContain('is-loading');
    expect(radioGroup.props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(store.settings).toEqual(settingsSnapshot);
    expect(store.targetMode).toBe('LOCAL');
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
    // 失败走页面内展示，跳过全局 Toast，避免重复提示
    expect(messageCalls.success).toEqual([]);
    expect(messageCalls.error).toEqual([]);
  });

  it('配置缺失失败时展示缺失变量名与配置问题，且不渲染任何密钥或未知详情字段', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    mocks.testStorageConnection.mockRejectedValueOnce(
      new ApiError(
        'STORAGE_NOT_CONFIGURED',
        'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
        503,
        {
          missingVariables: ['OSS_REGION', 'OSS_ACCESS_KEY_SECRET'],
          issues: [{ variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址且不带结尾 /' }],
          accessKeyId: SECRET_ACCESS_KEY_ID,
          accessKeySecret: SECRET_ACCESS_KEY_SECRET,
          securityToken: SECRET_SECURITY_TOKEN,
          signedUrl: `https://oss.iwujiang.cc/dev/x?Signature=${SECRET_SIGNED_URL}`,
        },
      ),
    );
    await wrapper.find('.test-connection-button').trigger('click');
    await flushPromises();

    const errorAlert = wrapper.find('.test-result-error');
    expect(errorAlert.exists()).toBe(true);
    expect(errorAlert.text()).toContain('OSS 存储配置不完整或无效，请检查服务器环境变量配置');
    expect(errorAlert.find('.test-result-code').text()).toContain('STORAGE_NOT_CONFIGURED');
    expect(errorAlert.find('.test-result-missing').text()).toContain('OSS_REGION');
    expect(errorAlert.find('.test-result-missing').text()).toContain('OSS_ACCESS_KEY_SECRET');
    expect(errorAlert.find('.test-result-issues').text()).toContain('OSS_CUSTOM_DOMAIN');
    expect(errorAlert.find('.test-result-issues').text()).toContain(
      '必须为 HTTPS 地址且不带结尾 /',
    );
    expect(errorAlert.find('.test-result-oss-code').exists()).toBe(false);
    expect(errorAlert.find('.test-result-request-id').exists()).toBe(false);
    expect(wrapper.find('.test-result-success').exists()).toBe(false);

    const html = wrapper.html();
    for (const marker of [
      SECRET_ACCESS_KEY_ID,
      SECRET_ACCESS_KEY_SECRET,
      SECRET_SECURITY_TOKEN,
      SECRET_SIGNED_URL,
      'OSSAccessKeyId',
      'Signature=',
    ]) {
      expect(html).not.toContain(marker);
    }
    expect(messageCalls.error).toEqual([]);
  });

  it('兼容 details.RequestId 大写字段，并对消息与详情中的凭证/签名做脱敏', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    const rawMessage =
      '获取 OSS 临时凭证失败，请稍后重试（RequestId：sts-req-upper-001；' +
      `AccessKeyId=${SECRET_ACCESS_KEY_ID}；AccessKeySecret=${SECRET_ACCESS_KEY_SECRET}；` +
      `SecurityToken=${SECRET_SECURITY_TOKEN}；` +
      `url=https://oss.iwujiang.cc/dev/object?OSSAccessKeyId=${SECRET_STS_KEY_ID}&Signature=${SECRET_SIGNED_URL}）`;
    mocks.testStorageConnection.mockRejectedValueOnce(
      new ApiError('OSS_STS_FAILED', rawMessage, 502, {
        RequestId: 'sts-req-upper-001',
        OSSCode: 'InvalidAccessKeyId',
        step: 'sts',
        accessKeyId: SECRET_ACCESS_KEY_ID,
        accessKeySecret: SECRET_ACCESS_KEY_SECRET,
        securityToken: SECRET_SECURITY_TOKEN,
        signedUrl: `https://oss.iwujiang.cc/dev/object?Signature=${SECRET_SIGNED_URL}`,
      }),
    );
    await wrapper.find('.test-connection-button').trigger('click');
    await flushPromises();

    const errorAlert = wrapper.find('.test-result-error');
    expect(errorAlert.exists()).toBe(true);
    expect(errorAlert.text()).toContain('获取 OSS 临时凭证失败，请稍后重试');
    expect(errorAlert.find('.test-result-code').text()).toContain('OSS_STS_FAILED');
    expect(errorAlert.find('.test-result-step').text()).toContain('STS 临时凭证');
    expect(errorAlert.find('.test-result-oss-code').text()).toContain('InvalidAccessKeyId');
    expect(errorAlert.find('.test-result-request-id').text()).toContain('sts-req-upper-001');
    expect(errorAlert.text()).toContain('sts-req-upper-001');

    const html = wrapper.html();
    for (const marker of [
      SECRET_ACCESS_KEY_ID,
      SECRET_ACCESS_KEY_SECRET,
      SECRET_STS_KEY_ID,
      SECRET_SECURITY_TOKEN,
      SECRET_SIGNED_URL,
      'OSSAccessKeyId',
      'Signature=',
    ]) {
      expect(html).not.toContain(marker);
    }
  });

  it('失败后再次测试会清除旧结果并在 loading 期间展示加载态，成功后展示成功状态', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    mocks.testStorageConnection.mockRejectedValueOnce(
      new ApiError('OSS_STS_FAILED', '获取 OSS 临时凭证失败，请稍后重试', 502),
    );
    const button = wrapper.find('.test-connection-button');
    await button.trigger('click');
    await flushPromises();
    expect(wrapper.find('.test-result-error').exists()).toBe(true);
    expect(wrapper.find('.test-result-success').exists()).toBe(false);

    const pending = deferred<StorageConnectionTestResult>();
    mocks.testStorageConnection.mockReturnValueOnce(pending.promise);
    await button.trigger('click');
    expect(mocks.testStorageConnection).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.test-result').exists()).toBe(false);
    expect(button.classes()).toContain('is-loading');

    pending.resolve({ success: true, message: 'OSS 连接测试成功' });
    await flushPromises();
    expect(wrapper.find('.test-result-error').exists()).toBe(false);
    expect(wrapper.find('.test-result-success').exists()).toBe(true);
    expect(messageCalls.success).toEqual(['OSS 连接测试成功']);
    expect(messageCalls.error).toEqual([]);
  });

  it('测试结果仅保存在页面本地状态，重新进入页面后不保留', async () => {
    const pinia = createPinia();
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView(pinia);
    await flushPromises();

    mocks.testStorageConnection.mockResolvedValueOnce({
      success: true,
      message: 'OSS 连接测试成功',
    });
    await wrapper.find('.test-connection-button').trigger('click');
    await flushPromises();
    expect(wrapper.find('.test-result-success').exists()).toBe(true);

    const store = useStorageStore();
    expect(JSON.stringify(store.$state)).not.toContain('OSS 连接测试成功');
    wrapper.unmount();

    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const remounted = mountView(pinia);
    await flushPromises();
    expect(remounted.find('.test-result').exists()).toBe(false);
    expect(remounted.find('.test-result-success').exists()).toBe(false);
    expect(remounted.find('.test-result-error').exists()).toBe(false);
    expect(remounted.find('.test-connection-button').classes()).not.toContain('is-loading');
  });

  it('未改变模式时保存按钮禁用，点击不弹窗也不请求接口', async () => {
    const confirmSpy = vi.spyOn(ElMessageBox, 'confirm');
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();

    const saveButton = wrapper.find('.save-mode-button');
    expect(saveButton.attributes('disabled')).toBeDefined();
    await saveButton.trigger('click');
    await flushPromises();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(messageCalls.success).toEqual([]);
    expect(messageCalls.error).toEqual([]);
  });

  it('选择 OSS 点击保存弹出二次确认，取消后不请求接口且保持原状态', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    const settingsSnapshot: unknown = JSON.parse(JSON.stringify(store.settings));
    await selectMode(wrapper, 'OSS');
    const confirmSpy = mockConfirm(false);

    const saveButton = wrapper.find('.save-mode-button');
    expect(saveButton.attributes('disabled')).toBeUndefined();
    await saveButton.trigger('click');
    await flushPromises();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const [message, title, options] = confirmSpy.mock.calls[0] as unknown as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect(message).toContain(SWITCH_CONFIRM_FRAGMENT);
    expect(message).toContain('本地磁盘');
    expect(message).toContain('阿里云 OSS');
    expect(message).toContain('校验失败时保持当前生效模式不变');
    expect(title).toBe('确认切换存储模式');
    expect(options).toMatchObject({
      confirmButtonText: '确认切换',
      cancelButtonText: '取消',
      type: 'warning',
    });

    expect(mocks.updateStorageSettings).not.toHaveBeenCalled();
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
    expect(store.settings).toEqual(settingsSnapshot);
    expect(store.settingsSaving).toBe(false);
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(store.targetMode).toBe('LOCAL');
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(saveButton.classes()).not.toContain('is-loading');
    expect(saveButton.attributes('disabled')).toBeUndefined();
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(messageCalls.success).toEqual([]);
    expect(messageCalls.error).toEqual([]);
  });

  it('确认切换 OSS 后调用更新接口，loading 防重复，成功后更新设置与上传目标并提示成功', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    await selectMode(wrapper, 'OSS');
    const confirmSpy = mockConfirm(true);

    const pending = deferred<StorageSettingsResponse>();
    mocks.updateStorageSettings.mockReturnValueOnce(pending.promise);
    const saveButton = wrapper.find('.save-mode-button');
    await saveButton.trigger('click');
    await flushPromises();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const confirmMessage = confirmSpy.mock.calls[0][0] as unknown as string;
    expect(confirmMessage).toContain(SWITCH_CONFIRM_FRAGMENT);
    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.updateStorageSettings).toHaveBeenCalledWith('OSS', { skipErrorToast: true });
    expect(store.settingsSaving).toBe(true);
    expect(saveButton.classes()).toContain('is-loading');
    expect(saveButton.attributes('disabled')).toBeDefined();

    // loading 期间重复点击不会再次弹窗或请求接口
    await saveButton.trigger('click');
    await flushPromises();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(1);

    const updatedSettings = makeSettings({
      mode: 'OSS',
      ready: true,
      updatedBy: { id: '2', username: 'root', displayName: '新管理员' },
      updatedAt: '2026-12-24T04:30:00.000Z',
    });
    pending.resolve(updatedSettings);
    await flushPromises();

    expect(store.settingsSaving).toBe(false);
    expect(store.settings).toEqual(updatedSettings);
    expect(store.target).toEqual({ mode: 'OSS' });
    expect(store.targetMode).toBe('OSS');
    expect(saveButton.classes()).not.toContain('is-loading');
    expect(saveButton.attributes('disabled')).toBeDefined();
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：阿里云 OSS');
    expect(wrapper.find('.mode-meta').text()).toContain('新管理员（root）');
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(wrapper.find('.oss-error-banner').exists()).toBe(false);
    expect(messageCalls.success).toEqual(['存储模式已切换为「阿里云 OSS」']);
    expect(messageCalls.error).toEqual([]);
    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageTarget).not.toHaveBeenCalled();
  });

  it('当前为 OSS 且配置缺失时仍可切回本地，前端不阻断且不调用测试连接接口', async () => {
    const incompleteSettings = makeSettings({
      mode: 'OSS',
      ready: false,
      oss: {
        complete: false,
        valid: false,
        missingVariables: ['OSS_REGION'],
        issues: [],
        snapshot: { ...FULL_SNAPSHOT, region: null },
      },
    });
    mocks.getStorageSettings.mockResolvedValueOnce(incompleteSettings);
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    expect(wrapper.find('.oss-error-banner').exists()).toBe(true);

    await selectMode(wrapper, 'LOCAL');
    const confirmSpy = mockConfirm(true);
    const localSettings = makeSettings({
      mode: 'LOCAL',
      ready: true,
      oss: incompleteSettings.oss,
      updatedBy: { id: '1', username: 'admin', displayName: '超级管理员' },
      updatedAt: '2026-12-24T05:00:00.000Z',
    });
    mocks.updateStorageSettings.mockResolvedValueOnce(localSettings);

    const saveButton = wrapper.find('.save-mode-button');
    expect(saveButton.attributes('disabled')).toBeUndefined();
    await saveButton.trigger('click');
    await flushPromises();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const confirmMessage = confirmSpy.mock.calls[0][0] as unknown as string;
    expect(confirmMessage).toContain(SWITCH_CONFIRM_FRAGMENT);
    expect(confirmMessage).toContain('阿里云 OSS');
    expect(confirmMessage).toContain('本地磁盘');
    expect(confirmMessage).toContain('无需校验 OSS 配置与连接');
    expect(mocks.testStorageConnection).not.toHaveBeenCalled();
    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(1);
    expect(mocks.updateStorageSettings).toHaveBeenCalledWith('LOCAL', { skipErrorToast: true });

    expect(store.settings).toEqual(localSettings);
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(store.targetMode).toBe('LOCAL');
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('LOCAL');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(wrapper.find('.oss-error-banner').exists()).toBe(false);
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(messageCalls.success).toEqual(['存储模式已切换为「本地磁盘」']);
    expect(messageCalls.error).toEqual([]);
  });

  it('保存 OSS 失败（配置缺失）时保持原生效模式，页面内展示脱敏错误且不重复 Toast', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    const settingsSnapshot: unknown = JSON.parse(JSON.stringify(store.settings));
    await selectMode(wrapper, 'OSS');
    mockConfirm(true);
    mocks.updateStorageSettings.mockRejectedValueOnce(
      new ApiError(
        'STORAGE_NOT_CONFIGURED',
        'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
        503,
        {
          step: 'config',
          missingVariables: ['OSS_REGION', 'OSS_ACCESS_KEY_SECRET'],
          issues: [{ variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址且不带结尾 /' }],
          accessKeyId: SECRET_ACCESS_KEY_ID,
          accessKeySecret: SECRET_ACCESS_KEY_SECRET,
          securityToken: SECRET_SECURITY_TOKEN,
          signedUrl: `https://oss.iwujiang.cc/dev/x?Signature=${SECRET_SIGNED_URL}`,
        },
      ),
    );

    const saveButton = wrapper.find('.save-mode-button');
    await saveButton.trigger('click');
    await flushPromises();

    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(1);
    const errorAlert = wrapper.find('.save-error');
    expect(errorAlert.exists()).toBe(true);
    expect(errorAlert.text()).toContain('保存存储模式失败，当前生效模式保持不变');
    expect(errorAlert.text()).toContain('OSS 存储配置不完整或无效，请检查服务器环境变量配置');
    expect(errorAlert.find('.test-result-code').text()).toContain('STORAGE_NOT_CONFIGURED');
    expect(errorAlert.find('.test-result-step').text()).toContain('配置校验');
    expect(errorAlert.find('.test-result-missing').text()).toContain('OSS_REGION');
    expect(errorAlert.find('.test-result-missing').text()).toContain('OSS_ACCESS_KEY_SECRET');
    expect(errorAlert.find('.test-result-issues').text()).toContain('OSS_CUSTOM_DOMAIN');
    expect(errorAlert.find('.test-result-issues').text()).toContain(
      '必须为 HTTPS 地址且不带结尾 /',
    );

    expect(store.settingsSaving).toBe(false);
    expect(saveButton.classes()).not.toContain('is-loading');
    expect(saveButton.attributes('disabled')).toBeUndefined();
    expect(store.settings).toEqual(settingsSnapshot);
    expect(store.target).toEqual({ mode: 'LOCAL' });
    expect(store.targetMode).toBe('LOCAL');
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    // 失败走页面内展示，跳过全局 Toast，避免重复提示
    expect(messageCalls.success).toEqual([]);
    expect(messageCalls.error).toEqual([]);

    const html = wrapper.html();
    for (const marker of [
      SECRET_ACCESS_KEY_ID,
      SECRET_ACCESS_KEY_SECRET,
      SECRET_SECURITY_TOKEN,
      SECRET_SIGNED_URL,
      'OSSAccessKeyId',
      'Signature=',
    ]) {
      expect(html).not.toContain(marker);
    }

    // 改选回与生效值一致的模式后清除旧错误并禁用保存
    await selectMode(wrapper, 'LOCAL');
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(saveButton.attributes('disabled')).toBeDefined();
    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(1);
  });

  it('保存 OSS 失败（STS 失败）展示步骤与 RequestId，重试确认后成功切换并清除错误', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    await selectMode(wrapper, 'OSS');
    const confirmSpy = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never);

    const rawMessage =
      '获取 OSS 临时凭证失败，请稍后重试（RequestId：sts-req-save-001；' +
      `AccessKeyId=${SECRET_ACCESS_KEY_ID}；AccessKeySecret=${SECRET_ACCESS_KEY_SECRET}；` +
      `SecurityToken=${SECRET_SECURITY_TOKEN}）`;
    mocks.updateStorageSettings.mockRejectedValueOnce(
      new ApiError('OSS_STS_FAILED', rawMessage, 502, {
        step: 'sts',
        ossCode: 'InvalidAccessKeyId',
        requestId: 'sts-req-save-001',
        accessKeyId: SECRET_ACCESS_KEY_ID,
        accessKeySecret: SECRET_ACCESS_KEY_SECRET,
        securityToken: SECRET_SECURITY_TOKEN,
      }),
    );

    const saveButton = wrapper.find('.save-mode-button');
    await saveButton.trigger('click');
    await flushPromises();

    const errorAlert = wrapper.find('.save-error');
    expect(errorAlert.exists()).toBe(true);
    expect(errorAlert.text()).toContain('获取 OSS 临时凭证失败，请稍后重试');
    expect(errorAlert.find('.test-result-code').text()).toContain('OSS_STS_FAILED');
    expect(errorAlert.find('.test-result-step').text()).toContain('STS 临时凭证');
    expect(errorAlert.find('.test-result-oss-code').text()).toContain('InvalidAccessKeyId');
    expect(errorAlert.find('.test-result-request-id').text()).toContain('sts-req-save-001');
    const failureHtml = wrapper.html();
    for (const marker of [SECRET_ACCESS_KEY_ID, SECRET_ACCESS_KEY_SECRET, SECRET_SECURITY_TOKEN]) {
      expect(failureHtml).not.toContain(marker);
    }
    expect(messageCalls.error).toEqual([]);
    expect(store.settings).toEqual(makeSettings());
    expect(store.targetMode).toBe('LOCAL');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');

    // 失败后再次保存：重新二次确认并重试成功，清除错误提示
    const updatedSettings = makeSettings({ mode: 'OSS', ready: true });
    mocks.updateStorageSettings.mockResolvedValueOnce(updatedSettings);
    await saveButton.trigger('click');
    await flushPromises();

    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(mocks.updateStorageSettings).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.save-error').exists()).toBe(false);
    expect(wrapper.text()).toContain('当前生效：阿里云 OSS');
    expect(store.settings).toEqual(updatedSettings);
    expect(store.target).toEqual({ mode: 'OSS' });
    expect(store.targetMode).toBe('OSS');
    expect(messageCalls.success).toEqual(['存储模式已切换为「阿里云 OSS」']);
    expect(messageCalls.error).toEqual([]);
  });

  it('保存失败且无法解析接口原因时展示兜底中文错误并保留原模式', async () => {
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView();
    await flushPromises();
    const store = useStorageStore();
    await selectMode(wrapper, 'OSS');
    mockConfirm(true);
    mocks.updateStorageSettings.mockRejectedValueOnce(undefined);

    const saveButton = wrapper.find('.save-mode-button');
    await saveButton.trigger('click');
    await flushPromises();

    const errorAlert = wrapper.find('.save-error');
    expect(errorAlert.exists()).toBe(true);
    expect(errorAlert.text()).toContain('保存存储模式失败，请稍后重试');
    expect(errorAlert.find('.test-result-code').exists()).toBe(false);
    expect(store.settings).toEqual(makeSettings());
    expect(store.settingsSaving).toBe(false);
    expect(store.targetMode).toBe('LOCAL');
    expect(wrapper.text()).toContain('当前生效：本地磁盘');
    expect(wrapper.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(messageCalls.success).toEqual([]);
    expect(messageCalls.error).toEqual([]);
  });

  it('成功切换后重新进入页面（刷新）以服务端返回的设置与目标为准', async () => {
    const pinia = createPinia();
    mocks.getStorageSettings.mockResolvedValueOnce(makeSettings());
    const wrapper = mountView(pinia);
    await flushPromises();
    await selectMode(wrapper, 'OSS');
    mockConfirm(true);
    const ossSettings = makeSettings({ mode: 'OSS', ready: true });
    mocks.updateStorageSettings.mockResolvedValueOnce(ossSettings);
    await wrapper.find('.save-mode-button').trigger('click');
    await flushPromises();
    expect(useStorageStore().targetMode).toBe('OSS');
    wrapper.unmount();

    // 模拟刷新：新 Pinia 实例仅依据服务端 GET 响应恢复状态
    const refreshedPinia = createPinia();
    mocks.getStorageSettings.mockResolvedValueOnce(ossSettings);
    const refreshed = mountView(refreshedPinia);
    await flushPromises();

    expect(mocks.getStorageSettings).toHaveBeenCalledTimes(2);
    expect(refreshed.findComponent({ name: 'ElRadioGroup' }).props('modelValue')).toBe('OSS');
    expect(refreshed.text()).toContain('当前生效：阿里云 OSS');
    expect(refreshed.find('.save-mode-button').attributes('disabled')).toBeDefined();
    const refreshedStore = useStorageStore();
    expect(refreshedStore.settings).toEqual(ossSettings);
    expect(refreshedStore.target).toEqual({ mode: 'OSS' });
    expect(refreshedStore.targetMode).toBe('OSS');
  });
});
