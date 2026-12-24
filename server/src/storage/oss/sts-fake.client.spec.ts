import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { StsFakeClient } from '../../test-utils/sts-fake.client';
import { StsClientError } from './sts-client.errors';

const ROLE_ARN = 'acs:ram::1234567890123456:role/arkiv-oss-upload-role';
const POLICY = '{"Version":"1","Statement":[]}';

describe('StsFakeClient（无网络/密钥测试替身）', () => {
  it('记录入参并每次返回新的假临时凭证与过期时间', async () => {
    const fixedNow = new Date('2026-12-24T01:00:00.000Z');
    const fake = new StsFakeClient({
      now: () => fixedNow,
      defaultDurationSeconds: 1800,
    });

    const first = await fake.assumeRole({
      roleSessionName: 'session-1',
      policy: POLICY,
    });
    const second = await fake.assumeRole({
      roleArn: 'acs:ram::9999999999999999:role/other-role',
      roleSessionName: 'session-2',
      durationSeconds: 900,
      policy: POLICY,
    });

    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[0]).toMatchObject({
      index: 1,
      roleArn: 'acs:ram::1000000000000000:role/fake-oss-role',
      durationSeconds: 1800,
      policy: POLICY,
      input: { roleSessionName: 'session-1', policy: POLICY },
    });
    expect(fake.calls[1]).toMatchObject({
      index: 2,
      roleArn: 'acs:ram::9999999999999999:role/other-role',
      durationSeconds: 900,
      policy: POLICY,
      input: { roleSessionName: 'session-2', durationSeconds: 900, policy: POLICY },
    });
    expect(first.accessKeyId).toBe('STS.fakeAccessKeyId1');
    expect(first.accessKeySecret).toBe('fakeAccessKeySecret1');
    expect(first.securityToken).toBe('fakeSecurityToken1');
    expect(first.expiration).toBe('2026-12-24T01:30:00.000Z');
    expect(first.requestId).toBe('fake-sts-request-1');
    expect(second.accessKeyId).toBe('STS.fakeAccessKeyId2');
    expect(second.expiration).toBe('2026-12-24T01:15:00.000Z');
    expect(first.assumedRoleUser?.arn).toContain('fake-oss-role');

    fake.resetCalls();
    expect(fake.calls).toHaveLength(0);
    fake.reset();
    const third = await fake.assumeRole({ roleSessionName: 'session-3', policy: POLICY });
    expect(third.accessKeyId).toBe('STS.fakeAccessKeyId1');
  });

  it('支持固定凭证/过期时间配置，便于端点测试断言', async () => {
    const fake = new StsFakeClient({
      roleArn: ROLE_ARN,
      accessKeyId: 'STS.fixed',
      accessKeySecret: 'fixed-secret',
      securityToken: 'fixed-token',
      expiration: '2026-12-24T03:00:00Z',
      requestId: () => 'fixed-request',
    });
    const result = await fake.assumeRole({
      roleSessionName: 'session-fixed',
      roleArn: ROLE_ARN,
      policy: POLICY,
    });
    expect(result).toMatchObject({
      accessKeyId: 'STS.fixed',
      accessKeySecret: 'fixed-secret',
      securityToken: 'fixed-token',
      expiration: '2026-12-24T03:00:00Z',
      requestId: 'fixed-request',
    });
  });

  it('失败注入按真实客户端一致方式映射 OSS_STS_FAILED 并脱敏', async () => {
    const fake = new StsFakeClient();
    fake.failNext(
      Object.assign(new Error('AccessKeySecret=secret-marker SecurityToken=token-marker'), {
        code: 'AccessDenied',
        status: 403,
        requestId: 'fake-req-denied',
      }),
      2,
    );

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const error = await fake
        .assumeRole({ roleSessionName: 'session-1', policy: POLICY })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(StsClientError);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({
        code: ErrorCode.OSS_STS_FAILED,
        ossCode: 'AccessDenied',
        requestId: 'fake-req-denied',
        retryable: false,
      });
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain('secret-marker');
      expect(serialized).not.toContain('token-marker');
    }
    expect(fake.calls).toHaveLength(2);

    const success = await fake.assumeRole({ roleSessionName: 'session-1', policy: POLICY });
    expect(success.accessKeyId).toBe('STS.fakeAccessKeyId3');

    fake.setFailure(new Error('timeout'));
    await expect(
      fake.assumeRole({ roleSessionName: 'session-1', policy: POLICY }),
    ).rejects.toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
    });
    fake.setFailure(null);
    await expect(
      fake.assumeRole({ roleSessionName: 'session-1', policy: POLICY }),
    ).resolves.toMatchObject({
      accessKeyId: 'STS.fakeAccessKeyId5',
    });
    fake.clearFailures();

    const missingPolicyError = await fake
      .assumeRole({ roleSessionName: 'session-1' } as never)
      .catch((caught: unknown) => caught);
    expect(missingPolicyError).toBeInstanceOf(StsClientError);
    expect(missingPolicyError).toMatchObject({
      code: ErrorCode.OSS_STS_FAILED,
      retryable: false,
    });
    expect(JSON.stringify(missingPolicyError)).not.toContain('session-1');
  });
});
