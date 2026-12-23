import * as http from 'node:http';
import * as https from 'node:https';
import { Readable } from 'node:stream';
import type { OssHttpMethod, OssResponseHeaders } from './oss-client.types';

export interface OssTransportRequest {
  method: OssHttpMethod;
  url: URL;
  headers: Record<string, string>;
  body?: Buffer;
  /** 由客户端超时控制触发，传输层必须中止底层请求。 */
  signal: AbortSignal;
  /** 响应体最大字节数（元数据/错误响应保护），默认 4 MiB。 */
  maxResponseBytes?: number;
}

export interface OssTransportBufferedResponse {
  statusCode: number;
  /** 头名统一小写。 */
  headers: OssResponseHeaders;
  body: Buffer;
}

export interface OssTransportStreamResponse {
  statusCode: number;
  /** 头名统一小写。 */
  headers: OssResponseHeaders;
  stream: Readable;
  /** 主动中止并释放底层连接。 */
  abort(): void;
}

/** 低层 HTTP 传输抽象，便于无网络单测注入替身；生产使用 Node http/https。 */
export interface OssHttpTransport {
  request(input: OssTransportRequest): Promise<OssTransportBufferedResponse>;
  openStream(input: OssTransportRequest): Promise<OssTransportStreamResponse>;
}

export const DEFAULT_OSS_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

function normalizeIncomingHeaders(
  headers: http.IncomingHttpHeaders | Record<string, string | string[] | undefined>,
): OssResponseHeaders {
  const normalized: OssResponseHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    normalized[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return normalized;
}

/** 将底层网络/中止错误包装为不含请求 URL、请求头与凭证的安全错误。 */
function toSafeTransportError(error: unknown): Error {
  const rawCode =
    typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const code =
    typeof rawCode === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(rawCode) ? rawCode : undefined;
  if (!code) return new Error('OSS network request failed');
  const safe = new Error(`OSS network request failed (${code})`);
  Object.assign(safe, { code });
  return safe;
}

function selectHttpModule(url: URL): typeof http | typeof https {
  return url.protocol === 'http:' ? http : https;
}

export function createNodeOssHttpTransport(): OssHttpTransport {
  // 复用连接降低 TLS 开销；不设置 maxSockets 上限，避免单个慢请求占用队列阻塞其他接口
  const httpAgent = new http.Agent({ keepAlive: true, maxFreeSockets: 16 });
  const httpsAgent = new https.Agent({ keepAlive: true, maxFreeSockets: 16 });

  return {
    request(input: OssTransportRequest): Promise<OssTransportBufferedResponse> {
      return new Promise((resolve, reject) => {
        if (input.signal.aborted) {
          reject(new Error('Request timed out'));
          return;
        }
        const lib = selectHttpModule(input.url);
        const selectedAgent = input.url.protocol === 'https:' ? httpsAgent : httpAgent;
        const maxResponseBytes = input.maxResponseBytes ?? DEFAULT_OSS_MAX_RESPONSE_BYTES;
        let settled = false;

        const fail = (error: Error): void => {
          if (settled) return;
          settled = true;
          reject(error);
        };

        const outgoing = lib.request(
          input.url,
          {
            method: input.method,
            headers: input.headers,
            agent: selectedAgent,
            signal: input.signal,
          },
          (incoming) => {
            const chunks: Buffer[] = [];
            let totalBytes = 0;

            incoming.on('data', (chunk: Buffer | string) => {
              if (settled) return;
              const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
              totalBytes += buffer.length;
              if (totalBytes > maxResponseBytes) {
                settled = true;
                incoming.destroy();
                outgoing.destroy();
                reject(new Error('OSS response body too large'));
                return;
              }
              chunks.push(buffer);
            });
            incoming.on('end', () => {
              if (settled) return;
              settled = true;
              resolve({
                statusCode: incoming.statusCode ?? 0,
                headers: normalizeIncomingHeaders(incoming.headers),
                body: Buffer.concat(chunks, totalBytes),
              });
            });
            incoming.on('error', (error) => fail(toSafeTransportError(error)));
          },
        );

        outgoing.on('error', (error) => fail(toSafeTransportError(error)));
        if (input.body && input.body.length > 0) {
          outgoing.end(input.body);
        } else {
          outgoing.end();
        }
      });
    },

    openStream(input: OssTransportRequest): Promise<OssTransportStreamResponse> {
      return new Promise((resolve, reject) => {
        if (input.signal.aborted) {
          reject(new Error('Request timed out'));
          return;
        }
        const lib = selectHttpModule(input.url);
        const selectedAgent = input.url.protocol === 'https:' ? httpsAgent : httpAgent;
        let settled = false;

        const outgoing = lib.request(
          input.url,
          {
            method: input.method,
            headers: input.headers,
            agent: selectedAgent,
            signal: input.signal,
          },
          (incoming) => {
            if (settled) return;
            settled = true;
            resolve({
              statusCode: incoming.statusCode ?? 0,
              headers: normalizeIncomingHeaders(incoming.headers),
              stream: incoming,
              abort: () => {
                incoming.destroy();
                outgoing.destroy();
              },
            });
          },
        );

        outgoing.on('error', (error) => {
          if (settled) return;
          settled = true;
          reject(toSafeTransportError(error));
        });
        outgoing.end();
      });
    },
  };
}
