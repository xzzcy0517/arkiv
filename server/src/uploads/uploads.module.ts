import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { OssPartsReconcileService } from './oss-parts-reconcile.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [SettingsModule],
  controllers: [UploadsController],
  providers: [UploadsService, OssPartsReconcileService],
  exports: [UploadsService, OssPartsReconcileService],
})
export class UploadsModule {}
