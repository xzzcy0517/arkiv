import { KeyedMutex } from './keyed-mutex';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('KeyedMutex', () => {
  it('同一 key 串行执行，不同 key 可并行', async () => {
    const mutex = new KeyedMutex();
    const events: string[] = [];
    const task = async (name: string, delay: number) => {
      events.push(`${name}:start`);
      await sleep(delay);
      events.push(`${name}:end`);
      return name;
    };
    const results = await Promise.all([
      mutex.runExclusive('a', () => task('a1', 20)),
      mutex.runExclusive('a', () => task('a2', 1)),
      mutex.runExclusive('b', () => task('b1', 5)),
    ]);
    expect(results).toEqual(['a1', 'a2', 'b1']);
    // a1 必须先于 a2 结束
    expect(events.indexOf('a1:end')).toBeLessThan(events.indexOf('a2:start'));
    // b1 与 a1 可以交错（不同 key 不互斥）
    expect(events.indexOf('b1:start')).toBeLessThan(events.indexOf('a1:end'));
  });

  it('任务抛错后释放锁', async () => {
    const mutex = new KeyedMutex();
    await expect(mutex.runExclusive('k', () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom',
    );
    await expect(mutex.runExclusive('k', () => Promise.resolve('ok'))).resolves.toBe('ok');
  });
});
