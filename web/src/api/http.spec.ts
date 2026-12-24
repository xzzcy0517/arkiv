// @vitest-environment jsdom
import { AxiosError, AxiosHeaders, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const messageMock = vi.fn();
vi.mock('element-plus', () => ({
  ElMessage: (options: unknown) => messageMock(options),
}));

import { ApiError, get, http, notifyUnauthorized, setUnauthorizedHandler } from './http';

function failureResponse(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown,
): AxiosResponse {
  return {
    data,
    status,
    statusText: 'ERROR',
    headers: {},
    config,
  };
}

describe('HTTP 请求层', () => {
  const originalAdapter = http.defaults.adapter;
  const unauthorized = vi.fn();

  beforeEach(() => {
    messageMock.mockReset();
    unauthorized.mockReset();
    setUnauthorizedHandler(unauthorized);
  });

  afterEach(() => {
    http.defaults.adapter = originalAdapter;
    setUnauthorizedHandler(null);
  });

  it('解析统一错误体并映射中文消息与 ApiError', async () => {
    http.defaults.adapter = (config) => {
      const normalized = config as InternalAxiosRequestConfig;
      const response = failureResponse(normalized, 409, {
        code: 'CONFLICT',
        message: '用户名已存在',
        details: [{ field: 'username' }],
      });
      return Promise.reject(
        new AxiosError('Request failed', 'ERR_BAD_REQUEST', normalized, null, response),
      );
    };
    await expect(get('/admins')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'CONFLICT',
      message: '用户名已存在',
      status: 409,
      details: [{ field: 'username' }],
    });
    expect(messageMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', message: '用户名已存在', grouping: true }),
    );
    expect(unauthorized).not.toHaveBeenCalled();
  });

  it('401 触发统一跳转处理；skipErrorToast/skipAuthRedirect 可关闭提示与跳转', async () => {
    http.defaults.adapter = (config) => {
      const normalized = config as InternalAxiosRequestConfig;
      const response = failureResponse(normalized, 401, {
        code: 'UNAUTHENTICATED',
        message: '请先登录',
      });
      return Promise.reject(
        new AxiosError('Request failed', 'ERR_BAD_REQUEST', normalized, null, response),
      );
    };
    await expect(get('/files')).rejects.toBeInstanceOf(ApiError);
    expect(unauthorized).toHaveBeenCalledTimes(1);
    expect(messageMock).toHaveBeenCalledTimes(1);

    messageMock.mockReset();
    unauthorized.mockReset();
    await expect(
      get('/auth/me', { skipErrorToast: true, skipAuthRedirect: true }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(messageMock).not.toHaveBeenCalled();
    expect(unauthorized).not.toHaveBeenCalled();
  });

  it('notifyUnauthorized 主动触发已注册的登录失效处理', () => {
    notifyUnauthorized();
    expect(unauthorized).toHaveBeenCalledTimes(1);

    setUnauthorizedHandler(null);
    expect(() => notifyUnauthorized()).not.toThrow();
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });

  it('网络异常与超时返回中文提示', async () => {
    http.defaults.adapter = (config) => {
      const normalized = config as InternalAxiosRequestConfig;
      return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', normalized));
    };
    await expect(get('/files')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: '网络异常，请检查网络连接后重试',
    });

    http.defaults.adapter = (config) => {
      const normalized = config as InternalAxiosRequestConfig;
      return Promise.reject(
        new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', normalized),
      );
    };
    await expect(get('/files')).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: '请求超时，请稍后重试',
    });
    expect(messageMock).toHaveBeenCalledTimes(2);
    expect(messageMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: '网络异常，请检查网络连接后重试' }),
    );
    expect(AxiosHeaders).toBeTruthy();
  });
});
