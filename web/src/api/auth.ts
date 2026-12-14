import type { PublicUser } from '../types';
import { get, post, put } from './http';

export interface SetupInitPayload {
  username: string;
  password: string;
  displayName?: string | null;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

export function fetchSetupStatus(): Promise<{ initialized: boolean }> {
  return get<{ initialized: boolean }>('/setup/status', { skipErrorToast: true });
}

export function setupInit(payload: SetupInitPayload): Promise<PublicUser> {
  return post<PublicUser>('/setup/init', payload, { skipErrorToast: true });
}

export function login(payload: LoginPayload): Promise<PublicUser> {
  return post<PublicUser>('/auth/login', payload, {
    skipErrorToast: true,
    skipAuthRedirect: true,
  });
}

export async function logout(): Promise<void> {
  await post<void>('/auth/logout', undefined, {
    skipErrorToast: true,
    skipAuthRedirect: true,
  });
}

export function fetchMe(): Promise<PublicUser> {
  return get<PublicUser>('/auth/me', {
    skipErrorToast: true,
    skipAuthRedirect: true,
  });
}

export function changePassword(payload: ChangePasswordPayload): Promise<{ success: boolean }> {
  return put<{ success: boolean }>('/auth/password', payload, { skipErrorToast: true });
}
