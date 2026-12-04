import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { BackupsRepository } from '../backups.repository.ts';
import { nextSlot } from './cron.ts';

@Injectable()
export class BackupScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private processing = false;
  private stopping = false;

  constructor(private readonly repository: BackupsRepository) {}

  async onApplicationBootstrap() {
    const now = new Date();
    for (const job of await this.repository.due(now)) {
      if (job.nextAt) await this.repository.compareSchedule(job.id, job.nextAt, nextSlot(job, job.id, now));
    }
    this.timer = setInterval(() => void this.tick(), 500);
    this.timer.unref();
  }

  onModuleDestroy() { this.stopping = true; clearInterval(this.timer); }

  private async tick() {
    if (this.processing || this.stopping) return;
    this.processing = true;
    try {
      for (const job of await this.repository.due(new Date(), 100)) {
        if (this.stopping) break;
        if (job.nextAt) await this.repository.acceptSlot(job.id, job.nextAt, nextSlot(job, job.id, job.nextAt));
      }
    } catch { console.error('Панель не смогла рассчитать плановые запуски'); }
    finally { this.processing = false; }
  }
}
