import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthSessionService } from './auth-session.service';
import { AuthService } from './auth.service';
import { SetupController } from './setup.controller';
import { SetupService } from './setup.service';

@Module({
  controllers: [SetupController, AuthController],
  providers: [SetupService, AuthService, AuthSessionService],
  exports: [AuthSessionService],
})
export class AuthModule {}
