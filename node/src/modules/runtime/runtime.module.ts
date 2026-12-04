import { Module } from '@nestjs/common';
import { NodeAuth } from './node-auth.ts';
import { NodeConfig } from './node-config.ts';
import { NodeIdentity } from './node-identity.ts';

@Module({ providers: [NodeAuth, NodeConfig, NodeIdentity], exports: [NodeAuth, NodeConfig, NodeIdentity] })
export class RuntimeModule {}
