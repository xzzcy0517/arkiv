/** 校验登录后的回跳地址：仅允许站内绝对路径，排除登录/初始化页与协议相对地址。 */
export function resolveSafeRedirect(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') {
    return '/files';
  }
  if (!value.startsWith('/') || value.startsWith('//')) {
    return '/files';
  }
  if (
    value === '/login' ||
    value === '/setup' ||
    value.startsWith('/login?') ||
    value.startsWith('/setup?')
  ) {
    return '/files';
  }
  return value;
}
