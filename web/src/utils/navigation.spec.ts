import { describe, expect, it } from 'vitest';
import { resolveSafeRedirect } from './navigation';

describe('登录回跳地址校验', () => {
  it('允许站内路径并保留查询参数', () => {
    expect(resolveSafeRedirect('/files')).toBe('/files');
    expect(resolveSafeRedirect('/files/12/preview?from=list')).toBe('/files/12/preview?from=list');
    expect(resolveSafeRedirect(['/admins'])).toBe('/admins');
  });

  it('拒绝外部地址、协议相对地址与登录/初始化页', () => {
    expect(resolveSafeRedirect(undefined)).toBe('/files');
    expect(resolveSafeRedirect(null)).toBe('/files');
    expect(resolveSafeRedirect('https://evil.example.com')).toBe('/files');
    expect(resolveSafeRedirect('//evil.example.com')).toBe('/files');
    expect(resolveSafeRedirect('/login')).toBe('/files');
    expect(resolveSafeRedirect('/setup')).toBe('/files');
    expect(resolveSafeRedirect('/login?x=1')).toBe('/files');
  });
});
