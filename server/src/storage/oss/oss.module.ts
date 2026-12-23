import { Global, Module } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { AliyunOssClient, type AliyunOssClientOptions } from './aliyun-oss.client';
import { OSS_CLIENT, type OssClient, type OssClientLogger } from './oss-client.types';
import {
  createOssSignedUrlSignerFromConfig,
  OSS_SIGNED_URL_SIGNER,
  type OssSignedUrlSigner,
} from './oss-signed-url';
import { STS_CLIENT, type StsClient } from './sts-client.types';
import { StsModule } from './sts.module';

export type CreateOssClientOptions = Omit<
  AliyunOssClientOptions,
  'bucket' | 'endpoint' | 'accessKeyId' | 'accessKeySecret'
>;

/**
 * 根据应用配置创建服务端 OSS 客户端。
 * Endpoint 来自 AppConfigService.ossServerEndpoint（已按 OSS_USE_INTERNAL_ENDPOINT 选择内网/外网）；
 * 配置缺失时不阻止应用启动，具体操作会抛出 STORAGE_NOT_CONFIGURED。
 */
export function createOssClientFromConfig(
  config: Pick<
    AppConfigService,
    'ossBucket' | 'ossServerEndpoint' | 'ossAccessKeyId' | 'ossAccessKeySecret'
  >,
  options: CreateOssClientOptions = {},
): AliyunOssClient {
  return new AliyunOssClient({
    ...options,
    bucket: config.ossBucket,
    endpoint: config.ossServerEndpoint,
    accessKeyId: config.ossAccessKeyId,
    accessKeySecret: config.ossAccessKeySecret,
  });
}

/** 将 PinoLogger 适配为 OssClientLogger；只输出客户端提供的脱敏安全字段。 */
export function createPinoOssClientLogger(logger: PinoLogger): OssClientLogger {
  return {
    debug: (fields, message) => logger.debug(fields, message),
    info: (fields, message) => logger.info(fields, message),
    warn: (fields, message) => logger.warn(fields, message),
    error: (fields, message) => logger.error(fields, message),
  };
}

@Global()
@Module({
  imports: [StsModule],
  providers: [
    {
      provide: OSS_CLIENT,
      inject: [AppConfigService, { token: PinoLogger, optional: true }],
      useFactory: (config: AppConfigService, pinoLogger?: PinoLogger): OssClient => {
        let logger: OssClientLogger | undefined;
        if (pinoLogger) {
          pinoLogger.setContext(AliyunOssClient.name);
          logger = createPinoOssClientLogger(pinoLogger);
        }
        return createOssClientFromConfig(config, { logger });
      },
    },
    {
      provide: OSS_SIGNED_URL_SIGNER,
      inject: [AppConfigService, STS_CLIENT],
      useFactory: (config: AppConfigService, stsClient: StsClient): OssSignedUrlSigner =>
        createOssSignedUrlSignerFromConfig(config, stsClient),
    },
  ],
  exports: [OSS_CLIENT, OSS_SIGNED_URL_SIGNER],
})
export class OssModule {}
