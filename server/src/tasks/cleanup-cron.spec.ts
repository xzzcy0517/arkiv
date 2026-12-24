import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import { configureApplication } from '../app.setup';
import { PrismaService } from '../prisma/prisma.service';
import { OSS_CLIENT } from '../storage/oss/oss-client.types';
import { StorageService } from '../storage/storage.types';
import { resetTestDatabase } from '../test-utils/database';
import { OssFakeClient } from '../test-utils/oss-fake.client';
import { resetTestStorage } from '../test-utils/storage';

describe('清理定时任务自动执行', () => {
  it('按 CLEANUP_CRON 周期自动清理过期上传会话与登录会话', async () => {
    process.env.CLEANUP_CRON = '*/1 * * * * *';
    const { AppModule } = await import('../app.module');
    const ossFake = new OssFakeClient({ bucket: 'arkiv-cleanup-cron-test-bucket' });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OSS_CLIENT)
      .useValue(ossFake)
      .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApplication(app);
    await app.init();
    try {
      const prisma = app.get(PrismaService);
      const storage = app.get(StorageService);
      await resetTestDatabase(prisma);
      await resetTestStorage(storage);

      const user = await prisma.user.create({
        data: { username: 'cron_user', passwordHash: 'hash', role: 'SUB_ADMIN' },
      });
      const sessionId = '123e4567-e89b-42d3-a456-426614174000';
      await prisma.uploadSession.create({
        data: {
          id: sessionId,
          userId: user.id,
          fingerprint: 'a'.repeat(64),
          originalName: 'cron.bin',
          totalSize: 1n,
          chunkSize: 1,
          totalChunks: 1,
          fileHash: 'b'.repeat(64),
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() - 1000),
        },
      });
      const authSession = await prisma.authSession.create({
        data: {
          userId: user.id,
          tokenHash: createHash('sha256').update('cron-token').digest('hex'),
          expiresAt: new Date(Date.now() - 1000),
        },
      });

      // 等待最多 4 秒让每秒触发的定时任务执行
      let expired = false;
      let authDeleted = false;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const [sessionRow, authRow] = await Promise.all([
          prisma.uploadSession.findUnique({ where: { id: sessionId } }),
          prisma.authSession.findUnique({ where: { id: authSession.id } }),
        ]);
        expired = sessionRow?.status === 'EXPIRED';
        authDeleted = authRow === null;
        if (expired && authDeleted) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(expired).toBe(true);
      expect(authDeleted).toBe(true);
    } finally {
      await app.close();
      delete process.env.CLEANUP_CRON;
    }
  }, 15000);
});
