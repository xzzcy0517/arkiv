import { Module } from '@nestjs/common';
import { StartupCheckService } from './startup-check.service';

@Module({
  providers: [StartupCheckService],
  exports: [StartupCheckService],
})
export class StartupCheckModule {}
