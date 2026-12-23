import { PrismaClient } from '@prisma/client';

/** 清空测试库业务数据并恢复 setup_state 初始行。 */
export async function resetTestDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.storageDeletionTask.deleteMany();
  await prisma.systemSetting.deleteMany();
  await prisma.uploadChunk.deleteMany();
  await prisma.uploadSession.deleteMany();
  await prisma.file.deleteMany();
  await prisma.authSession.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$executeRawUnsafe('DELETE FROM setup_state');
  await prisma.$executeRawUnsafe('INSERT INTO setup_state (id) VALUES (1)');
}
