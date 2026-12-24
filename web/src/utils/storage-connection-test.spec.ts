import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/http';
import {
  DEFAULT_STORAGE_SAVE_ERROR_MESSAGE,
  DEFAULT_STORAGE_TEST_ERROR_MESSAGE,
  DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE,
  parseStorageConnectionTestError,
  sanitizeStorageConnectionTestMessage,
} from './storage-connection-test';

const SECRET_ACCESS_KEY_ID = 'LTAI5tTestAccessKeyIdExample123';
const SECRET_ACCESS_KEY_SECRET = 'TestAccessKeySecretValueExample456';
const SECRET_STS_KEY_ID = 'STS.testTemporaryAccessKeyIdMarker';
const SECRET_SECURITY_TOKEN = 'test-temporary-security-token-marker';
const SECRET_SIGNATURE = 'signed-url-signature-secret-marker';

const SENSITIVE_MARKERS = [
  SECRET_ACCESS_KEY_ID,
  SECRET_ACCESS_KEY_SECRET,
  SECRET_STS_KEY_ID,
  SECRET_SECURITY_TOKEN,
  SECRET_SIGNATURE,
];

function expectNoSensitiveMarkers(value: unknown): void {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of SENSITIVE_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

describe('测试 OSS 连接失败原因解析与脱敏', () => {
  it('解析 ApiError 的 code/message 与 details（step、ossCode、requestId、缺失变量、配置问题）', () => {
    const error = new ApiError(
      'OSS_UPLOAD_FAILED',
      '写入 OSS 探针对象失败，请检查 OSS 写入权限或网络后重试（错误码：AccessDenied，RequestId：probe-put-req-001）',
      502,
      {
        step: 'write',
        ossCode: 'AccessDenied',
        requestId: 'probe-put-req-001',
        missingVariables: ['OSS_REGION', 'OSS_ACCESS_KEY_SECRET'],
        issues: [{ variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址且不带结尾 /' }],
      },
    );

    expect(parseStorageConnectionTestError(error)).toEqual({
      message:
        '写入 OSS 探针对象失败，请检查 OSS 写入权限或网络后重试（错误码：AccessDenied，RequestId：probe-put-req-001）',
      code: 'OSS_UPLOAD_FAILED',
      step: 'write',
      ossCode: 'AccessDenied',
      requestId: 'probe-put-req-001',
      missingVariables: ['OSS_REGION', 'OSS_ACCESS_KEY_SECRET'],
      issues: [{ variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址且不带结尾 /' }],
    });
  });

  it('兼容 details.RequestId 大写字段与 details.OSSCode，并忽略非白名单字段', () => {
    const result = parseStorageConnectionTestError({
      code: 'OSS_STS_FAILED',
      message: '获取 OSS 临时凭证失败，请稍后重试',
      details: {
        RequestId: 'sts-req-upper-001',
        OSSCode: 'InvalidAccessKeyId',
        step: 'STS',
        accessKeyId: SECRET_ACCESS_KEY_ID,
        accessKeySecret: SECRET_ACCESS_KEY_SECRET,
        securityToken: SECRET_SECURITY_TOKEN,
        signedUrl: `https://oss.iwujiang.cc/dev/x?Signature=${SECRET_SIGNATURE}`,
      },
    });

    expect(result).toEqual({
      message: '获取 OSS 临时凭证失败，请稍后重试',
      code: 'OSS_STS_FAILED',
      step: 'sts',
      ossCode: 'InvalidAccessKeyId',
      requestId: 'sts-req-upper-001',
    });
    expectNoSensitiveMarkers(result);
  });

  it('对 message 中的凭证、SecurityToken、签名 URL 与 Authorization 做兜底脱敏', () => {
    const rawMessage =
      '获取 OSS 临时凭证失败（RequestId：sts-req-001；' +
      `AccessKeyId=${SECRET_ACCESS_KEY_ID}；AccessKeySecret=${SECRET_ACCESS_KEY_SECRET}；` +
      `SecurityToken=${SECRET_SECURITY_TOKEN}；` +
      `url=https://oss.iwujiang.cc/dev/object?OSSAccessKeyId=${SECRET_STS_KEY_ID}&Signature=${SECRET_SIGNATURE}）`;
    const error = new ApiError('OSS_STS_FAILED', rawMessage, 502, {
      requestId: 'sts-req-001',
    });

    const result = parseStorageConnectionTestError(error);
    expect(result.message).toContain('获取 OSS 临时凭证失败');
    expect(result.message).toContain('RequestId：sts-req-001');
    expect(result.message).toContain('[已隐藏]');
    expect(result.message).toContain('[已隐藏链接]');
    expect(result.requestId).toBe('sts-req-001');
    expectNoSensitiveMarkers(result);

    const authorization = parseStorageConnectionTestError(
      new ApiError(
        'OSS_UPLOAD_FAILED',
        `AccessDenied Authorization: OSS ${SECRET_ACCESS_KEY_ID}:${SECRET_SIGNATURE}，请稍后重试`,
        502,
      ),
    );
    expect(authorization.message).toContain('AccessDenied');
    expect(authorization.message).toContain('[已隐藏]');
    expectNoSensitiveMarkers(authorization);

    const bareSecrets = parseStorageConnectionTestError({
      code: 'OSS_UPLOAD_FAILED',
      message: `失败 ${SECRET_ACCESS_KEY_ID} / ${SECRET_STS_KEY_ID}`,
    });
    expect(bareSecrets.message).toContain('失败');
    expect(bareSecrets.message).not.toContain('LTAI5t');
    expect(bareSecrets.message).not.toContain('STS.');
  });

  it('密钥样式值出现在 details 的标识字段中时被丢弃，不进入展示结果', () => {
    const result = parseStorageConnectionTestError({
      code: SECRET_ACCESS_KEY_ID,
      message: '失败',
      details: {
        ossCode: SECRET_ACCESS_KEY_ID,
        requestId: SECRET_STS_KEY_ID,
        step: 'write',
      },
    });

    expect(result).toEqual({ message: '失败', step: 'write' });
    expectNoSensitiveMarkers(result);
  });

  it('丢弃非法步骤/变量名/问题条目并去重，保留合法内容', () => {
    const result = parseStorageConnectionTestError({
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
      details: {
        step: 'unknown-step',
        ossCode: 'bad code with spaces',
        requestId: 'not safe!',
        missingVariables: ['OSS_REGION', 'INVALID_VAR', 123, 'OSS_REGION', 'OSS_BUCKET'],
        issues: [
          { variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址' },
          { variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址' },
          { variable: 'bad-variable', rule: '忽略' },
          { variable: 'OSS_ENDPOINT', rule: '' },
          { variable: 'OSS_UPLOAD_PREFIX', rule: '不能包含 ..' },
        ],
      },
    });

    expect(result).toEqual({
      message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
      code: 'STORAGE_NOT_CONFIGURED',
      missingVariables: ['OSS_REGION', 'OSS_BUCKET'],
      issues: [
        { variable: 'OSS_CUSTOM_DOMAIN', rule: '必须为 HTTPS 地址' },
        { variable: 'OSS_UPLOAD_PREFIX', rule: '不能包含 ..' },
      ],
    });
  });

  it('details 结构异常时忽略，不抛出错误', () => {
    for (const details of [null, undefined, 'raw-details', 42, ['x']]) {
      const result = parseStorageConnectionTestError({
        code: 'OSS_STS_FAILED',
        message: '获取 OSS 临时凭证失败，请稍后重试',
        details,
      });
      expect(result).toEqual({
        code: 'OSS_STS_FAILED',
        message: '获取 OSS 临时凭证失败，请稍后重试',
      });
    }
  });

  it('非字符串/空白/超长 message 与普通异常使用兜底或截断文案', () => {
    expect(parseStorageConnectionTestError(undefined)).toEqual({
      message: DEFAULT_STORAGE_TEST_ERROR_MESSAGE,
    });
    expect(parseStorageConnectionTestError('boom')).toEqual({
      message: DEFAULT_STORAGE_TEST_ERROR_MESSAGE,
    });
    expect(parseStorageConnectionTestError({ message: '   \n\t ' })).toEqual({
      message: DEFAULT_STORAGE_TEST_ERROR_MESSAGE,
    });
    expect(parseStorageConnectionTestError(new Error('网络异常，请检查网络连接后重试'))).toEqual({
      message: '网络异常，请检查网络连接后重试',
    });

    const longMessage = `失败${'很长的原因'.repeat(200)}`;
    const truncated = parseStorageConnectionTestError({ message: longMessage });
    expect(truncated.message.length).toBe(500);
    expect(truncated.message.endsWith('…')).toBe(true);
  });

  it('支持保存存储模式失败场景的自定义兜底文案，默认兜底保持测试连接文案', () => {
    expect(parseStorageConnectionTestError(undefined, DEFAULT_STORAGE_SAVE_ERROR_MESSAGE)).toEqual({
      message: DEFAULT_STORAGE_SAVE_ERROR_MESSAGE,
    });
    expect(
      parseStorageConnectionTestError({ message: '   ' }, DEFAULT_STORAGE_SAVE_ERROR_MESSAGE),
    ).toEqual({ message: DEFAULT_STORAGE_SAVE_ERROR_MESSAGE });
    expect(
      parseStorageConnectionTestError(new Error('网络异常，请检查网络连接后重试'), '兜底'),
    ).toEqual({ message: '网络异常，请检查网络连接后重试' });
    expect(
      parseStorageConnectionTestError(
        new ApiError(
          'STORAGE_NOT_CONFIGURED',
          'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
          503,
        ),
        DEFAULT_STORAGE_SAVE_ERROR_MESSAGE,
      ),
    ).toEqual({
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'OSS 存储配置不完整或无效，请检查服务器环境变量配置',
    });
  });

  it('配置问题规则中的敏感值同样被脱敏并限制长度', () => {
    const result = parseStorageConnectionTestError({
      message: '配置非法',
      details: {
        issues: [
          {
            variable: 'OSS_ENDPOINT',
            rule: `必须为合法 URL，当前值含 AccessKeyId=${SECRET_ACCESS_KEY_ID} ${'规则'.repeat(200)}`,
          },
        ],
      },
    });
    const issue = result.issues?.[0];
    expect(issue).toBeDefined();
    expect(issue?.rule).toContain('必须为合法 URL');
    expect(issue?.rule.length).toBe(200);
    expectNoSensitiveMarkers(result);
  });
});

describe('测试 OSS 连接成功提示文案', () => {
  it('保留正常文案、折叠空白并处理兜底与超长截断', () => {
    expect(sanitizeStorageConnectionTestMessage('OSS 连接测试成功')).toBe('OSS 连接测试成功');
    expect(sanitizeStorageConnectionTestMessage('  连接测试\n成功  ')).toBe('连接测试 成功');
    expect(sanitizeStorageConnectionTestMessage(undefined)).toBe(
      DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE,
    );
    expect(sanitizeStorageConnectionTestMessage('  ')).toBe(DEFAULT_STORAGE_TEST_SUCCESS_MESSAGE);
    expect(sanitizeStorageConnectionTestMessage('', '自定义兜底')).toBe('自定义兜底');

    const longMessage = '成功'.repeat(400);
    const truncated = sanitizeStorageConnectionTestMessage(longMessage);
    expect(truncated.length).toBe(500);
    expect(truncated.endsWith('…')).toBe(true);
  });

  it('成功文案中的凭证与签名同样被脱敏', () => {
    const message = sanitizeStorageConnectionTestMessage(
      `测试成功 ${SECRET_ACCESS_KEY_ID} https://oss.iwujiang.cc/x?Signature=${SECRET_SIGNATURE}`,
    );
    expect(message).toContain('测试成功');
    expectNoSensitiveMarkers(message);
  });
});
