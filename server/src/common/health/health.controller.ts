import { Controller, Get, Res } from '@nestjs/common';
import { Public } from '../../auth/decorators/public.decorator';
import { Response } from 'express';
import { HealthResult, HealthService } from './health.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResult['body']> {
    const result = await this.healthService.check();
    res.status(result.ok ? 200 : 503);
    return result.body;
  }
}
