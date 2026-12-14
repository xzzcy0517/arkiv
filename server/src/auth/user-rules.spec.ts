import { createValidationPipe } from '../common/pipes/validation.pipe';
import {
  normalizeDisplayName,
  normalizeUsername,
  validateDisplayNameRules,
  validateUsernameRules,
} from './user-rules';
import {
  IsValidDisplayName,
  IsValidPassword,
  IsValidUsername,
  Trim,
  TrimToNull,
} from './validators';

describe('用户名校验与规范化', () => {
  it('去除首尾空白并保留原大小写', () => {
    expect(normalizeUsername('  Alice_01  ')).toBe('Alice_01');
    expect(normalizeUsername(123)).toBe('');
  });

  it('用户名规则', () => {
    expect(validateUsernameRules('  abc  ')).toBeNull();
    expect(validateUsernameRules('user-name_01')).toBeNull();
    expect(validateUsernameRules('a'.repeat(32))).toBeNull();
    expect(validateUsernameRules('ab')).toContain('3-32');
    expect(validateUsernameRules('a'.repeat(33))).toContain('3-32');
    expect(validateUsernameRules('中文名')).toContain('字母、数字');
    expect(validateUsernameRules('bad name')).toContain('字母、数字');
    expect(validateUsernameRules('bad@name')).toContain('字母、数字');
  });

  it('显示名称可选且最长 50 字符', () => {
    expect(normalizeDisplayName(undefined)).toBeUndefined();
    expect(normalizeDisplayName('   ')).toBeNull();
    expect(normalizeDisplayName('  管理员  ')).toBe('管理员');
    expect(validateDisplayNameRules(undefined)).toBeNull();
    expect(validateDisplayNameRules(null)).toBeNull();
    expect(validateDisplayNameRules('张'.repeat(50))).toBeNull();
    expect(validateDisplayNameRules('张'.repeat(51))).toContain('50');
    expect(validateDisplayNameRules(123)).toContain('字符串');
  });
});

describe('DTO 校验中文提示', () => {
  class CreateUserDto {
    @Trim()
    @IsValidUsername()
    username!: string;

    @IsValidPassword()
    password!: string;

    @TrimToNull()
    @IsValidDisplayName()
    displayName?: string | null;
  }

  it('合法输入通过并保留密码空白', async () => {
    const pipe = createValidationPipe();
    const result = (await pipe.transform(
      { username: '  admin_1  ', password: ' 123456 ', displayName: '  张三 ' },
      { type: 'body', metatype: CreateUserDto },
    )) as CreateUserDto;
    expect(result.username).toBe('admin_1');
    expect(result.password).toBe(' 123456 ');
    expect(result.displayName).toBe('张三');
  });

  it('非法输入返回中文 VALIDATION_ERROR details', async () => {
    const pipe = createValidationPipe();
    let error: unknown;
    try {
      await pipe.transform(
        { username: 'ab', password: '123', displayName: '张'.repeat(51) },
        { type: 'body', metatype: CreateUserDto },
      );
    } catch (caught) {
      error = caught;
    }
    const response = (
      error as { getResponse(): { code: string; message: string; details: unknown[] } }
    ).getResponse();
    expect(response.code).toBe('VALIDATION_ERROR');
    expect(response.message).toBe('请求参数校验失败');
    const details = response.details as Array<{ field: string; message: string }>;
    expect(details.find((d) => d.field === 'username')?.message).toContain('3-32');
    expect(details.find((d) => d.field === 'password')?.message).toContain('6-128');
    expect(details.find((d) => d.field === 'displayName')?.message).toContain('50');
  });
});
