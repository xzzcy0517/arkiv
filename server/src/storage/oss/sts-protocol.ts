import { createHmac } from 'node:crypto';

/**
 * 阿里云 STS RPC 风格请求签名（API Version 2015-04-01）。
 * 参考官方签名机制：
 * - 参数（不含 Signature）按名称字典序升序后做 RFC 3986 编码并以 `&` 连接；
 * - StringToSign = HTTPMethod + `&` + percentEncode(`/`) + `&` + percentEncode(CanonicalizedQueryString)；
 * - Signature = Base64(HMAC-SHA1(AccessKeySecret + `&`, StringToSign))。
 */

export type StsHttpMethod = 'GET' | 'POST';

/** RFC 3986 百分号编码：空格编码为 %20，额外编码 `!'()*`，保留 `-_.~`。 */
export function percentEncodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** 按参数名校验并生成 CanonicalizedQueryString（不含 `?`，参数名升序）。 */
export function buildStsCanonicalizedQuery(params: Readonly<Record<string, string>>): string {
  return Object.entries(params)
    .filter(([key]) => key !== 'Signature')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${percentEncodeRfc3986(key)}=${percentEncodeRfc3986(value)}`)
    .join('&');
}

/** 生成 RPC 签名的 StringToSign（HTTPMethod&%2F&percentEncode(CanonicalizedQueryString)）。 */
export function buildStsStringToSign(method: StsHttpMethod, canonicalizedQuery: string): string {
  return `${method}&${percentEncodeRfc3986('/')}&${percentEncodeRfc3986(canonicalizedQuery)}`;
}

export interface SignStsRpcParamsInput {
  method: StsHttpMethod;
  /** 除 Signature 外的全部公共/业务参数；值为字符串。 */
  params: Readonly<Record<string, string>>;
  accessKeySecret: string;
}

export interface SignedStsRpcRequest {
  canonicalizedQuery: string;
  stringToSign: string;
  signature: string;
  /**
   * 已包含 Signature 的 application/x-www-form-urlencoded 请求体。
   * 使用 POST 时直接发送；GET 时也可作为查询串（本客户端默认使用 POST，避免敏感参数出现在 URL）。
   */
  body: string;
}

/**
 * 生成 STS RPC 请求签名与编码后的请求体。
 * 注意：永久 AccessKeySecret 只作为 HMAC 密钥参与计算，不会出现在返回值或请求体中。
 */
export function signStsRpcParams(input: SignStsRpcParamsInput): SignedStsRpcRequest {
  const canonicalizedQuery = buildStsCanonicalizedQuery(input.params);
  const stringToSign = buildStsStringToSign(input.method, canonicalizedQuery);
  const signature = createHmac('sha1', `${input.accessKeySecret}&`)
    .update(stringToSign, 'utf8')
    .digest('base64');
  return {
    canonicalizedQuery,
    stringToSign,
    signature,
    body: `${canonicalizedQuery}&Signature=${percentEncodeRfc3986(signature)}`,
  };
}

/** 将 Date 格式化为 STS 要求的 UTC ISO 8601 时间（精确到秒，无毫秒）。 */
export function formatStsTimestamp(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new RangeError('STS 请求时间无效');
  }
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
