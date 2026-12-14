import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getRoot(): { name: string; status: string } {
    return { name: 'arkiv', status: 'ok' };
  }
}
