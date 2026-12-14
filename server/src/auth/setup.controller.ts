import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { Response } from 'express';
import { Public } from './decorators/public.decorator';
import { AuthSessionService } from './auth-session.service';
import { PublicUser } from './auth.types';
import { SetupInitDto } from './setup.dto';
import { SetupService } from './setup.service';

@Public()
@Controller('setup')
export class SetupController {
  constructor(
    private readonly setupService: SetupService,
    private readonly authSessions: AuthSessionService,
  ) {}

  @Get('status')
  async status(): Promise<{ initialized: boolean }> {
    return this.setupService.getStatus();
  }

  @Post('init')
  @HttpCode(HttpStatus.CREATED)
  async init(
    @Body() dto: SetupInitDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const result = await this.setupService.init(dto);
    this.authSessions.setSessionCookie(res, result.token, result.expiresAt);
    return result.user;
  }
}
