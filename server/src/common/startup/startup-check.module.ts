import { Module } from '@nestjs/common';
import { SettingsModule } from '../../settings/settings.module';
import { StartupCheckService } from './startup-check.service';

@Module({
  imports: [SettingsModule],
  providers: [StartupCheckService],
  exports: [StartupCheckService],
})
export class StartupCheckModule {}
