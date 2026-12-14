/** 对日志文本中的 MySQL 连接串凭证做脱敏。 */
export function redactSensitiveText(text: string): string {
  return text.replace(/mysql:\/\/[^\s"'`]+/gi, 'mysql://***');
}

/** 对字符串数组/对象中的文本做敏感信息脱敏（仅处理字符串值）。 */
export function redactStack(stack?: string): string | undefined {
  return stack ? redactSensitiveText(stack) : stack;
}
