import { HttpException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { NodeConfig } from './node-config.ts';

const digest = (value: string) => createHash('sha256').update(value).digest();

@Injectable()
export class NodeAuth implements CanActivate {
  private readonly expected: Buffer;

  constructor(config: NodeConfig) { this.expected = digest(`Bearer ${config.secret}`); }

  accepts(header?: string) { return timingSafeEqual(this.expected, digest(header ?? '')); }

  canActivate(context: ExecutionContext) {
    if (!this.accepts(context.switchToHttp().getRequest<Request>().headers.authorization)) {
      throw new HttpException({ error: 'unauthorized' }, 401);
    }
    return true;
  }
}
