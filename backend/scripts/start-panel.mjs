import { spawn } from 'node:child_process';

const services = [
  spawn(process.execPath, ['dist/main.js', '--loopback'], { stdio: 'inherit' }),
  spawn(process.execPath, ['server.js'], { cwd: '/app-web', stdio: 'inherit', env: { ...process.env, HOSTNAME: '0.0.0.0', PORT: '8789' } }),
];
let stopping = false;
let remaining = services.length;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const service of services) service.kill('SIGTERM');
  setTimeout(() => {
    for (const service of services) if (service.exitCode === null && service.signalCode === null) service.kill('SIGKILL');
  }, 8000).unref();
}

for (const service of services) {
  service.once('error', () => stop(1));
  service.once('close', (code) => {
    remaining--;
    if (!stopping) stop(code || 1);
    if (remaining === 0) process.exit(process.exitCode ?? 0);
  });
}
process.once('SIGTERM', () => stop(0));
process.once('SIGINT', () => stop(0));
