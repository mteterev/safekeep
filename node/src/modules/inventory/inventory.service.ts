import { HttpException, Injectable } from '@nestjs/common';
import { createWriteStream } from 'node:fs';
import { hostname } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { apiError } from '../../common/protocol.ts';
import { NodeConfig } from '../runtime/node-config.ts';
import { execDumpPath, execDumpTimeout, execTrailer, type CustomExecSource } from './exec-source.ts';
import { readSocketJson, socketRequest, streamJson } from './unix-http.ts';

type Inventory = { containers: { id: string; name: string; state: string; networks: string[]; customExec?: boolean }[] };

function execFailure(value: unknown): never {
  if (value && typeof value === 'object' && 'error' in value && typeof value.error === 'string') throw apiError(422, value.error);
  throw apiError(502, 'Нода получила некорректный результат Docker Exec');
}

@Injectable()
export class InventoryService {
  constructor(private readonly config: NodeConfig) {}

  async list() { return await readSocketJson(this.config.inventorySocket, '/containers') as Inventory; }

  async requireSharedNetwork(containerName: string) {
    const { containers } = await this.list();
    const self = hostname();
    const node = containers.find((item) => item.id === self || item.id.slice(0, 12) === self)
      ?? containers.find((item) => item.name === 'safekeep-node');
    const nodeNetworks = node?.networks ?? [];
    const source = containers.find((item) => item.name === containerName);
    if (!source || source.state !== 'running') throw new Error('Контейнер источника не запущен или не найден');
    if (!source.networks.some((network) => !['bridge', 'host', 'none'].includes(network) && nodeNetworks.includes(network))) {
      throw new Error('У ноды и контейнера источника нет общей пользовательской сети Docker');
    }
  }

  private async requestExec(body: CustomExecSource) {
    try {
      const response = await socketRequest(this.config.inventorySocket, execDumpPath, { body, signal: AbortSignal.timeout(execDumpTimeout + 1000) });
      if (response.statusCode === 200) return response;
      if (response.statusCode === 400 || response.statusCode === 422) execFailure(await streamJson(response, 16 * 1024));
      response.resume();
      if (response.statusCode === 404) throw apiError(503, 'Компонент Docker на ноде не поддерживает Docker Exec');
      throw apiError(503, 'Компонент Docker на ноде недоступен');
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) throw apiError(504, 'Истекло время выполнения Docker Exec');
      throw apiError(503, 'Компонент Docker на ноде недоступен');
    }
  }

  async checkCustomExec(source: CustomExecSource) {
    const { containers } = await this.list();
    const container = containers.find((item) => item.name === source.container && item.state === 'running');
    if (!container?.customExec) throw apiError(422, 'Выберите запущенный контейнер с меткой safekeep.custom-exec=true');
  }

  async dumpCustomExec(source: CustomExecSource, destination: string) {
    const response = await this.requestExec(source);
    await pipeline(response, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
    const trailer = response.trailers[execTrailer];
    if (!trailer) throw new Error('Поток Docker Exec прерван');
    const result = JSON.parse(Buffer.from(trailer, 'base64url').toString('utf8')) as { ok?: boolean; error?: string };
    if (result.ok !== true) throw new Error(result.error ?? 'Команда Docker Exec завершилась с ошибкой');
  }
}
