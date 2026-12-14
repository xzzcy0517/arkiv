import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Request, Response } from 'express';
import { AppConfigService } from '../../config/app-config.service';
import { AppConfigModule } from '../../config/app-config.module';
import { RequestWithId, resolveRequestId } from '../middleware/request-id.middleware';

function mapLogLevel(level: string): string {
  return level === 'verbose' ? 'trace' : level;
}

@Module({
  imports: [
    LoggerModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: {
          level: config.nodeEnv === 'test' ? 'silent' : mapLogLevel(config.logLevel),
          genReqId: (req: IncomingMessage, res: ServerResponse) =>
            resolveRequestId(req as unknown as Request, res as unknown as Response),
          customProps: (req: IncomingMessage) => {
            const request = req as RequestWithId;
            return {
              requestId: request.id,
              userId: request.user?.id,
            };
          },
          serializers: {
            req: (req: IncomingMessage) => {
              const request = req as IncomingMessage & {
                id?: string;
                originalUrl?: string;
              };
              return {
                id: request.id,
                method: request.method,
                url: request.originalUrl ?? request.url,
                userAgent: request.headers['user-agent'],
              };
            },
            res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
          },
          redact: {
            paths: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers["set-cookie"]',
              'password',
              '*.password',
              'oldPassword',
              '*.oldPassword',
              'newPassword',
              '*.newPassword',
              'initialPassword',
              '*.initialPassword',
              'token',
              '*.token',
              'tokenHash',
              '*.tokenHash',
              'cookie',
              '*.cookie',
            ],
            censor: '[REDACTED]',
          },
        },
      }),
    }),
  ],
  exports: [LoggerModule],
})
export class LoggingModule {}
