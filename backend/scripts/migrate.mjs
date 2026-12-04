import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));

// Prisma reads the schema engine's log level before loading prisma.config.ts.
const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], {
  cwd: root,
  env: { ...process.env, RUST_LOG: 'info', CHECKPOINT_DISABLE: '1' },
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
