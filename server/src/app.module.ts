import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ServeStaticModule } from '@nestjs/serve-static';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AdminsModule } from './admins/admins.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { RolesGuard } from './auth/roles.guard';
import { SessionAuthGuard } from './auth/session-auth.guard';
import { AppConfigModule } from './config/app-config.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { FilesModule } from './files/files.module';
import { HealthModule } from './common/health/health.module';
import { LoggingModule } from './common/logging/logging.module';
import { PROJECT_ROOT } from './config/config-paths';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { StartupCheckModule } from './common/startup/startup-check.module';
import { PublicConfigController } from './config/public-config.controller';
import { OssModule } from './storage/oss/oss.module';
import { StsModule } from './storage/oss/sts.module';
import { PrismaModule } from './prisma/prisma.module';
import { SettingsModule } from './settings/settings.module';
import { StorageModule } from './storage/storage.module';
import { TasksModule } from './tasks/tasks.module';
import { UploadsModule } from './uploads/uploads.module';

const WEB_DIST_DIR = path.resolve(PROJECT_ROOT, 'web', 'dist');
const HAS_WEB_DIST = existsSync(path.join(WEB_DIST_DIR, 'index.html'));
const FRONTEND_MODULES = HAS_WEB_DIST
  ? [
      ServeStaticModule.forRoot({
        rootPath: WEB_DIST_DIR,
        // 排除 /api，未知 API 路径仍由全局异常过滤器返回统一 JSON 404
        exclude: ['/api', '/api/*path'],
      }),
    ]
  : [];

@Module({
  imports: [
    ...FRONTEND_MODULES,
    ScheduleModule.forRoot(),
    AppConfigModule,
    AuthModule,
    AdminsModule,
    FilesModule,
    LoggingModule,
    PrismaModule,
    SettingsModule,
    StorageModule,
    OssModule,
    StsModule,
    UploadsModule,
    TasksModule,
    StartupCheckModule,
    HealthModule,
  ],
  controllers: [AppController, PublicConfigController],
  providers: [
    { provide: APP_GUARD, useClass: SessionAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
})
export class AppModule {}
