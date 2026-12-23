import { Global, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { OssConfigStatusService } from './oss-config-status.service';
import { OssStsCredentialsService } from './oss-sts-credentials.service';
import { SettingsModule } from './settings.module';
import { StorageConnectionTestService } from './storage-connection-test.service';
import { StorageSettingsService } from './storage-settings.service';
import { SystemSettingsService } from './system-settings.service';

@Injectable()
class SettingsConsumer {
  constructor(
    readonly settings: SystemSettingsService,
    readonly ossConfigStatus: OssConfigStatusService,
    readonly ossStsCredentials: OssStsCredentialsService,
    readonly storageConnectionTest: StorageConnectionTestService,
    readonly storageSettings: StorageSettingsService,
  ) {}
}

@Global()
@Module({
  providers: [{ provide: PrismaService, useValue: { systemSetting: {} } }],
  exports: [PrismaService],
})
class MockPrismaModule {}

@Global()
@Module({
  providers: [
    {
      provide: PinoLogger,
      useValue: { setContext: jest.fn(), warn: jest.fn(), info: jest.fn() },
    },
  ],
  exports: [PinoLogger],
})
class MockLoggerModule {}

@Global()
@Module({
  providers: [{ provide: AppConfigService, useValue: {} }],
  exports: [AppConfigService],
})
class MockConfigModule {}

@Module({
  imports: [SettingsModule],
  providers: [SettingsConsumer],
  exports: [SettingsConsumer],
})
class SettingsConsumerModule {}

describe('SettingsModule', () => {
  it('导出存储设置相关服务，供其他模块导入并注入同一实例', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockPrismaModule, MockLoggerModule, MockConfigModule, SettingsConsumerModule],
    }).compile();

    try {
      const consumer = moduleRef.get(SettingsConsumer);
      expect(consumer.settings).toBeInstanceOf(SystemSettingsService);
      expect(consumer.settings).toBe(moduleRef.select(SettingsModule).get(SystemSettingsService));
      expect(consumer.ossConfigStatus).toBeInstanceOf(OssConfigStatusService);
      expect(consumer.ossConfigStatus).toBe(
        moduleRef.select(SettingsModule).get(OssConfigStatusService),
      );
      expect(consumer.ossStsCredentials).toBeInstanceOf(OssStsCredentialsService);
      expect(consumer.ossStsCredentials).toBe(
        moduleRef.select(SettingsModule).get(OssStsCredentialsService),
      );
      expect(consumer.storageConnectionTest).toBeInstanceOf(StorageConnectionTestService);
      expect(consumer.storageConnectionTest).toBe(
        moduleRef.select(SettingsModule).get(StorageConnectionTestService),
      );
      expect(consumer.storageSettings).toBeInstanceOf(StorageSettingsService);
      expect(consumer.storageSettings).toBe(
        moduleRef.select(SettingsModule).get(StorageSettingsService),
      );
    } finally {
      await moduleRef.close();
    }
  });
});
