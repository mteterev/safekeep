import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { publicError } from '../../common/protocol.ts';
import { commandProtocolVersion, isCommandRequest, type CommandFrame } from '@safekeep/engine/command-protocol.js';
import { NodeAuth } from '../runtime/node-auth.ts';
import { NodeIdentity } from '../runtime/node-identity.ts';
import { CommandRouter } from './command-router.ts';
import type { Receipt } from './command.types.ts';

function send(socket: WebSocket, frame: CommandFrame) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
}

@Injectable()
export class CommandsGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  private server?: Server;

  constructor(private readonly adapter: HttpAdapterHost, private readonly auth: NodeAuth,
    private readonly identity: NodeIdentity, private readonly router: CommandRouter) {}

  onApplicationBootstrap() {
    const server: Server = this.adapter.httpAdapter.getHttpServer();
    this.server = server;
    this.sockets.on('connection', this.onConnection);
    server.on('upgrade', this.onUpgrade);
  }

  onModuleDestroy() {
    this.server?.off('upgrade', this.onUpgrade);
    for (const socket of this.sockets.clients) socket.terminate();
    this.sockets.close();
  }

  private readonly onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (request.url !== '/v1/commands' || !this.auth.accepts(request.headers.authorization)) {
      const response = request.url === '/v1/commands' ? '401 Unauthorized' : '404 Not Found';
      socket.end(`HTTP/1.1 ${response}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    this.sockets.handleUpgrade(request, socket, head, (connection) => this.sockets.emit('connection', connection));
  };

  private readonly publish = (receipt: Receipt) => {
    for (const socket of this.sockets.clients) send(socket, { type: 'operation', receipt });
  };

  private readonly onConnection = (socket: WebSocket) => {
    socket.on('error', () => socket.terminate());
    send(socket, { type: 'hello', protocol: commandProtocolVersion, nodeId: this.identity.id });
    socket.on('message', (message, binary) => {
      if (binary) { socket.close(1003); return; }
      let request: unknown;
      try { request = JSON.parse(message.toString()); } catch { socket.close(1007); return; }
      if (!isCommandRequest(request)) { socket.close(1008); return; }
      void Promise.resolve().then(() => this.router.dispatch(request.method, request.args, this.publish)).then(
        (result) => send(socket, { type: 'reply', id: request.id, result }),
        (error) => send(socket, { type: 'reply', id: request.id, ...publicError(error) }),
      );
    });
  };
}
