/** 测试用日志 spy 结构（兼容 jest.SpyInstance）。 */
export interface LogSpyLike {
  mock: {
    calls: unknown[][];
  };
}

/**
 * 在 PinoLogger spy 调用中按日志消息与可选字段条件查找结构化日志字段。
 * 用于断言关键路径日志字段（requestId 等 pino-http 绑定字段需通过实际 pino 输出测试）。
 */
export function findLogFields(
  spy: LogSpyLike,
  message: string,
  predicate?: (fields: Record<string, unknown>) => boolean,
): Record<string, unknown> | undefined {
  const calls = spy.mock.calls as Array<[Record<string, unknown>, unknown]>;
  return calls.find(
    ([fields, msg]) =>
      msg === message &&
      fields !== null &&
      typeof fields === 'object' &&
      (predicate === undefined || predicate(fields)),
  )?.[0];
}
