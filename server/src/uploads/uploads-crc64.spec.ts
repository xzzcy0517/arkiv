import { StorageType } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { createValidationPipe, extractValidationIssues } from '../common/pipes/validation.pipe';
import { InitUploadDto } from './uploads.dto';
import {
  FILE_CRC64_MAX_DECIMAL,
  isValidFileCrc64,
  resolveFileCrc64ForStorageType,
  validateFileCrc64,
} from './uploads-crc64';

const baseBody = {
  fileName: '年度报告.pdf',
  totalSize: 10,
  fingerprint: 'a'.repeat(64),
  fileHash: 'b'.repeat(64),
};

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('预期抛出异常，但未抛出');
}

describe('fileCrc64 校验与 InitUploadDto', () => {
  it.each(['0', '1', '9', '123456789', '18446744073709551614', FILE_CRC64_MAX_DECIMAL])(
    '合法无符号 64 位十进制字符串 %s 通过',
    (value) => {
      expect(value.length).toBeLessThanOrEqual(20);
      expect(validateFileCrc64(value)).toBeNull();
      expect(isValidFileCrc64(value)).toBe(true);
    },
  );

  const invalidCases: Array<[string, unknown, string]> = [
    ['空串', '', '不能为空'],
    ['空白串', ' ', '空白'],
    ['前导空格', ' 123', '空白'],
    ['尾随空格', '123 ', '空白'],
    ['换行/制表符', '\t0\n', '空白'],
    ['负号', '-1', '无符号'],
    ['负数大值', '-18446744073709551615', '无符号'],
    ['正号', '+1', '无符号'],
    ['纯字母', 'abc', '无符号'],
    ['数字混字母', '12a', '无符号'],
    ['小数', '1.5', '无符号'],
    ['科学计数法', '1e5', '无符号'],
    ['十六进制', '0x10', '无符号'],
    ['前导零 01', '01', '前导零'],
    ['前导零 00', '00', '前导零'],
    ['前导零 20 位', '00000000000000000001', '前导零'],
    ['超范围 2^64', '18446744073709551616', '超出'],
    ['超范围 20 位全 9', '99999999999999999999', '超出'],
    ['超长 21 位', '100000000000000000000', '长度'],
    ['非 ASCII 数字', '１２３', '无符号'],
    ['空字符', '12\u00003', '无符号'],
  ];

  it.each(invalidCases)('%s（%s）被拒绝', (_label, value, keyword) => {
    const message = validateFileCrc64(value);
    expect(message).not.toBeNull();
    expect(message ?? '').toContain(keyword);
    expect(isValidFileCrc64(value)).toBe(false);
  });

  it('非字符串值均被拒绝（含 null / number / boolean / 对象 / 数组）', () => {
    for (const value of [null, undefined, 0, 123, 18446744073709551615n, true, {}, []]) {
      expect(validateFileCrc64(value)).not.toBeNull();
      expect(isValidFileCrc64(value)).toBe(false);
    }
  });

  it('InitUploadDto：不传 fileCrc64 保持旧请求兼容；传入合法值通过校验', async () => {
    const withoutCrc = plainToInstance(InitUploadDto, baseBody);
    expect(
      await validate(withoutCrc, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
    expect(withoutCrc.fileCrc64).toBeUndefined();

    for (const value of ['0', '123456789', FILE_CRC64_MAX_DECIMAL]) {
      const withCrc = plainToInstance(InitUploadDto, { ...baseBody, fileCrc64: value });
      const errors = await validate(withCrc, { whitelist: true, forbidNonWhitelisted: true });
      expect(errors).toHaveLength(0);
      expect(withCrc.fileCrc64).toBe(value);
    }
  });

  it('InitUploadDto：非法 fileCrc64 返回字段级中文错误，原有字段规则不变', async () => {
    const invalidValues: unknown[] = [
      '',
      ' ',
      '-1',
      'abc',
      '01',
      '18446744073709551616',
      '100000000000000000000',
      0,
      null,
      true,
      [],
    ];
    for (const value of invalidValues) {
      const dto = plainToInstance(InitUploadDto, { ...baseBody, fileCrc64: value });
      const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
      const issues = extractValidationIssues(errors);
      const crcIssue = issues.find((issue) => issue.field === 'fileCrc64');
      expect(crcIssue).toBeDefined();
      expect(crcIssue?.message).toMatch(/[\u4e00-\u9fff]/);
    }

    // 原有字段校验保持原样
    const invalidOriginal = plainToInstance(InitUploadDto, {
      fileName: 'a/b.pdf',
      totalSize: -1,
      fingerprint: 'abc',
      fileHash: 'xyz',
      fileCrc64: '0',
    });
    const originalIssues = extractValidationIssues(
      await validate(invalidOriginal, { whitelist: true, forbidNonWhitelisted: true }),
    );
    expect(originalIssues.find((issue) => issue.field === 'fileName')?.message).toContain(
      '路径分隔符',
    );
    expect(originalIssues.find((issue) => issue.field === 'totalSize')?.message).toContain(
      '不能为负数',
    );
    expect(originalIssues.find((issue) => issue.field === 'fingerprint')?.message).toContain(
      '64 位',
    );
    expect(originalIssues.find((issue) => issue.field === 'fileHash')?.message).toContain('64 位');
    expect(originalIssues.some((issue) => issue.field === 'fileCrc64')).toBe(false);
  });

  it('全局 ValidationPipe 对非法 fileCrc64 抛出 VALIDATION_ERROR 且 details 指向该字段', async () => {
    const pipe = createValidationPipe();
    await expect(
      pipe.transform({ ...baseBody, fileCrc64: '-1' }, { type: 'body', metatype: InitUploadDto }),
    ).rejects.toMatchObject({
      response: {
        code: 'VALIDATION_ERROR',
        message: '请求参数校验失败',
        details: expect.arrayContaining([
          expect.objectContaining({ field: 'fileCrc64' }),
        ]) as unknown,
      },
    });
  });

  it('resolveFileCrc64ForStorageType：LOCAL 可缺省/记录/拒绝非法；OSS 必填且校验格式', () => {
    expect(resolveFileCrc64ForStorageType(StorageType.LOCAL, undefined)).toBeNull();
    expect(resolveFileCrc64ForStorageType(StorageType.LOCAL, '0')).toBe('0');
    expect(resolveFileCrc64ForStorageType(StorageType.LOCAL, FILE_CRC64_MAX_DECIMAL)).toBe(
      FILE_CRC64_MAX_DECIMAL,
    );

    const localInvalid = captureError(() =>
      resolveFileCrc64ForStorageType(StorageType.LOCAL, '01'),
    );
    expect(localInvalid).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'fileCrc64', message: expect.stringContaining('前导零') as string }],
    });

    expect(resolveFileCrc64ForStorageType(StorageType.OSS, '123456789')).toBe('123456789');

    const ossMissing = captureError(() =>
      resolveFileCrc64ForStorageType(StorageType.OSS, undefined),
    );
    expect(ossMissing).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'fileCrc64',
          message: expect.stringContaining('必须提供') as string,
        },
      ],
    });

    const ossInvalid = captureError(() =>
      resolveFileCrc64ForStorageType(StorageType.OSS, '18446744073709551616'),
    );
    expect(ossInvalid).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'fileCrc64', message: expect.stringContaining('超出') as string }],
    });
  });
});
