import { createHash } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import ssh2 from 'ssh2';
import { ApiError } from '../../common/http.ts';
import type { SshSettings } from './ssh.service.ts';

async function authenticate(client: ssh2.Client, ssh: Omit<SshSettings, 'fingerprint'> & { fingerprint?: string }) {
  let fingerprint = ssh.fingerprint;
  let rejectedKey = false;
  try {
    await new Promise<void>((resolve, reject) => {
      client.once('ready', resolve);
      client.on('error', reject);
      client.once('close', () => reject(new Error('SSH-соединение закрыто')));
      client.connect({
        host: ssh.host, port: ssh.port, username: ssh.username,
        ...(ssh.password !== undefined ? { password: ssh.password } : { privateKey: ssh.privateKey, passphrase: ssh.passphrase || undefined }),
        readyTimeout: 10_000, keepaliveInterval: 15_000, keepaliveCountMax: 3,
        hostVerifier: (key: Buffer) => {
          const actual = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
          fingerprint ??= actual;
          rejectedKey = actual !== fingerprint;
          return !rejectedKey;
        },
      });
    });
  } catch {
    throw new ApiError(422, rejectedKey ? 'Ключ SSH-сервера изменился' : 'Не удалось войти по SSH. Проверьте адрес, пользователя и данные для входа');
  }
  if (!fingerprint) throw new ApiError(422, 'SSH-сервер не предоставил ключ');
  return fingerprint;
}

export async function verifySshLogin(ssh: Omit<SshSettings, 'fingerprint'> & { fingerprint?: string }) {
  const client = new ssh2.Client();
  try { return await authenticate(client, ssh); }
  finally { client.destroy(); }
}

export async function throughSsh<T, A extends { host: string; port: number }>(
  ssh: SshSettings, source: A, action: (source: A) => Promise<T>,
) {
  const client = new ssh2.Client();
  const sockets = new Set<Socket>();
  let forwardingError = false;
  client.once('close', () => { for (const socket of sockets) socket.destroy(); });
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    client.forwardOut('127.0.0.1', socket.remotePort ?? 0, source.host, source.port, (error, channel) => {
      if (error) { forwardingError = true; socket.destroy(); return; }
      if (socket.destroyed) { channel.destroy(); return; }
      channel.on('error', () => socket.destroy());
      channel.once('close', () => socket.destroy());
      socket.once('close', () => channel.destroy());
      socket.pipe(channel).pipe(socket);
    });
  });
  try {
    await authenticate(client, ssh);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const endpoint = server.address();
    if (!endpoint || typeof endpoint === 'string') throw new Error('Не удалось открыть локальный SSH-туннель');
    try { return await action({ ...source, host: '127.0.0.1', port: endpoint.port }); }
    catch (error) {
      if (forwardingError) throw new ApiError(422, 'SSH-сервер не смог открыть соединение с БД. Проверьте адрес базы и разрешение TCP forwarding');
      throw error;
    }
  } finally {
    server.close();
    for (const socket of sockets) socket.destroy();
    client.destroy();
  }
}
