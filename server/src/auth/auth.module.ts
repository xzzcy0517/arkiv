import { Module } from '@nestjs/common';
import { AuthSessionService } from './auth-session.service';
import { SetupController } from './setup.controller';
import { SetupService } from './setup.service';

@Module({
  controllers: [SetupController],
  providers: [SetupService, AuthSessionService],
  exports: [AuthSessionService],
})
export class AuthModule {}
