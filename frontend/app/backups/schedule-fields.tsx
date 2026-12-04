'use client';

import { useState } from 'react';
import { ErrorMessage } from '@/shared/ui/error-message';
import { browserTimeZone, cronError } from '@/features/backups/model/schedule-check';
import { useSchedulePreview } from './schedule-preview';
import { TimezoneField } from './timezone-field';

export function ScheduleFields({ draftId, disabled }: { draftId: string; disabled: boolean }) {
  const [cron, setCron] = useState('0 3 * * *');
  const [timezone, setTimezone] = useState(browserTimeZone);
  const [enabled, setEnabled] = useState(false);
  const check = useSchedulePreview(cron, timezone, draftId);

  return <fieldset className="job-fields" disabled={disabled}>
    <legend>Расписание</legend>
    <div className="input-pair">
      <label>Cron<input name="cron" value={cron} aria-invalid={Boolean(cronError(cron) || check.remoteError)}
        ref={(node) => { node?.setCustomValidity(cronError(cron) || check.remoteError); }}
        onChange={(event) => setCron(event.target.value)} required spellCheck={false} autoComplete="off" /></label>
      <label>Часовой пояс<TimezoneField value={timezone} onChange={setTimezone} /></label>
    </div>
    <label className="checkbox"><input name="enabled" type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Включить расписание</label>
    <div role="status" className="job-field-note">
      {!enabled ? 'После создания задание можно запустить вручную.' :
        check.nextText ? `Следующий запуск — ${check.nextText} (${timezone})` :
          !check.local && !check.remoteError ? 'Рассчитываем следующий запуск…' : null}
    </div>
    <ErrorMessage>{check.local || check.remoteError}</ErrorMessage>
  </fieldset>;
}
