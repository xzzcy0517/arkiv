import { IsInt, IsString, MinLength } from 'class-validator';
import { createValidationPipe, extractValidationIssues } from './validation.pipe';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

class SampleDto {
  @IsString({ message: '名称必须为字符串' })
  name!: string;

  @IsInt({ message: '数量必须为整数' })
  count!: number;
}

describe('ValidationPipe 中文错误', () => {
  it('提取字段错误并保留自定义中文消息', async () => {
    const dto = plainToInstance(SampleDto, { name: 123, count: 'abc' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    const issues = extractValidationIssues(errors);
    expect(issues).toEqual(
      expect.arrayContaining([
        { field: 'name', message: '名称必须为字符串' },
        { field: 'count', message: '数量必须为整数' },
      ]),
    );
  });

  it('默认英文约束映射为中文', async () => {
    class DefaultDto {
      @IsString()
      @MinLength(3)
      code!: string;
    }
    const errors = await validate(plainToInstance(DefaultDto, { code: 'a' }));
    const issues = extractValidationIssues(errors);
    expect(issues[0]?.field).toBe('code');
    expect(issues[0]?.message).toContain('code');
    expect(issues.some((issue) => /[\u4e00-\u9fff]/.test(issue.message))).toBe(true);
  });

  it('全局管道开启白名单并拒绝未知字段', async () => {
    const pipe = createValidationPipe();
    await expect(
      pipe.transform({ name: 'ok', count: 1, extra: true }, { type: 'body', metatype: SampleDto }),
    ).rejects.toMatchObject({
      response: {
        code: 'VALIDATION_ERROR',
        message: '请求参数校验失败',
      },
    });
  });
});
