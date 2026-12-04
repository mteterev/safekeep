import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { isCommandFrame, type CommandArgs, type CommandMethod, type CommandRequest } from '@safekeep/engine/command-protocol.js';
import type { Receipt } from '@safekeep/engine/operations.js';
export type { Receipt } from '@safekeep/engine/operations.js';

export class NodeUnavailable extends Error {}
export class NodeReplyError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}


type Reply = { resolve: (result: unknown) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> };

type ReceiptListener = (node: string, receipt: Receipt) => Promise<void>;

export class Link {
  private socket?: WebSocket;
  private opening?: Promise<void>;
  private replies = new Map<string, Reply>();
  private retryAt = 0;
  private alive = true;
  private ready = false;
  private heartbeat?: ReturnType<typeof setInterval>;

  constructor(readonly id: string, readonly address: string, readonly secret: string, readonly identity: string, private readonly receive: ReceiptListener) {}

  connect() {
    if (this.opening) return this.opening;
    if (this.connected) return Promise.resolve();
    if (Date.now() < this.retryAt) return Promise.reject(new NodeUnavailable('Нода недоступна, ждём переподключения'));

    const socket = new WebSocket(this.address, { headers: { Authorization: `Bearer ${this.secret}` }, handshakeTimeout: 4000,
      maxPayload: 64 * 1024, perMessageDeflate: false });
    this.socket = socket;
    this.opening = new Promise<void>((resolve, reject) => {
      let authenticated = false;
      const timer = setTimeout(() => socket.terminate(), 5000);
      socket.on('message', (raw, binary) => {
        let frame: unknown;
        try { frame = binary ? null : JSON.parse(raw.toString()); } catch { socket.terminate(); return; }
        if (!isCommandFrame(frame)) { socket.terminate(); return; }
        if (!authenticated) {
          if (frame.type !== 'hello' || frame.nodeId !== this.identity) {
            reject(new NodeUnavailable('WebSocket ответил с другим ID ноды или версией протокола'));
            socket.terminate();
            return;
          }
          authenticated = true;
          this.ready = true;
          clearTimeout(timer);
          this.alive = true;
          this.heartbeat = setInterval(() => {
            if (!this.alive) { socket.terminate(); return; }
            this.alive = false;
            socket.ping();
          }, 15_000);
          this.heartbeat.unref();
          resolve();
          return;
        }
        if (frame.type === 'operation') {
          void this.receive(this.id, frame.receipt).catch(() => console.error('Не удалось сохранить результат ноды'));
        }
        if (frame.type !== 'reply') return;
        const pending = this.replies.get(frame.id);
        if (!pending) return;
        this.replies.delete(frame.id);
        clearTimeout(pending.timeout);
        if ('error' in frame) pending.reject(new NodeReplyError(frame.status, frame.error));
        else pending.resolve(frame.result);
      });
      socket.on('pong', () => { this.alive = true; });
      socket.on('error', () => socket.terminate());
      socket.on('close', () => {
        this.ready = false;
        clearTimeout(timer);
        clearInterval(this.heartbeat);
        this.retryAt = Date.now() + 2000;
        const error = new NodeUnavailable('Потеряно WebSocket-соединение с нодой');
        reject(error);
        for (const pending of this.replies.values()) { clearTimeout(pending.timeout); pending.reject(error); }
        this.replies.clear();
      });
    }).finally(() => { this.opening = undefined; });
    return this.opening;
  }

  close() { this.socket?.terminate(); }

  get connected() { return this.ready && this.socket?.readyState === WebSocket.OPEN; }

  async call<T = unknown>(method: CommandMethod, args: CommandArgs, ms = 7000): Promise<T> {
    await this.connect();
    const socket = this.socket!;
    if (socket.readyState !== WebSocket.OPEN) throw new NodeUnavailable('Нода отключилась');
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.replies.delete(id);
        reject(new NodeUnavailable('Истёк тайм-аут ответа ноды'));
      }, ms);
      this.replies.set(id, { resolve: (result) => resolve(result as T), reject, timeout });
      socket.send(JSON.stringify({ id, method, args } satisfies CommandRequest), (error) => {
        if (!error) return;
        this.replies.delete(id);
        clearTimeout(timeout);
        reject(new NodeUnavailable('Нода отключилась'));
      });
    });
  }
}


@Injectable()
export class NodeConnections {
  private readonly links = new Map<string, Link>();
  private receive: ReceiptListener = async () => {};

  onReceipt(listener: ReceiptListener) { this.receive = listener; }

  link(id: string, address: string, secret: string, identity: string) {
    const old = this.links.get(id);
    if (old && old.address === address && old.secret === secret && old.identity === identity) return old;
    old?.close();
    const link = new Link(id, address, secret, identity, (node, receipt) => this.receive(node, receipt));
    this.links.set(id, link);
    return link;
  }

  connected(id: string) { return this.links.get(id)?.connected ?? false; }
  remove(id: string) {
    this.links.get(id)?.close();
    this.links.delete(id);
  }
  close() {
    this.receive = async () => {};
    for (const link of this.links.values()) link.close();
    this.links.clear();
  }
}
