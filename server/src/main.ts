import 'reflect-metadata';
import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { redactSensitiveText } from './common/logging/redact';
import { installShutdownGuard } from './common/shutdown/shutdown';
import { StartupCheckError, StartupCheckService } from './common/startup/startup-check.service';
import { AppConfigService } from './config/app-config.service';
import { EnvironmentValidationError } from './config/env.validation';
import { readAppVersion } from './config/version';

let app: NestExpressApplication | undefined;

async function bootstrap(): Promise<void> {
  app = await NestFactory.create<NestExpressApplication>(AppModule, {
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

  // 启动自检必须在监听端口前完成：失败快速退出并给出可读提示
  await app.get(StartupCheckService).assertReady();

  await app.listen(config.port);
  NestLogger.log(
    `arkiv v${readAppVersion()} 已启动：http://localhost:${config.port}/api`,
    'Bootstrap',
  );
  NestLogger.log(`数据目录：${config.dataDir}`, 'Bootstrap');
  NestLogger.log(
    `关键限制：单文件上限 ${config.maxFileSize} 字节，分片大小 ${config.chunkSize} 字节，同时上传 ${config.uploadMaxFiles} 个，分片并发 ${config.uploadChunkConcurrency}，分片重试 ${config.uploadChunkRetry} 次，每页 ${config.pageSize} 条`,
    'Bootstrap',
  );
}

void bootstrap().catch(async (error: unknown) => {
  let message: string;
  let showStack = false;

  if (error instanceof EnvironmentValidationError || error instanceof StartupCheckError) {
    message = error.message;
  } else {
    message = error instanceof Error ? redactSensitiveText(error.message) : '未知错误';
    showStack = error instanceof Error && !!error.stack;
  }

  // 启动失败使用同步写 stderr，确保日志在进程退出前不会丢失
  process.stderr.write(`[Bootstrap] 服务启动失败：${message}\n`);
  if (showStack && error instanceof Error && error.stack) {
    process.stderr.write(`${redactSensitiveText(error.stack)}\n`);
  }

  try {
    await app?.close();
  } catch {
    // 忽略关闭异常，确保进程能退出
  }
  process.exit(1);
});
