import * as os from 'node:os';
import * as path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const errorLog = jest.fn();
  const logger = {
    setContext: jest.fn(),
    error: errorLog,
  } as unknown as PinoLogger;

  let tempDir: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'arkiv-health-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('数据库与存储正常时返回 ok', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ 1: 1 }]),
    } as unknown as PrismaService;
    const config = { dataDir: tempDir } as AppConfigService;
    const service = new HealthService(prisma, config, logger);
    const result = await service.check();
    expect(result.ok).toBe(true);
    expect(result.body).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', storage: 'ok' },
    });
    expect(new Date(result.body.timestamp).toISOString()).toBe(result.body.timestamp);
  });

  it('数据库异常且目录不可写时返回 error 且不泄露细节', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('mysql://root:secret@localhost/db')),
    } as unknown as PrismaService;
    const notADir = path.join(tempDir, 'file');
    await writeFile(notADir, 'x');
    const config = { dataDir: notADir } as AppConfigService;
    const service = new HealthService(prisma, config, logger);
    const result = await service.check();
    expect(result.ok).toBe(false);
    expect(result.body).toMatchObject({
      status: 'error',
      checks: { database: 'error', storage: 'error' },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(errorLog).toHaveBeenCalled();
  });
});
