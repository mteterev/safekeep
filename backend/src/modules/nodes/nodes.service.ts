import type { CommandMethod } from '@safekeep/engine/command-protocol.js';
import { Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError } from '../../common/http.ts';
import { decryptSecret, encryptSecret } from '../../common/secrets.ts';
import type { Node } from '#prisma-client';
import { NodeConnections, NodeReplyError } from './node-connections.ts';
import type { Container, NodeInfo } from './node.types.ts';
import { NodesRepository } from './nodes.repository.ts';
import { openNodeArchive, readInfo, requestNode } from './node-http.ts';
import { nodeInstall } from './node-install.ts';

function validHostname(host: string) {
  if (isIP(host)) return true;
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  return host.length <= 253 && host.split('.').every((part) => label.test(part));
}

@Injectable()
export class NodesService {
  constructor(private readonly repository: NodesRepository, private readonly connections: NodeConnections) {}

  private view(node: Node) {
    return { id: node.id, name: node.name, host: node.host, port: node.port, scheme: node.scheme,
      lastSeen: node.lastSeen?.toISOString() ?? null, lastError: node.lastError, connected: this.connections.connected(node.id),
      info: node.lastInfo as NodeInfo | null };
  }

  async list() { return (await this.repository.list()).map((node) => this.view(node)); }

  async openArchive(id: string, runId: string, file: string, headers: Headers, signal: AbortSignal, head: boolean) {
    return openNodeArchive(await this.read(id), runId, file, headers, signal, head);
  }
  registeredIds() { return this.repository.registeredIds(); }

  async read(id: string) {
    const node = await this.repository.find(id);
    if (!node) throw new ApiError(404, 'Нода не найдена');
    return node;
  }

  private addressFields(input: Record<string, unknown>) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const host = typeof input.host === 'string' ? input.host.trim().toLowerCase() : '';
    const port = input.port;
    const scheme = input.scheme;

    if (!name || name.length > 100) throw new ApiError(400, 'Укажите имя ноды до 100 символов');
    if (!validHostname(host)) throw new ApiError(400, 'Укажите домен или IP без протокола и порта');
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ApiError(400, 'Укажите порт от 1 до 65535');
    }
    if (scheme !== 'http' && scheme !== 'https') throw new ApiError(400, 'Выберите HTTP или HTTPS');
    return { name, host, port, scheme } as const;
  }

  async update(id: string, input: Record<string, unknown>) {
    const current = await this.read(id);
    const fields = this.addressFields(input);
    const changed = current.host !== fields.host || current.port !== fields.port || current.scheme !== fields.scheme;
    const node = await this.repository.update(id, fields, changed);
    if (!node) throw new ApiError(409, 'Нода с таким адресом уже существует');
    if (changed) this.connections.remove(id);
    return this.view(node);
  }

  async create(input: Record<string, unknown>) {
    const fields = this.addressFields(input);
    const suppliedSecret = input.secret;
    if (typeof suppliedSecret !== 'string' || (suppliedSecret && !/^[!-~]{24,256}$/.test(suppliedSecret))) {
      throw new ApiError(400, 'Секрет должен содержать от 24 до 256 печатных ASCII-символов без пробелов');
    }

    const id = randomUUID();
    const secret = suppliedSecret || randomBytes(32).toString('base64url');
    const node = await this.repository.create({ id, ...fields, secret: encryptSecret(secret, id) });
    if (!node) throw new ApiError(409, 'Нода с таким адресом уже существует');
    return this.view(node);
  }

  async install(id: string) {
    const node = await this.read(id);
    return nodeInstall(node, decryptSecret(node.secret, node.id));
  }

  async refreshInfo(id: string) {
    const info = await readInfo(await this.read(id));
    await this.repository.rememberInfo(id, info);
    return info.disk;
  }

  async check(id: string) {
    const node = await this.read(id);
    let info: NodeInfo;
    try {
      info = await readInfo(node);
      if (!info.features?.includes('ws-commands')) throw new ApiError(409, 'Обновите образ ноды для подключения по WebSocket');
      await (await this.link(id, info.nodeId)).connect().catch(() => { throw new ApiError(502, 'WebSocket ноды недоступен. Проверьте прокси и Upgrade'); });
    } catch (error) {
      if (error instanceof ApiError) await this.repository.rememberError(id, error.message);
      throw error;
    }

    await this.repository.rememberInfo(id, info);
    let containers: Container[] = [];
    let inventoryError = null;
    try {
      const response = await requestNode(node, '/v1/containers');
      if (!Array.isArray(response?.containers)) throw new Error('Expected a list of containers');
      containers = response.containers;
    } catch {
      inventoryError = 'Данные Docker недоступны. Проверьте состояние контейнера inventory';
    }
    return { node: this.view(await this.read(id)), containers, inventoryError };
  }

  async link(id: string, identity?: string) {
    const node = await this.read(id);
    const expected = identity ?? node.remoteId;
    if (!expected) throw new ApiError(409, 'Сначала проверьте подключение ноды');
    const host = isIP(node.host) === 6 ? `[${node.host}]` : node.host;
    return this.connections.link(id, `${node.scheme === 'https' ? 'wss' : 'ws'}://${host}:${node.port}/v1/commands`, decryptSecret(node.secret, id), expected);
  }

  async command<T = unknown>(nodeId: string, method: CommandMethod, body: Record<string, unknown>, timeout?: number) {
    try { return await (await this.link(nodeId)).call<T>(method, body, timeout); }
    catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof NodeReplyError) throw new ApiError(error.status >= 400 && error.status < 500 ? error.status : 502, `Нода вернула ошибку: ${error.code}`);
      throw new ApiError(502, 'WebSocket ноды недоступен');
    }
  }
}
