import { Controller, Get, Header, HttpException, UseGuards } from '@nestjs/common';
import { statfsSync } from 'node:fs';
import { archiveFormats } from '../archives/archive-format.ts';
import { InventoryService } from '../inventory/inventory.service.ts';
import { NodeAuth } from '../runtime/node-auth.ts';
import { NodeConfig } from '../runtime/node-config.ts';
import { NodeIdentity } from '../runtime/node-identity.ts';

@Controller()
export class HealthController {
  @Get('healthz')
  @Header('Cache-Control', 'no-store')
  health() { return { ok: true }; }
}

@Controller('v1')
@UseGuards(NodeAuth)
export class StatusController {
  constructor(private readonly config: NodeConfig, private readonly identity: NodeIdentity, private readonly inventory: InventoryService) {}

  @Get('info')
  @Header('Cache-Control', 'no-store')
  info() {
    try {
      const disk = statfsSync(this.config.archiveDir);
      return {
        nodeId: this.identity.id, protocolVersion: 1, version: '0.4.0',
        features: ['ws-commands', 'docker-exec:custom', 's3:named-paths', 's3:named-files', ...Object.keys(archiveFormats).filter((engine) => engine !== 'custom').map((engine) => `db:${engine}`)],
        disk: { totalBytes: disk.blocks * disk.bsize, availableBytes: disk.bavail * disk.bsize, measuredAt: new Date().toISOString() },
      };
    } catch { throw new HttpException({ error: 'archive_disk_unavailable' }, 503); }
  }

  @Get('containers')
  @Header('Cache-Control', 'no-store')
  async containers() {
    try { return await this.inventory.list(); }
    catch { throw new HttpException({ error: 'docker_inventory_unavailable' }, 503); }
  }
}
