import { createHmac } from 'node:crypto';
import {
  buildCanonicalizedResource,
  buildOssQuery,
  buildOssRequestUrl,
  buildOssSignature,
  buildOssUrlSignature,
  decodeXmlEntities,
  encodeOssQueryComponent,
  escapeXmlText,
  extractXmlElement,
  extractXmlElements,
  extractXmlText,
  isValidOssObjectKey,
  isValidOssUploadId,
  normalizeOssEtag,
  parseOssErrorXml,
} from './oss-protocol';

describe('OSS 协议工具', () => {
  describe('V1 签名', () => {
    it('CanonicalizedResource 仅包含资源标识类子资源并按名称排序', () => {
      expect(buildCanonicalizedResource({ bucket: 'b', objectKey: 'a/b.pdf' })).toBe('/b/a/b.pdf');
      expect(buildCanonicalizedResource({ bucket: 'b' })).toBe('/b/');
      expect(
        buildCanonicalizedResource({
          bucket: 'b',
          objectKey: 'a/b.pdf',
          subresources: [{ key: 'uploadId', value: 'upload-1' }],
        }),
      ).toBe('/b/a/b.pdf?uploadId=upload-1');
      expect(
        buildCanonicalizedResource({
          bucket: 'b',
          objectKey: 'a/b.pdf',
          subresources: [{ key: 'uploads' }],
        }),
      ).toBe('/b/a/b.pdf?uploads');
      expect(buildCanonicalizedResource({ bucket: 'b', subresources: [{ key: 'uploads' }] })).toBe(
        '/b/?uploads',
      );
      expect(
        buildCanonicalizedResource({
          bucket: 'b',
          subresources: [{ key: 'uploadId', value: 'upload-1' }, { key: 'acl' }],
        }),
      ).toBe('/b/?acl&uploadId=upload-1');
    });

    it('按官方公式计算 StringToSign、HMAC-SHA1 签名与 Authorization 头', () => {
      const date = new Date(0);
      const headers = {
        'Content-Type': 'application/pdf',
        'X-Oss-Meta-B': ' 2 ',
        'x-oss-meta-a': '1',
      };
      const result = buildOssSignature({
        method: 'PUT',
        bucket: 'arkiv-files',
        objectKey: 'dev/files/a.pdf',
        headers,
        date,
        accessKeyId: 'test-access-key-id',
        accessKeySecret: 'test-access-key-secret',
      });

      const expectedStringToSign =
        'PUT\n\napplication/pdf\nThu, 01 Jan 1970 00:00:00 GMT\nx-oss-meta-a:1\nx-oss-meta-b:2\n/arkiv-files/dev/files/a.pdf';
      expect(result.date).toBe('Thu, 01 Jan 1970 00:00:00 GMT');
      expect(result.stringToSign).toBe(expectedStringToSign);
      const expectedSignature = createHmac('sha1', 'test-access-key-secret')
        .update(expectedStringToSign)
        .digest('base64');
      expect(result.signature).toBe(expectedSignature);
      expect(result.authorization).toBe(`OSS test-access-key-id:${expectedSignature}`);
    });

    it('Content-MD5 与 uploadId 子资源参与签名，列表查询参数不参与签名', () => {
      const date = new Date(0);
      const complete = buildOssSignature({
        method: 'POST',
        bucket: 'arkiv-files',
        objectKey: 'dev/a.pdf',
        headers: { 'Content-MD5': 'mock-md5', 'Content-Type': 'application/xml' },
        subresources: [{ key: 'uploadId', value: 'upload+1' }],
        date,
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
      });
      expect(complete.stringToSign).toBe(
        'POST\nmock-md5\napplication/xml\nThu, 01 Jan 1970 00:00:00 GMT\n/arkiv-files/dev/a.pdf?uploadId=upload+1',
      );

      const listParts = buildOssSignature({
        method: 'GET',
        bucket: 'arkiv-files',
        objectKey: 'dev/a.pdf',
        headers: {
          // 仅列参数不应出现在签名串中（由调用方只传 signedSubresources 保证）
          Range: 'bytes=0-9',
        },
        subresources: [{ key: 'uploadId', value: 'upload-1' }],
        date,
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
      });
      expect(listParts.stringToSign).toBe(
        'GET\n\n\nThu, 01 Jan 1970 00:00:00 GMT\n/arkiv-files/dev/a.pdf?uploadId=upload-1',
      );
      expect(listParts.stringToSign).not.toContain('Range');
      expect(listParts.stringToSign).not.toContain('max-parts');
    });
  });

  describe('请求 URL 与查询串', () => {
    it('使用虚拟主机风格并编码对象键路径与查询值', () => {
      const url = buildOssRequestUrl({
        endpoint: 'https://oss-cn-shenzhen.aliyuncs.com',
        bucket: 'arkiv-files',
        objectKey: 'dev/files/s 1/报告(v1).pdf',
        query: buildOssQuery([
          { name: 'uploadId', value: 'upload+1' },
          { name: 'max-parts', value: '1000' },
        ]),
      });
      expect(url.origin).toBe('https://arkiv-files.oss-cn-shenzhen.aliyuncs.com');
      expect(url.pathname).toBe('/dev/files/s%201/%E6%8A%A5%E5%91%8A%28v1%29.pdf');
      expect(url.searchParams.get('uploadId')).toBe('upload+1');
      expect(url.searchParams.get('max-parts')).toBe('1000');
      expect(url.search).toContain('uploadId=upload%2B1');
    });

    it('Endpoint 已包含 Bucket 前缀时不重复拼接，并保留端口与 Bucket 无值参数', () => {
      const url = buildOssRequestUrl({
        endpoint: 'https://arkiv-files.oss-cn-shenzhen.aliyuncs.com:8443/',
        bucket: 'arkiv-files',
        query: buildOssQuery([
          { name: 'uploads' },
          { name: 'prefix', value: 'dev/' },
          { name: 'max-uploads', value: '2' },
        ]),
      });
      expect(url.hostname).toBe('arkiv-files.oss-cn-shenzhen.aliyuncs.com');
      expect(url.port).toBe('8443');
      expect(url.pathname).toBe('/');
      expect(url.search.startsWith('?uploads&')).toBe(true);
      expect(url.searchParams.has('uploads')).toBe(true);
      expect(url.searchParams.get('prefix')).toBe('dev/');
    });

    it('非法 Endpoint 抛出内部配置错误', () => {
      expect(() =>
        buildOssRequestUrl({ endpoint: 'not-a-url', bucket: 'arkiv-files', objectKey: 'a' }),
      ).toThrow('OSS Endpoint 配置无效');
      expect(() =>
        buildOssRequestUrl({
          endpoint: 'ftp://oss-cn-shenzhen.aliyuncs.com',
          bucket: 'arkiv-files',
          objectKey: 'a',
        }),
      ).toThrow('OSS Endpoint 协议无效');
    });
  });

  describe('V1 URL 签名', () => {
    it('使用 Expires 与排序后的子资源原始值计算 CanonicalizedResource 与签名', () => {
      const result = buildOssUrlSignature({
        bucket: 'arkiv-files',
        objectKey: 'dev/files/s 1/报告(1).pdf',
        expires: 1798070400,
        subresources: [
          { key: 'response-content-type', value: 'application/pdf' },
          {
            key: 'response-content-disposition',
            value: 'attachment; filename="report.pdf"',
          },
        ],
        accessKeySecret: 'test-access-key-secret',
      });

      const expectedResource =
        '/arkiv-files/dev/files/s 1/报告(1).pdf?response-content-disposition=attachment; filename="report.pdf"&response-content-type=application/pdf';
      expect(result.stringToSign).toBe(`GET\n\n\n1798070400\n${expectedResource}`);
      expect(result.signature).toBe(
        createHmac('sha1', 'test-access-key-secret')
          .update(result.stringToSign, 'utf8')
          .digest('base64'),
      );
    });

    it('非法 Expires 与查询参数 RFC 3986 编码', () => {
      expect(() =>
        buildOssUrlSignature({
          bucket: 'b',
          objectKey: 'a',
          expires: -1,
          accessKeySecret: 's',
        }),
      ).toThrow('OSS 签名 URL 过期时间无效');
      expect(() =>
        buildOssUrlSignature({
          bucket: 'b',
          objectKey: 'a',
          expires: 1.5,
          accessKeySecret: 's',
        }),
      ).toThrow('OSS 签名 URL 过期时间无效');
      expect(encodeOssQueryComponent("a b!'()*~-._/+=")).toBe('a%20b%21%27%28%29%2A~-._%2F%2B%3D');
    });
  });

  describe('XML 工具', () => {
    it('转义与解码实体并处理数字字符引用', () => {
      const raw = `a&b<c>"d"'e'`;
      const escaped = escapeXmlText(raw);
      expect(escaped).toBe('a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;');
      expect(decodeXmlEntities(escaped)).toBe(raw);
      expect(decodeXmlEntities('&#x4E2D;&#25991;&amp;')).toBe('中文&');
      expect(decodeXmlEntities('&unknown;')).toBe('&unknown;');
    });

    it('提取标量、自闭合标签与重复元素', () => {
      const xml = [
        '<ListPartsResult xmlns="http://example.com">',
        '<IsTruncated>true</IsTruncated>',
        '<NextPartNumberMarker/>',
        '<Part><PartNumber>1</PartNumber><ETag>"ABC"</ETag><Size>5</Size></Part>',
        '<Part><PartNumber>2</PartNumber><ETag>&quot;DEF&quot;</ETag><Size>6</Size></Part>',
        '</ListPartsResult>',
      ].join('');
      expect(extractXmlText(xml, 'IsTruncated')).toBe('true');
      expect(extractXmlElement(xml, 'NextPartNumberMarker')).toBe('');
      expect(extractXmlText(xml, 'Missing')).toBeUndefined();
      expect(extractXmlElements(xml, 'Part')).toHaveLength(2);
      expect(extractXmlText(extractXmlElements(xml, 'Part')[0], 'ETag')).toBe('"ABC"');
      expect(extractXmlText(extractXmlElements(xml, 'Part')[1], 'ETag')).toBe('"DEF"');
    });

    it('解析 OSS 错误 XML 且不把普通 HTML 当作错误 XML', () => {
      const xml =
        '<?xml version="1.0"?><Error><Code>NoSuchUpload</Code><Message>A &amp; B</Message><RequestId>req-1</RequestId></Error>';
      expect(parseOssErrorXml(xml)).toEqual({
        code: 'NoSuchUpload',
        message: 'A & B',
        requestId: 'req-1',
      });
      expect(parseOssErrorXml('<html><body><Error>boom</Error></body></html>')).toBeUndefined();
      expect(parseOssErrorXml('not xml')).toBeUndefined();
    });
  });

  describe('ETag 与输入校验', () => {
    it('规范化 ETag：去空白、去引号、转小写', () => {
      expect(normalizeOssEtag(' "ABCDEF123456" ')).toBe('abcdef123456');
      expect(normalizeOssEtag('"abc"')).toBe('abc');
      expect(normalizeOssEtag('ABC')).toBe('abc');
    });

    it('对象键安全校验拒绝路径穿越、控制字符与超长键', () => {
      expect(isValidOssObjectKey('dev/files/session-1/uuid.pdf')).toBe(true);
      expect(isValidOssObjectKey('dev/files/中文 文件.pdf')).toBe(true);
      for (const invalid of [
        '',
        '/dev/a.pdf',
        'dev/../a.pdf',
        'dev/./a.pdf',
        'dev/a?b',
        'dev/a#b',
        'dev/a\nb.pdf',
        'x'.repeat(1024),
      ]) {
        expect(isValidOssObjectKey(invalid)).toBe(false);
      }
      expect(isValidOssObjectKey(undefined)).toBe(false);
    });

    it('uploadId 基本校验', () => {
      expect(isValidOssUploadId('upload-123_ABC')).toBe(true);
      expect(isValidOssUploadId('')).toBe(false);
      expect(isValidOssUploadId('bad\u0000id')).toBe(false);
      expect(isValidOssUploadId('x'.repeat(513))).toBe(false);
    });
  });
});
