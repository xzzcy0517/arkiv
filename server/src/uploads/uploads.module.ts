import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { OssCompleteService } from './oss-complete.service';
import { OssPartsReconcileService } from './oss-parts-reconcile.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [SettingsModule],
  controllers: [UploadsController],
  providers: [UploadsService, OssPartsReconcileService, OssCompleteService],
  exports: [UploadsService, OssPartsReconcileService, OssCompleteService],
})
export class UploadsModule {}
