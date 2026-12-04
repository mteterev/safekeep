export type CustomExecSource = { mode: 'docker-exec'; engine: 'custom'; container: string; command: string };
export const execDumpPath = '/custom-exec/dump';
export const execTrailer = 'x-safekeep-exec-result';
export const execDumpTimeout = 6 * 60 * 60 * 1000;

export function parseCustomExecSource(value: unknown): CustomExecSource | null {
  if (!value || typeof value !== 'object') return null;
  const { mode, engine, container, command } = value as Record<string, unknown>;
  if (mode !== 'docker-exec' || engine !== 'custom' || typeof container !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(container) || typeof command !== 'string' ||
      !command.trim() || Buffer.byteLength(command) > 4096 || command.includes('\0')) return null;
  return { mode, engine, container, command };
}
