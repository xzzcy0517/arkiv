import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { Options } from 'pino-http';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Request, Response } from 'express';
import { AppConfigService } from '../../config/app-config.service';
import { AppConfigModule } from '../../config/app-config.module';
import { RequestWithId, resolveRequestId } from '../middleware/request-id.middleware';
import {
  LOG_REDACT_PATHS,
  redactLogLine,
  redactLogMessage,
  redactLogRecord,
  serializeLogErrorForPino,
} from './log-redaction';
import { REDACTED_VALUE, redactSensitiveText, redactSensitiveUrl } from './redact';

function mapLogLevel(level: string): string {
  return level === 'verbose' ? 'trace' : level;
}

/** 构建 pino-http 配置（独立导出便于测试脱敏规则与序列化器）。 */
export function buildPinoHttpOptions(
  config: Pick<AppConfigService, 'nodeEnv' | 'logLevel'>,
): Options {
  return {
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
          headers?: Record<string, string | string[] | undefined>;
        };
        const rawUrl = request.originalUrl ?? request.url ?? '';
        const headers = request.headers ?? {};
        const rawUserAgent = headers['user-agent'];
        const userAgent = Array.isArray(rawUserAgent) ? rawUserAgent.join(' ') : rawUserAgent;
        return {
          id: request.id,
          method: request.method,
          url: redactSensitiveUrl(typeof rawUrl === 'string' ? rawUrl : ''),
          ...(typeof userAgent === 'string' ? { userAgent: redactSensitiveText(userAgent) } : {}),
        };
      },
      res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
      err: (err: unknown) => serializeLogErrorForPino(err),
      msg: (msg: unknown) => redactLogMessage(msg),
    },
    formatters: {
      log: (object) => redactLogRecord(object),
      // 根 bindings 防御性脱敏；child logger bindings 由 hooks.streamWrite 最终兜底。
      bindings: (bindings) => redactLogRecord(bindings),
    },
    hooks: {
      streamWrite: (line) => redactLogLine(line),
    },
    redact: {
      paths: [...LOG_REDACT_PATHS],
      censor: REDACTED_VALUE,
    },
  };
}

@Module({
  imports: [
    LoggerModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: buildPinoHttpOptions(config),
      }),
    }),
  ],
  exports: [LoggerModule],
})
export class LoggingModule {}
