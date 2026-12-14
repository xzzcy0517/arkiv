import { ElMessageBox } from 'element-plus';

export interface ConfirmOptions {
  title?: string;
  confirmButtonText?: string;
  cancelButtonText?: string;
  type?: 'warning' | 'info' | 'success' | 'error';
}

/** 统一确认弹窗封装：确认返回 true，取消/关闭返回 false。 */
export async function confirmAction(message: string, options?: ConfirmOptions): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, options?.title ?? '确认操作', {
      confirmButtonText: options?.confirmButtonText ?? '确认',
      cancelButtonText: options?.cancelButtonText ?? '取消',
      type: options?.type ?? 'warning',
      distinguishCancelAndClose: true,
    });
    return true;
  } catch {
    return false;
  }
}

/** 删除文件的二次确认（明确文件名与不可恢复提示）。 */
export function confirmDeleteFile(fileName: string): Promise<boolean> {
  return confirmAction(
    `确定删除文件「${fileName}」吗？\n删除后不可恢复，文件将从列表和搜索结果中移除。`,
    {
      title: '删除确认',
      confirmButtonText: '删除',
      type: 'warning',
    },
  );
}
