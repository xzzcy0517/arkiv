import { Logger } from '@nestjs/common';

export const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * 在 Nest 的 shutdown hooks 基础上增加日志与超时兜底：
 * 收到 SIGTERM/SIGINT 后，Nest 会关闭 HTTP 服务并触发模块销毁钩子（断开 Prisma 等）；
 * 若超过 timeoutMs 仍未退出，则强制结束进程，避免无限挂起。
 */
export function installShutdownGuard(timeoutMs = SHUTDOWN_TIMEOUT_MS): void {
  const logger = new Logger('Shutdown');
  let guardInstalled = false;

  const onSignal = (signal: NodeJS.Signals): void => {
    if (guardInstalled) {
      return;
    }
    guardInstalled = true;
    logger.log(`收到 ${signal} 信号，开始优雅退出...`);
    const timer = setTimeout(() => {
      logger.error(`优雅退出超时（${timeoutMs}ms），强制结束进程`);
      process.exit(1);
    }, timeoutMs);
    timer.unref();
    process.once('exit', () => clearTimeout(timer));
  };

  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('SIGINT', () => onSignal('SIGINT'));
}
