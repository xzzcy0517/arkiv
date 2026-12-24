import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { normalizeOssUploadPrefix } from '../../config/oss-config';
import { StorageError } from '../storage.types';
import {
  extractOssObjectKeyExtension,
  generateOssObjectKey,
  OSS_OBJECT_KEY_FILES_SEGMENT,
  OSS_OBJECT_KEY_STORAGE_MAX_LENGTH,
  resolveOssObjectKeyPrefix,
  sanitizeOssObjectKeyExtension,
} from './oss-object-key';
import { isValidOssObjectKey } from './oss-protocol';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OBJECT_UUID = '01234567-89ab-4cde-8f01-23456789abcd';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function captureConfigError(action: () => unknown, rawValue?: string): AppException {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(AppException);
  const appError = thrown as AppException;
  expect(appError.code).toBe(ErrorCode.STORAGE_NOT_CONFIGURED);
  expect(appError.getStatus()).toBe(503);
  expect(appError.message).toContain('OSS_UPLOAD_PREFIX');
  if (rawValue !== undefined && rawValue.length > 0) {
    const serialized = JSON.stringify({
      message: appError.message,
      code: appError.code,
      details: appError.details,
    });
    expect(serialized).not.toContain(rawValue);
  }
  return appError;
}

describe('OSS 对象键生成与前缀规范化工具', () => {
  describe('前缀规范化', () => {
    it('规范化合法前缀：去掉开头 /、补齐结尾 /，dev/ 与 arkiv/ 保持不变', () => {
      expect(resolveOssObjectKeyPrefix('dev/')).toBe('dev/');
      expect(resolveOssObjectKeyPrefix('arkiv/')).toBe('arkiv/');
      expect(resolveOssObjectKeyPrefix('arkiv')).toBe('arkiv/');
      expect(resolveOssObjectKeyPrefix('/dev')).toBe('dev/');
      expect(resolveOssObjectKeyPrefix('/a')).toBe('a/');
      expect(resolveOssObjectKeyPrefix('a')).toBe('a/');
      expect(resolveOssObjectKeyPrefix('///foo/bar/')).toBe('foo/bar/');
      expect(resolveOssObjectKeyPrefix('team/年度/')).toBe('team/年度/');
      expect(resolveOssObjectKeyPrefix(resolveOssObjectKeyPrefix('/arkiv'))).toBe('arkiv/');

      // 与 0.1 的前缀规范化规则完全一致
      for (const prefix of ['dev/', '/arkiv', 'foo/bar', '///foo/bar/']) {
        const normalized = normalizeOssUploadPrefix(prefix);
        expect(normalized.ok).toBe(true);
        if (normalized.ok) {
          expect(resolveOssObjectKeyPrefix(prefix)).toBe(normalized.value);
        }
      }
    });

    it('拒绝空前缀、路径穿越、控制字符与空字符并返回配置错误', () => {
      for (const emptyPrefix of ['', '/', '///']) {
        const error = captureConfigError(() => resolveOssObjectKeyPrefix(emptyPrefix));
        expect(error.message).toContain('不能为空');
      }

      const traversalPrefix = '../secret-prefix';
      const traversalError = captureConfigError(
        () => resolveOssObjectKeyPrefix(traversalPrefix),
        traversalPrefix,
      );
      expect(traversalError.message).toContain('路径穿越');
      expect(() => resolveOssObjectKeyPrefix('dev/../evil')).toThrow(AppException);
      expect(() => resolveOssObjectKeyPrefix('..')).toThrow(AppException);

      for (const controlPrefix of [
        'dev/\n',
        'dev/\r/',
        'dev/\t/',
        'dev/\u0000',
        'dev/\u001f',
        'dev/\u007f',
        'secret-control-\u0000prefix',
      ]) {
        const error = captureConfigError(
          () => resolveOssObjectKeyPrefix(controlPrefix),
          controlPrefix.startsWith('secret-') ? controlPrefix : undefined,
        );
        expect(error.message).toContain('控制字符');
      }
    });

    it('拒绝包含对象键非法字符或路径段的前缀，以及非字符串参数', () => {
      for (const badPrefix of ['./', 'dev/?x', 'dev/#x']) {
        const error = captureConfigError(() => resolveOssObjectKeyPrefix(badPrefix), badPrefix);
        expect(error.message).toContain('OSS 上传前缀配置不合法');
      }
      captureConfigError(() => resolveOssObjectKeyPrefix(123 as unknown as string));
      captureConfigError(() => resolveOssObjectKeyPrefix(undefined as unknown as string));
    });

    it('拒绝含通配符或路径字符的前缀（与 STS Session Policy 规则一致）', () => {
      for (const badPrefix of ['dev*/', 'dev?x/', 'dev\\evil/', 'dev/#x/', '*', '?', '\\', '#']) {
        expect(() => resolveOssObjectKeyPrefix(badPrefix)).toThrow(AppException);
        expect(() =>
          generateOssObjectKey({
            uploadPrefix: badPrefix,
            sessionId: SESSION_ID,
            fileName: 'a.pdf',
          }),
        ).toThrow(AppException);
      }

      const wildcardError = captureConfigError(
        () => resolveOssObjectKeyPrefix('secret*prefix'),
        'secret*prefix',
      );
      expect(wildcardError.message).toContain('通配符');

      // 现有合法前缀不受影响
      expect(resolveOssObjectKeyPrefix('dev/')).toBe('dev/');
      expect(resolveOssObjectKeyPrefix('arkiv/')).toBe('arkiv/');
      expect(resolveOssObjectKeyPrefix('/custom/prefix')).toBe('custom/prefix/');
    });
  });

  describe('扩展名清洗', () => {
    it('复用白名单规则：仅保留小写字母与数字，最长 16 位且不含点号', () => {
      expect(sanitizeOssObjectKeyExtension('.PDF')).toBe('pdf');
      expect(sanitizeOssObjectKeyExtension('TAR.GZ')).toBe('targz');
      expect(sanitizeOssObjectKeyExtension('../evil')).toBe('evil');
      expect(sanitizeOssObjectKeyExtension('p/df?x#y')).toBe('pdfxy');
      expect(sanitizeOssObjectKeyExtension('中文')).toBe('');
      expect(sanitizeOssObjectKeyExtension('a'.repeat(40))).toHaveLength(16);
      expect(sanitizeOssObjectKeyExtension('')).toBe('');

      expect(extractOssObjectKeyExtension('年度 报告 (终版).PDF')).toBe('pdf');
      expect(extractOssObjectKeyExtension('README')).toBe('');
      expect(extractOssObjectKeyExtension('.hidden')).toBe('');
      expect(extractOssObjectKeyExtension('file.')).toBe('');
      expect(extractOssObjectKeyExtension('a.tar.GZ')).toBe('gz');
      expect(extractOssObjectKeyExtension('../../恶意<script>.EXE')).toBe('exe');
      expect(extractOssObjectKeyExtension('报告.中文')).toBe('');
      expect(extractOssObjectKeyExtension('file.a/b\\c')).toBe('abc');
    });

    it('非字符串参数抛出明确类型错误', () => {
      expect(() => sanitizeOssObjectKeyExtension(123 as unknown as string)).toThrow(TypeError);
      expect(() => extractOssObjectKeyExtension(null as unknown as string)).toThrow(TypeError);
    });
  });

  describe('generateOssObjectKey', () => {
    it('生成 <前缀>files/<sessionId>/<randomUUID><.清洗扩展名>，不含原始文件名或路径', () => {
      const originalName = '年度 报告 (终版) #1/../秘密.PDF';
      const key = generateOssObjectKey({
        uploadPrefix: '/arkiv',
        sessionId: SESSION_ID.toUpperCase(),
        fileName: originalName,
        generateUuid: () => OBJECT_UUID.toUpperCase(),
      });

      expect(key).toBe(`arkiv/${OSS_OBJECT_KEY_FILES_SEGMENT}/${SESSION_ID}/${OBJECT_UUID}.pdf`);
      expect(key.startsWith('arkiv/files/')).toBe(true);
      expect(key.startsWith('/')).toBe(false);
      expect(key).toContain(SESSION_ID);
      expect(key).toContain(OBJECT_UUID);
      expect(key.endsWith('.pdf')).toBe(true);
      expect(key.length).toBeLessThanOrEqual(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH);
      expect(isValidOssObjectKey(key)).toBe(true);
      for (const leaked of ['年度', '报告', '终版', '秘密', '#', ' ', '(', '..']) {
        expect(key).not.toContain(leaked);
      }
      expect(key).toBe(key.toLowerCase());
    });

    it('使用 dev/ 前缀与随机 UUID 生成，不同调用与不同会话的对象键互不冲突', () => {
      const keys = new Set<string>();
      for (let index = 0; index < 20; index += 1) {
        const key = generateOssObjectKey({
          uploadPrefix: 'dev/',
          sessionId: SESSION_ID,
          fileName: '报告.PDF',
        });
        const prefix = `dev/files/${SESSION_ID}/`;
        expect(key.startsWith(prefix)).toBe(true);
        const suffix = key.slice(prefix.length);
        expect(suffix).toMatch(/^[0-9a-f-]{36}\.pdf$/);
        expect(UUID_PATTERN.test(suffix.replace(/\.pdf$/, ''))).toBe(true);
        expect(isValidOssObjectKey(key)).toBe(true);
        expect(key).not.toContain('报告');
        keys.add(key);
      }
      expect(keys.size).toBe(20);

      const otherSessionKey = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: OTHER_SESSION_ID,
        fileName: '报告.PDF',
      });
      expect(otherSessionKey.startsWith(`dev/files/${OTHER_SESSION_ID}/`)).toBe(true);
      expect(keys.has(otherSessionKey)).toBe(false);
    });

    it('无扩展名、中文/特殊文件名与恶意扩展名均安全处理', () => {
      const noExtension = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        fileName: 'README',
        generateUuid: () => OBJECT_UUID,
      });
      expect(noExtension).toBe(`dev/files/${SESSION_ID}/${OBJECT_UUID}`);
      expect(noExtension.split('/').pop()).toBe(OBJECT_UUID);

      const chineseNoExtension = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        fileName: '年度报告.中文',
        generateUuid: () => OBJECT_UUID,
      });
      expect(chineseNoExtension).toBe(`dev/files/${SESSION_ID}/${OBJECT_UUID}`);

      const maliciousNameKey = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        fileName: '../../秘密/恶意<script>alert(1)</script>.EXE',
        generateUuid: () => OBJECT_UUID,
      });
      expect(maliciousNameKey).toBe(`dev/files/${SESSION_ID}/${OBJECT_UUID}.exe`);
      for (const leaked of ['秘密', '恶意', 'script', 'alert', '..', '<', '>']) {
        expect(maliciousNameKey).not.toContain(leaked);
      }

      const maliciousExtensionKey = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        extension: '../../evil<script>?#\u0000',
        generateUuid: () => OBJECT_UUID,
      });
      const lastSegment = maliciousExtensionKey.split('/').pop() ?? '';
      expect(lastSegment).toMatch(/^[0-9a-f-]{36}\.[a-z0-9]{1,16}$/);
      expect(maliciousExtensionKey).not.toContain('..');
      expect(maliciousExtensionKey).not.toContain('<');
      expect(maliciousExtensionKey).not.toContain('?');

      const longExtensionKey = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        extension: 'A'.repeat(40),
        generateUuid: () => OBJECT_UUID,
      });
      expect(longExtensionKey.endsWith(`.${'a'.repeat(16)}`)).toBe(true);

      const extensionPriorityKey = generateOssObjectKey({
        uploadPrefix: 'dev/',
        sessionId: SESSION_ID,
        fileName: 'ignored.txt',
        extension: '.PNG',
        generateUuid: () => OBJECT_UUID,
      });
      expect(extensionPriorityKey).toBe(`dev/files/${SESSION_ID}/${OBJECT_UUID}.png`);
    });

    it('sessionId 仅接受 UUID，拒绝路径穿越、非 UUID 与控制字符', () => {
      for (const badSessionId of [
        '',
        'session-1',
        '../evil',
        `${SESSION_ID}/../x`,
        `${SESSION_ID}\u0000`,
        `${SESSION_ID}\n`,
      ]) {
        let thrown: unknown;
        try {
          generateOssObjectKey({
            uploadPrefix: 'dev/',
            sessionId: badSessionId,
            fileName: 'a.pdf',
          });
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(StorageError);
        expect((thrown as StorageError).code).toBe('INVALID_PATH');
      }
    });

    it('非法前缀与超长对象键在生成时返回配置错误且不泄露配置值', () => {
      const badPrefix = '../secret-prefix';
      const prefixError = captureConfigError(
        () =>
          generateOssObjectKey({
            uploadPrefix: badPrefix,
            sessionId: SESSION_ID,
            fileName: 'a.pdf',
          }),
        badPrefix,
      );
      expect(prefixError.message).toContain('路径穿越');

      captureConfigError(() =>
        generateOssObjectKey({
          uploadPrefix: 'dev/?x',
          sessionId: SESSION_ID,
          fileName: 'a.pdf',
        }),
      );
    });

    it('最终对象键按 files.storage_key 的 255 字符上限校验：恰好 255 通过、超 255 拒绝', () => {
      expect(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH).toBe(255);

      // 固定 UUID + 扩展名后的剩余部分长度（files/<sessionId>/<uuid>.pdf）
      const suffixLength = `${OSS_OBJECT_KEY_FILES_SEGMENT}/${SESSION_ID}/${OBJECT_UUID}.pdf`
        .length;
      const prefixAtLimit = `${'p'.repeat(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH - suffixLength - 1)}/`;
      const keyAtLimit = generateOssObjectKey({
        uploadPrefix: prefixAtLimit,
        sessionId: SESSION_ID,
        extension: 'pdf',
        generateUuid: () => OBJECT_UUID,
      });
      expect(keyAtLimit.length).toBe(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH);
      expect(keyAtLimit.startsWith(prefixAtLimit)).toBe(true);
      expect(keyAtLimit.endsWith(`/${OBJECT_UUID}.pdf`)).toBe(true);
      expect(isValidOssObjectKey(keyAtLimit)).toBe(true);

      const prefixOverLimit = `${'p'.repeat(OSS_OBJECT_KEY_STORAGE_MAX_LENGTH - suffixLength)}/`;
      const lengthError = captureConfigError(
        () =>
          generateOssObjectKey({
            uploadPrefix: prefixOverLimit,
            sessionId: SESSION_ID,
            extension: 'pdf',
            generateUuid: () => OBJECT_UUID,
          }),
        prefixOverLimit,
      );
      expect(lengthError.message).toContain('长度');
      expect(lengthError.message).toContain('255');
    });

    it('非法随机 UUID 生成器结果被拒绝', () => {
      expect(() =>
        generateOssObjectKey({
          uploadPrefix: 'dev/',
          sessionId: SESSION_ID,
          fileName: 'a.pdf',
          generateUuid: () => '../evil',
        }),
      ).toThrow('随机 UUID 格式不合法');
      expect(() =>
        generateOssObjectKey({
          uploadPrefix: 'dev/',
          sessionId: SESSION_ID,
          fileName: 'a.pdf',
          generateUuid: 'not-a-function' as unknown as () => string,
        }),
      ).toThrow(TypeError);
    });
  });
});
