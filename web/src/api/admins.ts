import type { AdminUserItem, UserStatus } from '../types';
import { del, get, patch, post } from './http';

export interface CreateAdminPayload {
  username: string;
  password: string;
  displayName?: string | null;
}

export function listAdmins(): Promise<{ items: AdminUserItem[] }> {
  return get<{ items: AdminUserItem[] }>('/admins');
}

export function createAdmin(payload: CreateAdminPayload): Promise<AdminUserItem> {
  return post<AdminUserItem>('/admins', payload, { skipErrorToast: true });
}

export function updateAdminStatus(id: string, status: UserStatus): Promise<AdminUserItem> {
  return patch<AdminUserItem>(`/admins/${encodeURIComponent(id)}/status`, { status });
}

export function resetAdminPassword(id: string, password: string): Promise<{ success: boolean }> {
  return post<{ success: boolean }>(
    `/admins/${encodeURIComponent(id)}/reset-password`,
    { password },
    { skipErrorToast: true },
  );
}

export function deleteAdmin(id: string): Promise<void> {
  return del<void>(`/admins/${encodeURIComponent(id)}`);
}
