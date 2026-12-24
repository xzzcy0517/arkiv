import { Module } from '@nestjs/common';
import { OssModule } from '../storage/oss/oss.module';
import { FileStreamService } from './file-stream.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { OssFileSignedUrlService } from './oss-file-signed-url.service';
import { OssSvgProxyService } from './oss-svg-proxy.service';
import { StorageDeletionTasksService } from './storage-deletion-tasks.service';

@Module({
  imports: [OssModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    FileStreamService,
    OssFileSignedUrlService,
    OssSvgProxyService,
    StorageDeletionTasksService,
  ],
  exports: [
    FilesService,
    FileStreamService,
    OssFileSignedUrlService,
    OssSvgProxyService,
    StorageDeletionTasksService,
  ],
})
export class FilesModule {}
