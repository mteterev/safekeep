import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ResourceDeletionRepository } from '../../resource-deletion/resource-deletion.repository.ts';
import { RetentionRepository } from './retention.repository.ts';

@Injectable()
export class RetentionWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(private readonly retention: RetentionRepository, private readonly deletion: ResourceDeletionRepository) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), 10_000);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.retention.enqueueExpired();
      await this.deletion.finalize();
    }
    catch { console.error('Не удалось обработать очередь удаления архивов'); }
    finally { this.running = false; }
  }
}
