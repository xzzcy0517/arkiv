import type {
  StorageConnectionTestResult,
  StorageMode,
  StorageSettingsResponse,
  StorageTargetResponse,
} from '../types';
import { get, post, put } from './http';

/** 更新存储模式请求体（与后端 `PUT /api/settings/storage` 请求结构一致）。 */
export interface UpdateStorageModePayload {
  mode: StorageMode;
}

export interface StorageApiOptions {
  /**
   * 跳过全局错误 Toast（由调用方自行展示错误，避免重复提示）。
   * 默认 false：沿用统一错误拦截器提示。
   */
  skipErrorToast?: boolean;
}

/**
 * 查询当前存储设置、非敏感 OSS 配置就绪快照与最后更新信息。
 * 仅超级管理员可调用；返回内容不包含任何密钥。
 */
export function getStorageSettings(options?: StorageApiOptions): Promise<StorageSettingsResponse> {
  return get<StorageSettingsResponse>('/settings/storage', {
    skipErrorToast: options?.skipErrorToast,
  });
}

/**
 * 切换当前存储模式（LOCAL | OSS）。
 * 切 OSS 前服务端会执行配置校验、STS AssumeRole 与 Bucket 探针读写删，
 * 失败不修改原设置并返回统一错误体；成功后返回最新设置。
 */
export function updateStorageSettings(
  mode: StorageMode,
  options?: StorageApiOptions,
): Promise<StorageSettingsResponse> {
  const payload: UpdateStorageModePayload = { mode };
  return put<StorageSettingsResponse>('/settings/storage', payload, {
    skipErrorToast: options?.skipErrorToast,
  });
}

/**
 * 测试 OSS 连接：校验配置、短期 STS AssumeRole、Bucket 探针读写删并确保清理。
 * 成功返回 `{ success: true, message }`；失败抛出统一 ApiError（可含安全错误码/RequestId）。
 */
export function testStorageConnection(
  options?: StorageApiOptions,
): Promise<StorageConnectionTestResult> {
  return post<StorageConnectionTestResult>('/settings/storage/test', undefined, {
    skipErrorToast: options?.skipErrorToast,
  });
}

/**
 * 只读查询当前上传目标（任意已登录管理员可调用）。
 * 响应仅包含 `{ mode }`，不包含任何 OSS 配置细节。
 */
export function getStorageTarget(options?: StorageApiOptions): Promise<StorageTargetResponse> {
  return get<StorageTargetResponse>('/storage/target', {
    skipErrorToast: options?.skipErrorToast,
  });
}
