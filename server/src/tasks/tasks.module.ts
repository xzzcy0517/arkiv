import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { UploadsModule } from '../uploads/uploads.module';
import { CleanupService } from './cleanup.service';

@Module({
  imports: [UploadsModule, FilesModule],
  providers: [CleanupService],
  exports: [CleanupService],
})
export class TasksModule {}
