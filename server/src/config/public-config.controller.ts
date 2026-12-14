import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { AppConfigService } from './app-config.service';

export interface PublicConfig {
  maxFileSize: number;
  chunkSize: number;
  uploadMaxFiles: number;
  uploadChunkConcurrency: number;
  uploadChunkRetry: number;
  pageSize: number;
}

@Public()
@Controller('config')
export class PublicConfigController {
  constructor(private readonly config: AppConfigService) {}

  @Get('public')
  getPublicConfig(): PublicConfig {
    return {
      maxFileSize: this.config.maxFileSize,
      chunkSize: this.config.chunkSize,
      uploadMaxFiles: this.config.uploadMaxFiles,
      uploadChunkConcurrency: this.config.uploadChunkConcurrency,
      uploadChunkRetry: this.config.uploadChunkRetry,
      pageSize: this.config.pageSize,
    };
  }
}
