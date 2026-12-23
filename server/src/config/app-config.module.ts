import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfigService } from './app-config.service';
import { ENV_FILE_PATHS } from './config-paths';
import { validateEnvironment } from './env.validation';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: false,
      envFilePath: ENV_FILE_PATHS,
      validate: validateEnvironment,
      // 校验后的 ValidatedEnv 是唯一配置来源：避免缺失/非法变量回退读取 process.env 原始值
      // （例如无效 OSS_ENDPOINT 或 AccessKey 被再次用于展示或客户端配置）。
      skipProcessEnv: true,
    }),
  ],
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class AppConfigModule {}
