import 'reflect-metadata';
import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { redactSensitiveText } from './common/logging/redact';
import { installShutdownGuard } from './common/shutdown/shutdown';
import { AppConfigService } from './config/app-config.service';
import { EnvironmentValidationError } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
    // 初始化失败时不调用 process.abort()，交由下方统一捕获并输出可读错误
    abortOnError: false,
  });

  app.useLogger(app.get(Logger));
  const config = app.get(AppConfigService);

  configureApplication(app);
  app.enableShutdownHooks();
  installShutdownGuard();

  await app.listen(config.port);
  NestLogger.log(`arkiv 后端已启动：http://localhost:${config.port}/api`, 'Bootstrap');
}

void bootstrap().catch((error: unknown) => {
  const logger = new NestLogger('Bootstrap');

  if (error instanceof EnvironmentValidationError) {
    logger.error(error.message);
  } else {
    const message = error instanceof Error ? redactSensitiveText(error.message) : '未知错误';
    logger.error(`服务启动失败：${message}`);
    if (error instanceof Error && error.stack) {
      logger.error(redactSensitiveText(error.stack));
    }
  }

  process.exit(1);
});
