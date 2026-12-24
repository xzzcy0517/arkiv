import { Module } from '@nestjs/common';
import { OssModule } from '../storage/oss/oss.module';
import { FileStreamService } from './file-stream.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { OssFileSignedUrlService } from './oss-file-signed-url.service';

@Module({
  imports: [OssModule],
  controllers: [FilesController],
  providers: [FilesService, FileStreamService, OssFileSignedUrlService],
  exports: [FilesService, FileStreamService, OssFileSignedUrlService],
})
export class FilesModule {}
