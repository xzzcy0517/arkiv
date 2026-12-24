// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
}));

vi.mock('element-plus', () => ({
  ElMessage: (options: unknown) => mocks.message(options),
}));

import { setUnauthorizedHandler } from '../api/http';
import { downloadFile } from './download';

interface MockResponseOptions {
  status: number;
  type?: ResponseType;
  body?: unknown;
}

function makeResponse(options: MockResponseOptions): {
  response: Response;
  json: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn(async () => {
    if (options.body === undefined) {
      throw new SyntaxError('Unexpected end of JSON input');
    }
    return options.body;
  });
  const response = {
    status: options.status,
    ok: options.status >= 200 && options.status < 300,
    type: options.type ?? 'basic',
    json,
  } as unknown as Response;
  return { response, json };
}

describe('浏览器下载入口（同源 /api/files/:id/download）', () => {
  const fetchMock = vi.fn();
  const unauthorized = vi.fn();
  const createObjectURL = vi.fn();
  const originalCreateObjectURL = URL.createObjectURL;
  let clickedAnchors: Array<{ href: string | null; connected: boolean }> = [];
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.message.mockReset();
    fetchMock.mockReset();
    unauthorized.mockReset();
    createObjectURL.mockReset();
    clickedAnchors = [];
    document.body.innerHTML = '';
    setUnauthorizedHandler(unauthorized);
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = createObjectURL;
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedAnchors.push({
        href: this.getAttribute('href'),
        connected: document.body.contains(this),
      });
    });
  });

  afterEach(() => {
    clickSpy.mockRestore();
    setUnauthorizedHandler(null);
    vi.unstubAllGlobals();
    URL.createObjectURL = originalCreateObjectURL;
    document.body.innerHTML = '';
  });

  it('本地文件 HEAD 200 预检通过后点击同源下载链接，不读取响应体、不创建 Blob', async () => {
    const { response, json } = makeResponse({ status: 200 });
    fetchMock.mockResolvedValueOnce(response);

    await downloadFile('12');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/files/12/download', {
      method: 'HEAD',
      credentials: 'include',
      redirect: 'manual',
      cache: 'no-store',
    });
    expect(json).not.toHaveBeenCalled();
    expect(clickedAnchors).toEqual([{ href: '/api/files/12/download', connected: true }]);
    expect(document.querySelectorAll('a')).toHaveLength(0);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(mocks.message).not.toHaveBeenCalled();
    expect(unauthorized).not.toHaveBeenCalled();
  });

  it('OSS 302（opaqueredirect）预检通过：不跟随到 OSS，使用同源地址并编码文件 ID', async () => {
    const { response } = makeResponse({ status: 0, type: 'opaqueredirect' });
    fetchMock.mockResolvedValueOnce(response);

    await downloadFile('a/b');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/files/a%2Fb/download',
      expect.objectContaining({ method: 'HEAD', redirect: 'manual' }),
    );
    expect(clickedAnchors).toEqual([{ href: '/api/files/a%2Fb/download', connected: true }]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('显式 302 状态预检同样视为成功（兼容不同浏览器的 redirect: manual 表现）', async () => {
    const { response } = makeResponse({ status: 302 });
    fetchMock.mockResolvedValueOnce(response);

    await downloadFile('12');

    expect(clickedAnchors).toEqual([{ href: '/api/files/12/download', connected: true }]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('重复点击每次都重新请求 /download 获取新签名地址，不复用缓存也不访问 signed-url', async () => {
    fetchMock.mockImplementation(
      async () => makeResponse({ status: 0, type: 'opaqueredirect' }).response,
    );

    await downloadFile('12');
    await downloadFile('12');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of fetchMock.mock.calls) {
      expect(call[0]).toBe('/api/files/12/download');
      expect(call[1]).toMatchObject({ method: 'HEAD', cache: 'no-store' });
      expect(String(call[0])).not.toContain('signed-url');
    }
    expect(clickedAnchors.map((item) => item.href)).toEqual([
      '/api/files/12/download',
      '/api/files/12/download',
    ]);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('401 提示服务端消息并触发登录失效统一处理，不触发下载导航', async () => {
    const { response } = makeResponse({
      status: 401,
      body: { code: 'UNAUTHENTICATED', message: '请先登录' },
    });
    fetchMock.mockResolvedValueOnce(response);

    await downloadFile('12');

    expect(mocks.message).toHaveBeenCalledWith({
      type: 'error',
      message: '请先登录',
      grouping: true,
    });
    expect(unauthorized).toHaveBeenCalledTimes(1);
    expect(clickedAnchors).toHaveLength(0);
  });

  it.each([
    [401, '登录已过期，请重新登录后重试', true],
    [403, '没有权限下载该文件', false],
    [404, '文件不存在或已被删除', false],
    [500, '文件暂时无法下载，请稍后重试', false],
    [502, '文件暂时无法下载，请稍后重试', false],
    [503, '文件暂时无法下载，请稍后重试', false],
  ] as const)(
    '错误状态 %s 在无响应体时展示中文兜底提示且不导航',
    async (status, expectedMessage, shouldNotifyUnauthorized) => {
      const { response } = makeResponse({ status });
      fetchMock.mockResolvedValueOnce(response);

      await downloadFile('12');

      expect(mocks.message).toHaveBeenCalledWith({
        type: 'error',
        message: expectedMessage,
        grouping: true,
      });
      expect(clickedAnchors).toHaveLength(0);
      if (shouldNotifyUnauthorized) {
        expect(unauthorized).toHaveBeenCalledTimes(1);
      } else {
        expect(unauthorized).not.toHaveBeenCalled();
      }
    },
  );

  it('优先展示服务端错误消息（如 OSS 签名失败），不导航', async () => {
    const { response } = makeResponse({
      status: 500,
      body: { code: 'OSS_SIGN_FAILED', message: '生成 OSS 文件访问地址失败，请稍后重试' },
    });
    fetchMock.mockResolvedValueOnce(response);

    await downloadFile('12');

    expect(mocks.message).toHaveBeenCalledWith(
      expect.objectContaining({ message: '生成 OSS 文件访问地址失败，请稍后重试' }),
    );
    expect(clickedAnchors).toHaveLength(0);
  });

  it('网络异常展示中文提示且不导航', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await downloadFile('12');

    expect(mocks.message).toHaveBeenCalledWith({
      type: 'error',
      message: '网络异常，请检查网络连接后重试',
      grouping: true,
    });
    expect(clickedAnchors).toHaveLength(0);
    expect(unauthorized).not.toHaveBeenCalled();
  });
});
