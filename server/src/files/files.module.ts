import { Module } from '@nestjs/common';
import { FileStreamService } from './file-stream.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  controllers: [FilesController],
  providers: [FilesService, FileStreamService],
  exports: [FilesService, FileStreamService],
})
export class FilesModule {}
