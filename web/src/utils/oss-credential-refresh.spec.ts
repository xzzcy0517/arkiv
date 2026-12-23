import { describe, expect, it } from 'vitest';
import type { UploadOssCredentials } from '../types';
import {
  areOssCredentialsEqual,
  getOssCredentialRemainingMs,
  isValidOssCredentials,
  OSS_CREDENTIAL_REFRESH_MARGIN_MS,
  parseOssCredentialExpiration,
  pickOssCredentials,
  shouldRefreshOssCredentials,
} from './oss-credential-refresh';

const BASE_CREDENTIALS: UploadOssCredentials = {
  accessKeyId: 'STS.test-credential-refresh-key-id',
  accessKeySecret: 'test-credential-refresh-secret',
  securityToken: 'test-credential-refresh-security-token',
  expiration: '2026-12-24T12:00:00.000Z',
};

const NOW = Date.parse('2026-12-24T11:00:00.000Z');

describe('OSS 临时凭证续期判断工具', () => {
  it('解析 expiration：合法 ISO 返回毫秒时间戳，空值/非法值返回 null', () => {
    expect(parseOssCredentialExpiration('2026-12-24T12:00:00.000Z')).toBe(
      Date.parse('2026-12-24T12:00:00.000Z'),
    );
    expect(parseOssCredentialExpiration(' 2026-12-24T12:00:00.000Z ')).toBe(
      Date.parse('2026-12-24T12:00:00.000Z'),
    );
    expect(parseOssCredentialExpiration('')).toBeNull();
    expect(parseOssCredentialExpiration('   ')).toBeNull();
    expect(parseOssCredentialExpiration('not-a-date')).toBeNull();
    expect(parseOssCredentialExpiration(undefined)).toBeNull();
    expect(parseOssCredentialExpiration(null)).toBeNull();
    expect(parseOssCredentialExpiration(123)).toBeNull();
  });

  it('剩余有效期计算正确，凭证缺失或 expiration 非法返回 null', () => {
    expect(getOssCredentialRemainingMs(BASE_CREDENTIALS, NOW)).toBe(60 * 60 * 1000);
    expect(getOssCredentialRemainingMs({ expiration: '2026-12-24T10:59:00.000Z' }, NOW)).toBe(
      -60 * 1000,
    );
    expect(getOssCredentialRemainingMs(null, NOW)).toBeNull();
    expect(getOssCredentialRemainingMs(undefined, NOW)).toBeNull();
    expect(getOssCredentialRemainingMs({ expiration: 'bad' }, NOW)).toBeNull();
  });

  it('剩余不足 5 分钟（含阈值边界）或 expiration 非法时触发续期，否则不触发', () => {
    expect(OSS_CREDENTIAL_REFRESH_MARGIN_MS).toBe(5 * 60 * 1000);

    const inSixMinutes = { expiration: new Date(NOW + 6 * 60 * 1000).toISOString() };
    const inFiveMinutes = { expiration: new Date(NOW + 5 * 60 * 1000).toISOString() };
    const inFourMinutes = { expiration: new Date(NOW + 4 * 60 * 1000).toISOString() };
    const expired = { expiration: new Date(NOW - 1000).toISOString() };

    expect(shouldRefreshOssCredentials(inSixMinutes, { now: NOW })).toBe(false);
    expect(shouldRefreshOssCredentials(inFiveMinutes, { now: NOW })).toBe(true);
    expect(shouldRefreshOssCredentials(inFourMinutes, { now: NOW })).toBe(true);
    expect(shouldRefreshOssCredentials(expired, { now: NOW })).toBe(true);
    expect(shouldRefreshOssCredentials(null, { now: NOW })).toBe(true);
    expect(shouldRefreshOssCredentials({ expiration: 'bad' }, { now: NOW })).toBe(true);

    // 支持自定义阈值；默认使用当前时间。
    expect(shouldRefreshOssCredentials(inSixMinutes, { now: NOW, marginMs: 10 * 60 * 1000 })).toBe(
      true,
    );
    expect(shouldRefreshOssCredentials(inSixMinutes, { now: NOW, marginMs: 60 * 1000 })).toBe(
      false,
    );
    expect(
      shouldRefreshOssCredentials({ expiration: new Date(Date.now() + 60_000).toISOString() }),
    ).toBe(true);
    expect(
      shouldRefreshOssCredentials({ expiration: new Date(Date.now() + 10 * 60_000).toISOString() }),
    ).toBe(false);
  });

  it('凭证比较仅在四个字段完全一致时判定相等，缺失/不同字段判定不等', () => {
    expect(areOssCredentialsEqual(BASE_CREDENTIALS, { ...BASE_CREDENTIALS })).toBe(true);
    expect(areOssCredentialsEqual(BASE_CREDENTIALS, null)).toBe(false);
    expect(areOssCredentialsEqual(null, BASE_CREDENTIALS)).toBe(false);
    expect(areOssCredentialsEqual(undefined, undefined)).toBe(false);

    for (const field of [
      'accessKeyId',
      'accessKeySecret',
      'securityToken',
      'expiration',
    ] as const) {
      expect(
        areOssCredentialsEqual(BASE_CREDENTIALS, {
          ...BASE_CREDENTIALS,
          [field]: `${BASE_CREDENTIALS[field]}-changed`,
        }),
      ).toBe(false);
    }
  });

  it('校验续期凭证字段完整且 expiration 合法；仅保留白名单字段', () => {
    expect(isValidOssCredentials(BASE_CREDENTIALS)).toBe(true);
    expect(isValidOssCredentials({ ...BASE_CREDENTIALS, extra: 'ignored' })).toBe(true);

    expect(isValidOssCredentials(null)).toBe(false);
    expect(isValidOssCredentials('credentials')).toBe(false);
    expect(isValidOssCredentials({ ...BASE_CREDENTIALS, accessKeyId: '' })).toBe(false);
    expect(isValidOssCredentials({ ...BASE_CREDENTIALS, accessKeySecret: '  ' })).toBe(false);
    expect(isValidOssCredentials({ ...BASE_CREDENTIALS, securityToken: undefined })).toBe(false);
    expect(isValidOssCredentials({ ...BASE_CREDENTIALS, expiration: 'bad' })).toBe(false);

    const picked = pickOssCredentials({
      ...BASE_CREDENTIALS,
      ...({ extraField: 'should-be-removed' } as Partial<UploadOssCredentials>),
    });
    expect(picked).toEqual(BASE_CREDENTIALS);
    expect(Object.keys(picked).sort()).toEqual([
      'accessKeyId',
      'accessKeySecret',
      'expiration',
      'securityToken',
    ]);
  });
});
