import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { ElMessage } from 'element-plus';
import type { ApiErrorBody } from '../types';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** 跳过全局错误 Toast（由调用方自行处理错误提示）。 */
    skipErrorToast?: boolean;
    /** 401 时不触发统一跳转登录。 */
    skipAuthRedirect?: boolean;
  }
}

export class ApiError extends Error {
  public readonly code: string;
  public readonly status?: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, status?: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function getErrorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

let unauthorizedHandler: (() => void) | null = null;

/** 注册登录失效（401）时的统一处理（由 main.ts 注入，避免与 store/router 循环依赖）。 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** 主动触发已注册的登录失效处理（供 fetch 等非 axios 请求复用统一跳转）。 */
export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}

export const http = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 30_000,
  headers: {
    Accept: 'application/json',
  },
});

function normalizeError(error: AxiosError): ApiError {
  if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message)) {
    return new ApiError('TIMEOUT', '请求超时，请稍后重试');
  }
  if (!error.response) {
    return new ApiError('NETWORK_ERROR', '网络异常，请检查网络连接后重试');
  }
  const status = error.response.status;
  const data = error.response.data as Partial<ApiErrorBody> | undefined;
  const code =
    data && typeof data.code === 'string'
      ? data.code
      : status === 401
        ? 'UNAUTHENTICATED'
        : 'HTTP_ERROR';
  const message =
    data && typeof data.message === 'string' && data.message.length > 0
      ? data.message
      : `请求失败（${status}）`;
  return new ApiError(code, message, status, data?.details);
}

http.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error: unknown) => {
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }
    if (!(error instanceof AxiosError)) {
      return Promise.reject(error);
    }
    const config: AxiosRequestConfig = error.config ?? {};
    const apiError = normalizeError(error);
    if (!config.skipErrorToast) {
      ElMessage({
        type: 'error',
        message: apiError.message,
        grouping: true,
      });
    }
    if (apiError.status === 401 && !config.skipAuthRedirect) {
      notifyUnauthorized();
    }
    return Promise.reject(apiError);
  },
);

export async function get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.get<T>(url, config);
  return response.data;
}

export async function post<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.post<T>(url, data, config);
  return response.data;
}

export async function put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.put<T>(url, data, config);
  return response.data;
}

export async function patch<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.patch<T>(url, data, config);
  return response.data;
}

export async function del<T = void>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.delete<T>(url, config);
  return response.data;
}
