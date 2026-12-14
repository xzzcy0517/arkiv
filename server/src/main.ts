import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { AppConfigService } from './config/app-config.service';
import { EnvironmentValidationError } from './config/env.validation';

/** 对错误文本中的 MySQL 连接串凭证做脱敏，避免写入日志。 */
function redactSensitive(text: string): string {
  return text.replace(/mysql:\/\/[^\s"'`]+/gi, 'mysql://***');
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    // 初始化失败时不调用 process.abort()，交由下方统一捕获并输出可读错误
    abortOnError: false,
  });

  const config = app.get(AppConfigService);

  configureApplication(app);
  app.enableShutdownHooks();

  await app.listen(config.port);
  Logger.log(`arkiv 后端已启动：http://localhost:${config.port}/api`, 'Bootstrap');
}

void bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');

  if (error instanceof EnvironmentValidationError) {
    logger.error(error.message);
  } else {
    const message = error instanceof Error ? redactSensitive(error.message) : '未知错误';
    logger.error(`服务启动失败：${message}`);
    if (error instanceof Error && error.stack) {
      logger.error(redactSensitive(error.stack));
    }
  }

  process.exit(1);
});
