import {
  assertFinalStorageKey,
  assertSessionId,
  assertTempMergeKey,
  generateFinalStorageKey,
  generateTempMergeKey,
  resolveWithinRoot,
  sanitizeExtension,
} from './storage-path';
import { StorageError } from './storage.types';

describe('storage-path', () => {
  const sessionId = '123e4567-e89b-42d3-a456-426614174000';

  it('清洗扩展名', () => {
    expect(sanitizeExtension('.PDF')).toBe('pdf');
    expect(sanitizeExtension('TAR.GZ')).toBe('targz');
    expect(sanitizeExtension('../evil')).toBe('evil');
    expect(sanitizeExtension('文件')).toBe('');
    expect(sanitizeExtension('a'.repeat(40))).toHaveLength(16);
    expect(sanitizeExtension('')).toBe('');
  });

  it('生成最终存储 key 符合规则', () => {
    const key = generateFinalStorageKey('.pdf');
    expect(key).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f-]{36}\.pdf$/);
    expect(generateFinalStorageKey('')).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f-]{36}$/);
    expect(assertFinalStorageKey(key)).toBe(key);
  });

  it('生成并校验临时合并 key', () => {
    const key = generateTempMergeKey(sessionId);
    expect(key).toMatch(/^tmp\/merge-[0-9a-f-]{36}-[0-9a-f]{16}\.part$/);
    expect(assertTempMergeKey(key)).toBe(key);
    expect(() => assertTempMergeKey('tmp/merge-../evil.part')).toThrow(StorageError);
  });

  it('校验会话 ID 与分片序号', () => {
    expect(assertSessionId(sessionId.toUpperCase())).toBe(sessionId);
    expect(() => assertSessionId('../etc')).toThrow(StorageError);
    expect(() => assertSessionId('not-a-uuid')).toThrow(StorageError);
  });

  it('阻止路径穿越与非法路径', () => {
    const root = '/tmp/arkiv-root';
    expect(resolveWithinRoot(root, 'files/ab/c.txt')).toBe('/tmp/arkiv-root/files/ab/c.txt');
    const bad = [
      '../etc/passwd',
      'files/../../etc/passwd',
      '/etc/passwd',
      'files\\..\\x',
      'files/ab/../c',
      'files//ab',
      'files/./ab',
      'files/ab/\0c',
    ];
    for (const badPath of bad) {
      expect(() => resolveWithinRoot(root, badPath)).toThrow(StorageError);
    }
    expect(() => assertFinalStorageKey('../files/ab/c')).toThrow(StorageError);
    expect(() => assertFinalStorageKey('files/ab/c/d.pdf')).toThrow(StorageError);
    expect(() => assertFinalStorageKey('tmp/merge-x.part')).toThrow(StorageError);
  });
});
