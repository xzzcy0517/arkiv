import { REDACTED_VALUE, redactSensitiveText, redactSensitiveValue } from './redact';

describe('敏感信息脱敏工具', () => {
  it('保留 MySQL 连接串脱敏行为', () => {
    expect(redactSensitiveText('连接失败 mysql://arkiv:secret@localhost/arkiv')).toBe(
      '连接失败 mysql://***',
    );
  });

  it('脱敏 Authorization、Cookie 等请求头值', () => {
    const authorization = redactSensitiveText(
      'Authorization: OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
    );
    expect(authorization).toBe('Authorization: [REDACTED]');

    const bearer = redactSensitiveText('authorization="Bearer mockBearerTokenValue"');
    expect(bearer).toBe('authorization="[REDACTED]"');

    const v4 = redactSensitiveText(
      'Authorization: OSS4-HMAC-SHA256 Credential=LTAI5tMockAccessKeyId123456/20261224/cn-shenzhen/oss/aliyun_v4_request, Signature=mockSignatureValue',
    );
    expect(v4).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(v4).not.toContain('mockSignatureValue');

    const cookie = redactSensitiveText('Cookie: arkiv_session=mockCookieValue; theme=dark');
    expect(cookie).toBe('Cookie: [REDACTED]');
  });

  it('脱敏签名 URL 查询参数并保留非敏感参数', () => {
    const url =
      'https://oss.iwujiang.cc/arkiv/files/a.pdf?OSSAccessKeyId=LTAI5tMockAccessKeyId123456' +
      '&Expires=1735000000&Signature=mockSignatureValue%2Babc&security-token=CAISmockSecurityToken' +
      '&x-oss-signature=mockXossSignature' +
      '&x-oss-credential=LTAI5tMockAccessKeyId123456%2F20261224%2Fcn-shenzhen%2Foss%2Faliyun_v4_request' +
      '&x-oss-signature-version=OSS4-HMAC-SHA256';
    const redacted = redactSensitiveText(url);
    expect(redacted).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(redacted).not.toContain('mockSignatureValue');
    expect(redacted).not.toContain('CAISmockSecurityToken');
    expect(redacted).not.toContain('mockXossSignature');
    expect(redacted).toContain('Expires=1735000000');
    expect(redacted).toContain('Signature=[REDACTED]');
    expect(redacted).toContain('OSSAccessKeyId=[REDACTED]');
  });

  it('脱敏 JSON 与单引号对象中的凭证字段', () => {
    const json = JSON.stringify({
      AccessKeyId: 'LTAI5tMockAccessKeyId123456',
      AccessKeySecret: 'mockAccessKeySecretValue1234567890',
      SecurityToken: 'CAISmockSecurityTokenValue',
      Signature: 'mockSignatureValue',
      OSSAccessKeyId: 'LTAI5tMockAccessKeyId123456',
      authorization: 'OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
      cookie: 'arkiv_session=mockCookieValue',
    });
    const redactedJson = redactSensitiveText(json);
    for (const secret of [
      'LTAI5tMockAccessKeyId123456',
      'mockAccessKeySecretValue1234567890',
      'CAISmockSecurityTokenValue',
      'mockSignatureValue',
      'mockAuthorizationSignature',
      'mockCookieValue',
    ]) {
      expect(redactedJson).not.toContain(secret);
    }
    expect(redactedJson).toContain('"AccessKeySecret":"[REDACTED]"');
    expect(redactedJson).toContain('"SecurityToken":"[REDACTED]"');

    const jsObject =
      "headers: { authorization: 'OSS LTAI5tMockAccessKeyId123456:mockSig', " +
      "'x-oss-security-token': 'CAISmockTokenValue' }";
    const redactedObject = redactSensitiveText(jsObject);
    expect(redactedObject).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(redactedObject).not.toContain('mockSig');
    expect(redactedObject).not.toContain('CAISmockTokenValue');
    expect(redactedObject).toContain("authorization: '[REDACTED]'");
    expect(redactedObject).toContain("'x-oss-security-token':'[REDACTED]'");
  });

  it('脱敏 OSS 敏感请求头且保留 requestId 便于排查', () => {
    const headers = [
      'x-oss-security-token: CAISmockSecurityTokenValue',
      'X-OSS-Signature: mockXossSignature',
      'X-OSS-Credential: LTAI5tMockAccessKeyId123456/20261224/cn-shenzhen/oss/aliyun_v4_request',
      'x-oss-request-id: req-safe-123',
    ].join('\n');
    const redacted = redactSensitiveText(headers);
    expect(redacted).not.toContain('CAISmockSecurityTokenValue');
    expect(redacted).not.toContain('mockXossSignature');
    expect(redacted).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(redacted).toContain('x-oss-request-id: req-safe-123');
  });

  it('脱敏 XML 标签形式的敏感字段并保留错误码/RequestId', () => {
    const xml = [
      '<Error>',
      '<Code>InvalidAccessKeyId</Code>',
      '<Message>request failed</Message>',
      '<AccessKeyId>LTAI5tMockAccessKeyId123456</AccessKeyId>',
      '<AccessKeySecret>mockAccessKeySecretValue1234567890</AccessKeySecret>',
      '<OSS_ACCESS_KEY_SECRET>mockEnvSecretValue123456</OSS_ACCESS_KEY_SECRET>',
      '<SecurityToken>CAISmockSecurityTokenValue</SecurityToken>',
      '<x-oss-security-token>CAISmockXossTokenValue</x-oss-security-token>',
      '<Signature>mockSignatureValue</Signature>',
      '<SignatureVersion>OSS4-HMAC-SHA256</SignatureVersion>',
      '<Authorization>OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature</Authorization>',
      '<AccessKeySecret type="plain">mockAttrSecretValue</AccessKeySecret>',
      '<Set-Cookie>arkiv_session=mockCookieValue; Path=/</Set-Cookie>',
      '<RequestId>req-xml-safe-1</RequestId>',
      '</Error>',
    ].join('');
    const redacted = redactSensitiveText(xml);
    for (const secret of [
      'LTAI5tMockAccessKeyId123456',
      'mockAccessKeySecretValue1234567890',
      'mockEnvSecretValue123456',
      'CAISmockSecurityTokenValue',
      'CAISmockXossTokenValue',
      'mockSignatureValue',
      'mockAuthorizationSignature',
      'mockAttrSecretValue',
      'mockCookieValue',
    ]) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted).toContain('<Code>InvalidAccessKeyId</Code>');
    expect(redacted).toContain('<RequestId>req-xml-safe-1</RequestId>');
    expect(redacted).toContain('<AccessKeySecret type="plain">[REDACTED]</AccessKeySecret>');
  });

  it('脱敏 set-cookie 的方括号/数组形式', () => {
    const json = JSON.stringify({
      'set-cookie': ['arkiv_session=secret-cookie-1', 'theme=secret-cookie-2'],
    });
    const redactedJson = redactSensitiveText(json);
    expect(redactedJson).not.toContain('secret-cookie-1');
    expect(redactedJson).not.toContain('secret-cookie-2');
    expect(redactedJson).toContain('"set-cookie":["[REDACTED]"]');

    const jsObject = "headers: { 'set-cookie': ['a=secret-cookie-3', 'b=secret-cookie-4'] }";
    const redactedObject = redactSensitiveText(jsObject);
    expect(redactedObject).not.toContain('secret-cookie-3');
    expect(redactedObject).not.toContain('secret-cookie-4');
    expect(redactedObject).toContain("'set-cookie':['[REDACTED]']");

    const headerArray = "Set-Cookie: ['a=secret-cookie-5; Path=/', 'b=secret-cookie-6; HttpOnly']";
    const redactedHeader = redactSensitiveText(headerArray);
    expect(redactedHeader).not.toContain('secret-cookie-5');
    expect(redactedHeader).not.toContain('secret-cookie-6');
    expect(redactedHeader).toBe('Set-Cookie: [REDACTED]');

    const queryArray = 'set-cookie=["a=secret-cookie-7","b=secret-cookie-8"]&x=1';
    const redactedQuery = redactSensitiveText(queryArray);
    expect(redactedQuery).not.toContain('secret-cookie-7');
    expect(redactedQuery).not.toContain('secret-cookie-8');
    expect(redactedQuery).toContain('set-cookie=[REDACTED]');

    const bracketKey = 'set-cookie[]=secret-cookie-9&x=1';
    const redactedBracketKey = redactSensitiveText(bracketKey);
    expect(redactedBracketKey).not.toContain('secret-cookie-9');
    expect(redactedBracketKey).toContain('set-cookie[]=[REDACTED]');
  });

  it('脱敏带引号方括号键名的敏感字段（headers["set-cookie"] 等）', () => {
    const cases: Array<{ input: string; secrets: string[]; expectedPart: string }> = [
      {
        input: 'headers["set-cookie"]=arkiv_session=secret-bracket-1; theme=dark',
        secrets: ['secret-bracket-1'],
        expectedPart: 'headers["set-cookie"]=[REDACTED]',
      },
      {
        input: "headers['set-cookie']=arkiv_session=secret-bracket-2",
        secrets: ['secret-bracket-2'],
        expectedPart: "headers['set-cookie']=[REDACTED]",
      },
      {
        input:
          'headers["authorization"]=OSS LTAI5tMockAccessKeyId123456:mockAuthorizationSignature',
        secrets: ['LTAI5tMockAccessKeyId123456', 'mockAuthorizationSignature'],
        expectedPart: 'headers["authorization"]=[REDACTED]',
      },
      {
        input: "headers['cookie']='arkiv_session=secret-bracket-3; theme=dark'",
        secrets: ['secret-bracket-3'],
        expectedPart: "headers['cookie']='[REDACTED]'",
      },
      {
        input: 'headers["x-oss-security-token"]=CAISmockSecurityTokenValue',
        secrets: ['CAISmockSecurityTokenValue'],
        expectedPart: 'headers["x-oss-security-token"]=[REDACTED]',
      },
      {
        input: "headers['AccessKeySecret']=mockAccessKeySecretValue1234567890",
        secrets: ['mockAccessKeySecretValue1234567890'],
        expectedPart: "headers['AccessKeySecret']=[REDACTED]",
      },
      {
        input: 'headers["set-cookie"]=["a=secret-bracket-4", "b=secret-bracket-5"]',
        secrets: ['secret-bracket-4', 'secret-bracket-5'],
        expectedPart: 'headers["set-cookie"]=[REDACTED]',
      },
      {
        input: "headers['set-cookie'] = ['a=secret-bracket-6; Path=/', 'b=secret-bracket-7']",
        secrets: ['secret-bracket-6', 'secret-bracket-7'],
        expectedPart: "headers['set-cookie'] = [REDACTED]",
      },
      {
        input: 'headers[set-cookie]=arkiv_session=secret-bracket-8',
        secrets: ['secret-bracket-8'],
        expectedPart: 'headers[set-cookie]=[REDACTED]',
      },
      {
        input: 'headers["set-cookie"][0]=\'arkiv_session=secret-bracket-9\'',
        secrets: ['secret-bracket-9'],
        expectedPart: 'headers["set-cookie"][0]=\'[REDACTED]\'',
      },
      {
        input: "headers['proxy-authorization']=Bearer secret-bracket-10",
        secrets: ['secret-bracket-10'],
        expectedPart: "headers['proxy-authorization']=[REDACTED]",
      },
      {
        input: 'headers["Set-Cookie"]=arkiv_session=secret-bracket-11',
        secrets: ['secret-bracket-11'],
        expectedPart: 'headers["Set-Cookie"]=[REDACTED]',
      },
    ];
    for (const item of cases) {
      const redacted = redactSensitiveText(item.input);
      for (const secret of item.secrets) {
        expect(redacted).not.toContain(secret);
      }
      expect(redacted).toContain(item.expectedPart);
    }

    const escapedJsonMessage = JSON.stringify({
      message: 'headers["set-cookie"]=arkiv_session=secret-bracket-escaped',
    });
    const redactedEscaped = redactSensitiveText(escapedJsonMessage);
    expect(redactedEscaped).not.toContain('secret-bracket-escaped');
    expect(redactedEscaped).toContain('headers[\\"set-cookie\\"]=[REDACTED]');
  });

  it('正确处理引号内含 ] 的数组值，不泄漏尾部敏感内容', () => {
    const cases = [
      '{"set-cookie":["a=abc];secret=LEAK1"]}',
      '{"set-cookie":["a=abc\\"];secret=LEAK2","b=2"]}',
      "Set-Cookie: ['a=abc];secret=LEAK3', 'b=2']",
      'headers["set-cookie"]=["a=abc];secret=LEAK4"]',
      "headers['set-cookie'] = ['a=abc];secret=LEAK5; Path=/']",
      'set-cookie=["a=abc];secret=LEAK6","b=2"]&x=1',
    ];
    for (const input of cases) {
      const redacted = redactSensitiveText(input);
      for (let index = 1; index <= 6; index += 1) {
        expect(redacted).not.toContain(`secret=LEAK${index}`);
      }
      expect(redacted).not.toContain('abc]');
      expect(redacted).toContain(REDACTED_VALUE);
    }
  });

  it('同类敏感键的数组与方括号形式均脱敏', () => {
    const sensitiveKeys = [
      'set-cookie',
      'authorization',
      'cookie',
      'x-oss-security-token',
      'SecurityToken',
      'AccessKeySecret',
    ];
    for (const key of sensitiveKeys) {
      const jsonInput = JSON.stringify({ [key]: ['a=abc];secret=KEYLEAK'] });
      const redactedJson = redactSensitiveText(jsonInput);
      expect(redactedJson).not.toContain('KEYLEAK');
      expect(redactedJson).not.toContain('abc]');
      expect(redactedJson).toContain(REDACTED_VALUE);

      const bracketInput = `headers["${key}"]=["a=abc];secret=BRACKET_LEAK"]`;
      const redactedBracket = redactSensitiveText(bracketInput);
      expect(redactedBracket).not.toContain('BRACKET_LEAK');
      expect(redactedBracket).not.toContain('abc]');
      expect(redactedBracket).toContain(REDACTED_VALUE);

      const singleBracketInput = `headers['${key}']=['a=abc];secret=SINGLE_BRACKET_LEAK']`;
      const redactedSingleBracket = redactSensitiveText(singleBracketInput);
      expect(redactedSingleBracket).not.toContain('SINGLE_BRACKET_LEAK');
      expect(redactedSingleBracket).not.toContain('abc]');
      expect(redactedSingleBracket).toContain(REDACTED_VALUE);
    }
  });

  it('脱敏裸 AccessKey / STS 凭证且不影响业务错误码文本', () => {
    const redacted = redactSensitiveText(
      'key LTAI5tMockAccessKeyId123456 and STS.mockTemporaryAccessKeyId',
    );
    expect(redacted).toBe('key [REDACTED] and [REDACTED]');

    const benign = 'OSS 返回错误码 NoSuchUpload，RequestId req-123，请稍后重试';
    expect(redactSensitiveText(benign)).toBe(benign);
  });

  it('脱敏驼峰敏感键（oldPassword/clientSecret/apiToken 等）及深层嵌套', () => {
    const value = {
      oldPassword: 'old-password-secret',
      nested: {
        level2: {
          level3: {
            confirmPassword: 'confirm-password-secret',
            clientSecret: 'client-secret-value',
            clientSecretKey: 'client-secret-key-value',
            apiToken: 'api-token-value',
            passwordHash: 'password-hash-value',
            safeField: 'keep-me',
          },
        },
      },
    };
    const serialized = JSON.stringify(redactSensitiveValue(value));
    for (const secret of [
      'old-password-secret',
      'confirm-password-secret',
      'client-secret-value',
      'client-secret-key-value',
      'api-token-value',
      'password-hash-value',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).toContain('"safeField":"keep-me"');

    const text = redactSensitiveText(
      JSON.stringify({
        oldPassword: 'old-password-secret',
        nested: { clientSecret: 'client-secret-value' },
      }),
    );
    expect(text).not.toContain('old-password-secret');
    expect(text).not.toContain('client-secret-value');
  });

  it('递归脱敏结构化数据中的敏感键与字符串', () => {
    const result = redactSensitiveValue({
      accessKeyId: 'LTAI5tMockAccessKeyId123456',
      token: 'CAISmockSecurityTokenValue',
      nested: {
        securityToken: 'CAISmockSecurityTokenValue',
        headers: {
          authorization: 'Bearer mockBearerTokenValue',
          'x-oss-request-id': 'req-safe-123',
        },
        message:
          'https://oss.iwujiang.cc/arkiv/a?OSSAccessKeyId=LTAI5tMockAccessKeyId123456&Signature=mockSignatureValue',
      },
      items: ['Signature=mockSignatureValue2', { accessKeySecret: 'mockSecretValue' }],
      count: 2,
      ok: true,
    });
    const serialized = JSON.stringify(result);
    for (const secret of [
      'LTAI5tMockAccessKeyId123456',
      'CAISmockSecurityTokenValue',
      'mockBearerTokenValue',
      'mockSignatureValue',
      'mockSignatureValue2',
      'mockSecretValue',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(result.accessKeyId).toBe(REDACTED_VALUE);
    expect(result.token).toBe(REDACTED_VALUE);
    expect(result.nested.securityToken).toBe(REDACTED_VALUE);
    expect(result.nested.headers.authorization).toBe(REDACTED_VALUE);
    expect(result.nested.headers['x-oss-request-id']).toBe('req-safe-123');
    expect(result.count).toBe(2);
    expect(result.ok).toBe(true);
  });

  it('加固深层嵌套与循环结构，避免敏感值绕过且不破坏常规结构', () => {
    const normal = { level1: { level2: { authorization: 'Bearer deep-token', ok: 1 } } };
    const redactedNormal = redactSensitiveValue(normal);
    expect(redactedNormal.level1.level2.authorization).toBe(REDACTED_VALUE);
    expect(redactedNormal.level1.level2.ok).toBe(1);

    let deep: Record<string, unknown> = { token: 'CAISdeepTokenValue' };
    for (let index = 0; index < 40; index += 1) {
      deep = { next: deep };
    }
    const serializedDeep = JSON.stringify(redactSensitiveValue(deep));
    expect(serializedDeep).not.toContain('CAISdeepTokenValue');
    expect(serializedDeep).toContain(REDACTED_VALUE);

    let deepString: unknown = 'Authorization: OSS LTAI5tMockAccessKeyId123456:mockSig';
    for (let index = 0; index < 20; index += 1) {
      deepString = { next: deepString };
    }
    const serializedDeepString = JSON.stringify(redactSensitiveValue(deepString));
    expect(serializedDeepString).not.toContain('LTAI5tMockAccessKeyId123456');
    expect(serializedDeepString).toContain(REDACTED_VALUE);

    const cyclic: Record<string, unknown> = {
      'set-cookie': ['arkiv_session=circular-secret'],
      nested: { authorization: 'OSS LTAI5tMockAccessKeyId123456:mockSig' },
    };
    cyclic.self = cyclic;
    const redactedCyclic = redactSensitiveValue(cyclic);
    expect(redactedCyclic['set-cookie']).toBe(REDACTED_VALUE);
    expect(redactedCyclic.self).toBe(REDACTED_VALUE);
    expect(redactedCyclic.nested).toEqual({ authorization: REDACTED_VALUE });
    expect(() => JSON.stringify(redactedCyclic)).not.toThrow();
  });
});
