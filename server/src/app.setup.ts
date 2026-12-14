import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { securityHeadersMiddleware } from './common/middleware/security-headers.middleware';

/**
 * JSON / urlencoded 请求体上限。
 * 仅作用于 application/json 与 application/x-www-form-urlencoded；
 * 后续分片上传接口使用 application/octet-stream 原始流，不经过这两个解析器，
 * 因此不受该上限影响（分片大小限制由上传接口单独校验）。
 */
export const STRUCTURED_BODY_LIMIT = '2mb';

/**
 * 统一的 Express 层应用配置，供 main.ts 与集成测试复用。
 */
export function configureApplication(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.setGlobalPrefix('api');

  app.use(requestIdMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(cookieParser());
  app.use(json({ limit: STRUCTURED_BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: STRUCTURED_BODY_LIMIT }));
}
