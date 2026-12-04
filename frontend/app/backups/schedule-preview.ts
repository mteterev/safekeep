'use client';

import { useEffect, useState } from 'react';
import { errorText } from '@/shared/api/client';
import { backupsApi } from '@/features/backups/api';
import { when } from '@/features/backups/model/format';
import { cronError, timezoneError } from '@/features/backups/model/schedule-check';

export function useSchedulePreview(cron: string, timezone: string, seed: string, active = true) {
  const local = cronError(cron) || timezoneError(timezone);
  const [remote, setRemote] = useState<{ cron: string; timezone: string; text?: string; error?: string } | null>(null);

  useEffect(() => {
    if (!active || local) return;
    let current = true;
    const timer = setTimeout(() => {
      backupsApi.previewSchedule(cron, timezone, seed)
        .then(({ nextAt }) => { if (current) setRemote({ cron, timezone, text: when(nextAt, timezone) }); })
        .catch((failure) => { if (current) setRemote({ cron, timezone, error: errorText(failure) }); });
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [active, cron, local, seed, timezone]);

  const match = remote?.cron === cron && remote.timezone === timezone ? remote : null;
  return { local, remoteError: local || !match ? '' : match.error ?? '', nextText: local || !match ? '' : match.text ?? '' };
}
