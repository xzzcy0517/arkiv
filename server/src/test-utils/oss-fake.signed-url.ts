import { encodeOssObjectKeyPath } from '../storage/oss/oss-protocol';
import type {
  OssSignedUrlInput,
  OssSignedUrlResult,
  OssSignedUrlSigner,
} from '../storage/oss/oss-signed-url';

export interface OssFakeSignedUrlSignerOptions {
  /** 假签名 URL 的基础地址（默认 https://fake-oss.invalid），不发起真实请求。 */
  baseUrl?: string;
  /** input.ttlSeconds 未传时使用的默认有效期（秒）。 */
  ttlSeconds?: number;
  now?: () => Date;
  /** 自定义假 URL 生成器；不返回真实签名参数。 */
  urlFactory?: (input: OssSignedUrlInput, expiresAt: string) => string;
}

/**
 * 可复用的签名 URL 测试替身：
 * - 不读取任何真实 AccessKey/Secret，不生成真实签名；
 * - 记录调用入参供端点测试断言 objectKey/purpose/fileName/contentType；
 * - 按与真实服务一致的秒级截断方式计算 expiresAt，返回确定性假 URL。
 */
export class OssFakeSignedUrlSigner implements OssSignedUrlSigner {
  public readonly calls: OssSignedUrlInput[] = [];

  private readonly baseUrl: string;
  private readonly defaultTtlSeconds: number;
  private readonly now: () => Date;
  private readonly urlFactory?: (input: OssSignedUrlInput, expiresAt: string) => string;

  constructor(options: OssFakeSignedUrlSignerOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://fake-oss.invalid').replace(/\/+$/, '');
    this.defaultTtlSeconds = options.ttlSeconds ?? 3600;
    this.now = options.now ?? (() => new Date());
    this.urlFactory = options.urlFactory;
  }

  resetCalls(): void {
    this.calls.length = 0;
  }

  async createSignedUrl(input: OssSignedUrlInput): Promise<OssSignedUrlResult> {
    await Promise.resolve();
    this.calls.push(input);
    const baseTime = input.now ?? this.now();
    const ttlSeconds = input.ttlSeconds ?? this.defaultTtlSeconds;
    const expires = Math.floor(baseTime.getTime() / 1000) + ttlSeconds;
    const expiresAt = new Date(expires * 1000).toISOString();
    if (this.urlFactory) {
      return { url: this.urlFactory(input, expiresAt), expiresAt };
    }
    const query = new URLSearchParams({
      purpose: input.purpose,
      expires: String(expires),
    });
    const url = `${this.baseUrl}/${encodeOssObjectKeyPath(input.objectKey)}?${query.toString()}`;
    return { url, expiresAt };
  }
}
