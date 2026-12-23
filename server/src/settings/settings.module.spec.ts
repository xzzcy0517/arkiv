import { Global, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsModule } from './settings.module';
import { SystemSettingsService } from './system-settings.service';

@Injectable()
class SettingsConsumer {
  constructor(readonly settings: SystemSettingsService) {}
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

@Module({
  imports: [SettingsModule],
  providers: [SettingsConsumer],
  exports: [SettingsConsumer],
})
class SettingsConsumerModule {}

describe('SettingsModule', () => {
  it('导出 SystemSettingsService，供其他模块导入并注入同一实例', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockPrismaModule, MockLoggerModule, SettingsConsumerModule],
    }).compile();

    try {
      const consumer = moduleRef.get(SettingsConsumer);
      expect(consumer.settings).toBeInstanceOf(SystemSettingsService);
      expect(consumer.settings).toBe(moduleRef.select(SettingsModule).get(SystemSettingsService));
    } finally {
      await moduleRef.close();
    }
  });
});
