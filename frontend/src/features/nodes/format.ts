import type { Node } from './types';

export const stamp = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'medium' });
const diskSize = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
export const gib = (value: number) => `${diskSize.format(value / 1024 ** 3)} ГиБ`;
export const quote = (value: string) => "'" + value.replaceAll("'", "'\"'\"'") + "'";

export function address(agent: Node) {
  const host = agent.host.includes(':') ? `[${agent.host}]` : agent.host;
  return `${agent.scheme}://${host}:${agent.port}`;
}
