/**
 * 为 Prisma MySQL 连接串补充连接池参数。
 * 若调用方已显式指定 connection_limit 则不覆盖；密码等特殊字符由 URL 解析/序列化正确处理。
 */
export function withPoolConfig(databaseUrl: string, poolSize: number): string {
  const url = new URL(databaseUrl);
  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set('connection_limit', String(poolSize));
  }
  if (!url.searchParams.has('pool_timeout')) {
    url.searchParams.set('pool_timeout', '10');
  }
  return url.toString();
}
