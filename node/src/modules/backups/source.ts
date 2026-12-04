import { parseSource as parse } from '@safekeep/engine/parse-source.js';
import { apiError } from '../../common/protocol.ts';
import type { DatabaseSource } from '@safekeep/engine/source.js';

export function parseSource(value: unknown): DatabaseSource & { container: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw apiError(400, 'invalid_source');
  const raw = value as Record<string, unknown>;
  try {
    const source = parse({ mode: 'node-network', ...raw });
    if (source.mode !== 'node-network' || !('container' in source) || typeof source.container !== 'string') throw new Error('invalid_source_address');
    return { ...source, host: source.container } as DatabaseSource & { container: string };
  } catch (error) {
    throw apiError(400, error instanceof Error ? error.message : 'invalid_source');
  }
}
