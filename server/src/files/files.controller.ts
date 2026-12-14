import { Controller, Get, Param, Query } from '@nestjs/common';
import { FileItem } from './file.types';
import { FilesService, FileListResult } from './files.service';
import { ListFilesQueryDto } from './files.dto';

@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get()
  async list(@Query() query: ListFilesQueryDto): Promise<FileListResult> {
    return this.filesService.list(query);
  }

  @Get(':id')
  async getById(@Param('id') id: string): Promise<FileItem> {
    return this.filesService.getById(id);
  }
}
