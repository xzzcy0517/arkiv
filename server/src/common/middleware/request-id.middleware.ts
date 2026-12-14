import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

export interface RequestWithId extends Request {
  id: string;
  user?: {
    id: string;
    username: string;
    displayName: string | null;
    role: string;
    sessionId: string;
  };
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/** 解析或生成请求 ID：优先采用合法的 x-request-id 头，否则生成 UUID。 */
export function resolveRequestId(req: Request, res?: Response): string {
  const existing = (req as Partial<RequestWithId>).id;
  if (typeof existing === 'string' && REQUEST_ID_PATTERN.test(existing)) {
    res?.setHeader('x-request-id', existing);
    return existing;
  }

  const header = req.headers['x-request-id'];
  const candidate = Array.isArray(header) ? header[0] : header;
  const id =
    typeof candidate === 'string' && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID();
  (req as RequestWithId).id = id;
  res?.setHeader('x-request-id', id);
  return id;
}

/** 为每个请求挂载 requestId 并回写 x-request-id 响应头。 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  resolveRequestId(req, res);
  next();
}
