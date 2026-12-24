import { createHmac } from 'node:crypto';
import {
  buildStsCanonicalizedQuery,
  buildStsStringToSign,
  formatStsTimestamp,
  percentEncodeRfc3986,
  signStsRpcParams,
} from './sts-protocol';

describe('STS RPC 协议签名', () => {
  it("RFC 3986 编码覆盖空格、+、/、=、!、*、()、' 与中文", () => {
    expect(percentEncodeRfc3986('a b+c/d=e:f')).toBe('a%20b%2Bc%2Fd%3De%3Af');
    expect(percentEncodeRfc3986("!'()*~-._")).toBe('%21%27%28%29%2A~-._');
    expect(percentEncodeRfc3986('报告.pdf')).toBe('%E6%8A%A5%E5%91%8A.pdf');
    expect(percentEncodeRfc3986('/')).toBe('%2F');
  });

  it('参数按名称升序编码，且生成 StringToSign 时排除 Signature', () => {
    const canonical = buildStsCanonicalizedQuery({
      Version: '2015-04-01',
      Action: 'AssumeRole',
      Signature: 'should-be-ignored',
      Policy: '{"a":"b"}',
      RoleSessionName: 'client name',
      AccessKeyId: 'testid',
    });
    expect(canonical).toBe(
      'AccessKeyId=testid&Action=AssumeRole&Policy=%7B%22a%22%3A%22b%22%7D&RoleSessionName=client%20name&Version=2015-04-01',
    );
    expect(buildStsStringToSign('GET', 'AccessKeyId=testid&Action=AssumeRole')).toBe(
      'GET&%2F&AccessKeyId%3Dtestid%26Action%3DAssumeRole',
    );
  });

  it('匹配阿里云 STS AssumeRole 官方签名示例', () => {
    const params: Record<string, string> = {
      SignatureVersion: '1.0',
      Format: 'JSON',
      Timestamp: '2015-09-01T05:57:34Z',
      RoleArn: 'acs:ram::1234567890123:role/firstrole',
      RoleSessionName: 'client',
      AccessKeyId: 'testid',
      SignatureMethod: 'HMAC-SHA1',
      Version: '2015-04-01',
      Action: 'AssumeRole',
      SignatureNonce: '571f8fb8-506e-11e5-8e12-b8e8563dc8d2',
    };
    const signed = signStsRpcParams({
      method: 'GET',
      params,
      accessKeySecret: 'testsecret',
    });

    expect(signed.stringToSign).toBe(
      'GET&%2F&AccessKeyId%3Dtestid%26Action%3DAssumeRole%26Format%3DJSON%26RoleArn%3Dacs%253Aram%253A%253A1234567890123%253Arole%252Ffirstrole%26RoleSessionName%3Dclient%26SignatureMethod%3DHMAC-SHA1%26SignatureNonce%3D571f8fb8-506e-11e5-8e12-b8e8563dc8d2%26SignatureVersion%3D1.0%26Timestamp%3D2015-09-01T05%253A57%253A34Z%26Version%3D2015-04-01',
    );
    expect(signed.signature).toBe('gNI7b0AyKZHxDgjBGPDgJ1Ce3L4=');
    expect(signed.body).toBe(
      `${signed.canonicalizedQuery}&Signature=${percentEncodeRfc3986('gNI7b0AyKZHxDgjBGPDgJ1Ce3L4=')}`,
    );
  });

  it('POST 请求包含 Policy 且永久 Secret 仅作为 HMAC 密钥不出现在请求体', () => {
    const params: Record<string, string> = {
      Action: 'AssumeRole',
      Version: '2015-04-01',
      Format: 'JSON',
      AccessKeyId: 'test-access-key-id',
      SignatureMethod: 'HMAC-SHA1',
      SignatureVersion: '1.0',
      SignatureNonce: 'nonce-1',
      Timestamp: '2026-12-24T01:02:03Z',
      RoleArn: 'acs:ram::1234567890123456:role/arkiv-oss-upload-role',
      RoleSessionName: 'session-abc',
      DurationSeconds: '1800',
      Policy: '{"Version":"1","Statement":[]}',
    };
    const secret = 'permanent-secret-marker';
    const signed = signStsRpcParams({ method: 'POST', params, accessKeySecret: secret });
    const parsed = new URLSearchParams(signed.body);

    expect(parsed.get('Policy')).toBe('{"Version":"1","Statement":[]}');
    expect(parsed.get('DurationSeconds')).toBe('1800');
    expect(signed.body).not.toContain(secret);
    expect(signed.stringToSign.startsWith('POST&%2F&')).toBe(true);

    const entries = Object.entries(params).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    const canonical = entries
      .map(([key, value]) => `${percentEncodeRfc3986(key)}=${percentEncodeRfc3986(value)}`)
      .join('&');
    const expected = createHmac('sha1', `${secret}&`)
      .update(`POST&%2F&${percentEncodeRfc3986(canonical)}`)
      .digest('base64');
    expect(signed.signature).toBe(expected);
    expect(parsed.get('Signature')).toBe(expected);
  });

  it('formatStsTimestamp 输出秒级 UTC 时间并拒绝非法日期', () => {
    expect(formatStsTimestamp(new Date('2026-12-24T01:02:03.456Z'))).toBe('2026-12-24T01:02:03Z');
    expect(() => formatStsTimestamp(new Date('invalid'))).toThrow('STS 请求时间无效');
  });
});
