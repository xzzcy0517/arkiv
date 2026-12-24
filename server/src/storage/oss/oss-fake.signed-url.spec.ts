import { OssFakeSignedUrlSigner } from '../../test-utils/oss-fake.signed-url';

describe('OssFakeSignedUrlSigner（无密钥签名替身）', () => {
  it('记录调用入参并返回确定性假 URL 与过期时间', async () => {
    const fixedNow = new Date('2026-12-24T00:00:00.999Z');
    const fake = new OssFakeSignedUrlSigner({
      baseUrl: 'https://fake-oss.example/',
      ttlSeconds: 300,
      now: () => fixedNow,
    });

    const result = await fake.createSignedUrl({
      objectKey: 'dev/files/session-1/报告.pdf',
      purpose: 'download',
      fileName: '报告.pdf',
      contentType: 'application/pdf',
    });

    const expires = Math.floor(fixedNow.getTime() / 1000) + 300;
    expect(result.expiresAt).toBe(new Date(expires * 1000).toISOString());
    const url = new URL(result.url);
    expect(url.origin).toBe('https://fake-oss.example');
    expect(url.pathname).toBe('/dev/files/session-1/%E6%8A%A5%E5%91%8A.pdf');
    expect(url.searchParams.get('purpose')).toBe('download');
    expect(url.searchParams.get('expires')).toBe(String(expires));
    expect(fake.calls).toEqual([
      {
        objectKey: 'dev/files/session-1/报告.pdf',
        purpose: 'download',
        fileName: '报告.pdf',
        contentType: 'application/pdf',
      },
    ]);

    const preview = await fake.createSignedUrl({
      objectKey: 'dev/files/a.pdf',
      purpose: 'preview',
      now: new Date('2026-01-01T00:00:00.000Z'),
      ttlSeconds: 60,
    });
    expect(preview.expiresAt).toBe(
      new Date(
        (Math.floor(new Date('2026-01-01T00:00:00.000Z').getTime() / 1000) + 60) * 1000,
      ).toISOString(),
    );
    expect(new URL(preview.url).searchParams.get('purpose')).toBe('preview');

    fake.resetCalls();
    expect(fake.calls).toHaveLength(0);
  });

  it('支持自定义 urlFactory，避免依赖真实域名或签名', async () => {
    const fake = new OssFakeSignedUrlSigner({
      now: () => new Date('2026-12-24T00:00:00.000Z'),
      urlFactory: (input, expiresAt) =>
        `https://stub.invalid/${input.objectKey}?purpose=${input.purpose}&expiresAt=${encodeURIComponent(expiresAt)}`,
    });
    const result = await fake.createSignedUrl({
      objectKey: 'dev/a.pdf',
      purpose: 'preview',
    });
    expect(result.url).toBe(
      'https://stub.invalid/dev/a.pdf?purpose=preview&expiresAt=2026-12-24T01%3A00%3A00.000Z',
    );
    expect(result.expiresAt).toBe('2026-12-24T01:00:00.000Z');
  });
});
