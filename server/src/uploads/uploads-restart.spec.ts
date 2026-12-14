import { createHash } from 'node:crypto';
import request from 'supertest';
import { createTestApp, TestAppContext } from '../test-utils/app';
import { createTestUser, loginTestUser } from '../test-utils/auth';
import { resetTestDatabase } from '../test-utils/database';
import { resetTestStorage } from '../test-utils/storage';
import { StorageService } from '../storage/storage.types';

function sha256(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

function md5(input: Buffer): string {
  return createHash('md5').update(input).digest('hex');
}

function initBody(fileName: string, content: Buffer) {
  const fileHash = sha256(content);
  const fingerprint = sha256(`${fileName}\n${content.length}\n1700000000000\n${fileHash}`);
  return { fileName, totalSize: content.length, fingerprint, fileHash };
}

describe('服务重启后上传续传恢复', () => {
  it('重启应用后会话与分片仍在，可查询、续传并完成合并', async () => {
    const content = Buffer.from('restart-resume-content');
    const body = initBody('续传.bin', content);
    const first = await createTestApp();
    let sessionId: string;
    try {
      await resetTestDatabase(first.prisma);
      await resetTestStorage(first.app.get(StorageService));
      await createTestUser(first.prisma, { username: 'restart_user' });
      const cookie = await loginTestUser(first.app, 'restart_user', 'TestPass1');
      const init = await request(first.app.getHttpServer())
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(init.status).toBe(200);
      sessionId = (init.body as { sessionId: string }).sessionId;
      const upload = await request(first.app.getHttpServer())
        .put(`/api/uploads/${sessionId}/chunks/0`)
        .set('Cookie', cookie)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Chunk-MD5', md5(content))
        .send(content);
      expect(upload.status).toBe(200);
    } finally {
      await first.app.close();
    }

    const second: TestAppContext = await createTestApp();
    try {
      const cookie = await loginTestUser(second.app, 'restart_user', 'TestPass1');
      const queried = await request(second.app.getHttpServer())
        .get(`/api/uploads/${sessionId}`)
        .set('Cookie', cookie);
      expect(queried.status).toBe(200);
      expect(queried.body).toMatchObject({
        sessionId,
        status: 'ACTIVE',
        uploadedChunks: [0],
        missingChunks: [],
      });

      const reinit = await request(second.app.getHttpServer())
        .post('/api/uploads/init')
        .set('Cookie', cookie)
        .send(body);
      expect(reinit.status).toBe(200);
      expect(reinit.body).toMatchObject({
        sessionId,
        status: 'resumed',
        uploadedChunks: [0],
        missingChunks: [],
      });

      const complete = await request(second.app.getHttpServer())
        .post(`/api/uploads/${sessionId}/complete`)
        .set('Cookie', cookie);
      expect(complete.status).toBe(200);
      expect(complete.body).toMatchObject({
        originalName: '续传.bin',
        size: content.length,
      });
    } finally {
      await second.app.close();
    }
  });
});
