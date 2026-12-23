import { Module } from '@nestjs/common';
import { SettingsModule } from '../../settings/settings.module';
import { UploadsModule } from '../../uploads/uploads.module';
import { StartupCheckService } from './startup-check.service';

@Module({
  imports: [SettingsModule, UploadsModule],
  providers: [StartupCheckService],
  exports: [StartupCheckService],
})
export class StartupCheckModule {}
