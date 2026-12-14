import {
  getDummyPasswordHash,
  hashPassword,
  validatePasswordRules,
  verifyPassword,
  verifyPasswordOrDummy,
} from './password';

describe('密码哈希与规则', () => {
  it('argon2id 哈希与校验', async () => {
    const hash1 = await hashPassword('secret-pass');
    const hash2 = await hashPassword('secret-pass');
    expect(hash1.startsWith('$argon2id$')).toBe(true);
    expect(hash1).not.toContain('secret-pass');
    expect(hash1).not.toBe(hash2);
    await expect(verifyPassword('secret-pass', hash1)).resolves.toBe(true);
    await expect(verifyPassword('wrong-pass', hash1)).resolves.toBe(false);
    await expect(verifyPassword('secret-pass', 'not-a-hash')).resolves.toBe(false);
  });

  it('不裁剪密码首尾空白', async () => {
    const hash = await hashPassword(' pass123 ');
    await expect(verifyPassword(' pass123 ', hash)).resolves.toBe(true);
    await expect(verifyPassword('pass123', hash)).resolves.toBe(false);
  });

  it('密码规则校验', () => {
    expect(validatePasswordRules('12345')).toContain('6-128');
    expect(validatePasswordRules('a'.repeat(129))).toContain('6-128');
    expect(validatePasswordRules('      ')).toContain('空白');
    expect(validatePasswordRules(123456)).toBe('密码必须为字符串');
    expect(validatePasswordRules('123456')).toBeNull();
    expect(validatePasswordRules('a'.repeat(128))).toBeNull();
    expect(validatePasswordRules('中文密码😀!')).toBeNull();
    expect(validatePasswordRules(' a2345 ')).toBeNull();
  });

  it('占位哈希为合法 argon2id 且不匹配普通密码', async () => {
    const dummy = await getDummyPasswordHash();
    expect(dummy.startsWith('$argon2id$')).toBe(true);
    await expect(verifyPassword('123456', dummy)).resolves.toBe(false);
    await expect(getDummyPasswordHash()).resolves.toBe(dummy);
    await expect(verifyPasswordOrDummy('123456', null)).resolves.toBe(false);
  });
});
