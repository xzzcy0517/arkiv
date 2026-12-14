import { withPoolConfig } from './database-url';

describe('withPoolConfig', () => {
  it('补充默认连接池参数', () => {
    const url = new URL(withPoolConfig('mysql://arkiv:p%40ss@localhost:3306/arkiv', 12));
    expect(url.searchParams.get('connection_limit')).toBe('12');
    expect(url.searchParams.get('pool_timeout')).toBe('10');
    expect(decodeURIComponent(url.password)).toBe('p@ss');
  });

  it('不覆盖已显式配置的 connection_limit', () => {
    const url = new URL(
      withPoolConfig('mysql://arkiv:pwd@localhost:3306/arkiv?connection_limit=5', 12),
    );
    expect(url.searchParams.get('connection_limit')).toBe('5');
  });
});
