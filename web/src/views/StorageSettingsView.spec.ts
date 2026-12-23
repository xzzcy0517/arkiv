// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import StorageSettingsView from './StorageSettingsView.vue';

describe('存储设置占位页', () => {
  it('展示系统设置与存储设置占位内容', () => {
    const wrapper = mount(StorageSettingsView);
    expect(wrapper.text()).toContain('系统设置');
    expect(wrapper.text()).toContain('存储设置');
    expect(wrapper.text()).toContain('正在完善中');
  });
});
