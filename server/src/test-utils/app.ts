import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';

export interface TestAppContext {
  app: NestExpressApplication;
  prisma: PrismaService;
}

/** 创建使用独立测试库与真实 AppModule 的集成测试应用。 */
export async function createTestApp(): Promise<TestAppContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApplication(app);
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}
