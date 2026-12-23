import { Global, Module } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { AliyunStsClient, type AliyunStsClientOptions } from './aliyun-sts.client';
import { STS_CLIENT, type StsClient, type StsClientLogger } from './sts-client.types';

export type CreateStsClientOptions = Omit<
  AliyunStsClientOptions,
  'accessKeyId' | 'accessKeySecret' | 'roleArn' | 'defaultDurationSeconds'
>;

/**
 * 根据应用配置创建 STS 客户端：
 * 永久 AccessKey/Secret 与默认角色 ARN、有效期只从服务端配置读取，入参不可覆盖永久凭证。
 */
export function createStsClientFromConfig(
  config: Pick<
    AppConfigService,
    'ossAccessKeyId' | 'ossAccessKeySecret' | 'ossRoleArn' | 'ossStsDurationSeconds'
  >,
  options: CreateStsClientOptions = {},
): AliyunStsClient {
  return new AliyunStsClient({
    ...options,
    accessKeyId: config.ossAccessKeyId,
    accessKeySecret: config.ossAccessKeySecret,
    roleArn: config.ossRoleArn,
    defaultDurationSeconds: config.ossStsDurationSeconds,
  });
}

function createPinoStsClientLogger(logger: PinoLogger): StsClientLogger {
  return {
    debug: (fields, message) => logger.debug(fields, message),
    info: (fields, message) => logger.info(fields, message),
    warn: (fields, message) => logger.warn(fields, message),
    error: (fields, message) => logger.error(fields, message),
  };
}

@Global()
@Module({
  providers: [
    {
      provide: STS_CLIENT,
      inject: [AppConfigService, { token: PinoLogger, optional: true }],
      useFactory: (config: AppConfigService, pinoLogger?: PinoLogger): StsClient => {
        let logger: StsClientLogger | undefined;
        if (pinoLogger) {
          pinoLogger.setContext(AliyunStsClient.name);
          logger = createPinoStsClientLogger(pinoLogger);
        }
        return createStsClientFromConfig(config, { logger });
      },
    },
  ],
  exports: [STS_CLIENT],
})
export class StsModule {}
