'use client';

import { useRef, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { ErrorMessage as Issue } from '@/shared/ui/error-message';
import { DeleteResource, deletionStatus } from '@/shared/ui/delete-resource';
import { backupsApi } from '@/features/backups/api';
import { archiveLocation, requestKey, runStatus, sourceLabel, when } from '@/features/backups/model/format';
import { cronError, timezoneError } from '@/features/backups/model/schedule-check';
import { useSchedulePreview } from './schedule-preview';
import { SshConnectionEditor } from './fields/ssh-source';
import { RetentionEditor } from './retention-editor';
import { TimezoneField } from './timezone-field';
import { RunCopies } from './run-copies';
import type { Job, Options, Run } from '@/features/backups/types';
import { usePolling } from '@/shared/model/use-polling';
import { Button } from '@/shared/ui/button';

export function JobDetail({ job, onChange, profiles, added, addStorage, clearAdded }: { job: Job; onChange: (job: Job) => void } & Options) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [nextAt, setNextAt] = useState(job.nextAt);
  const [policy, setPolicy] = useState(job.storage);
  const [error, setError] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [renameError, setRenameError] = useState('');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState<'schedule' | 'storage' | null>(null);
  const [timezone, setTimezone] = useState(job.timezone);
  const [cron, setCron] = useState(job.cron);
  const scheduleCheck = useSchedulePreview(cron, timezone, job.id, editing === 'schedule');
  const manualKey = useRef<string | null>(null);
  const localLocation = archiveLocation(job.source.mode, job.nodeName);
  const storagePlaces = [
    { id: 'local', name: localLocation, days: policy.localDays },
    ...(policy.panelDays === undefined ? [] : [{ id: 'panel', name: 'Копия на сервере панели', days: policy.panelDays }]),
    ...policy.targets.map((target) => ({ ...target, name: profiles.find((profile) => profile.id === target.id)?.name ?? 'S3-хранилище' })),
  ];

  usePolling(4000, async () => {
    try {
      const data = await backupsApi.history(job.id);
      setRuns(data.runs);
      setNextAt(data.nextAt);
      setPolicy((old) => old.revision > data.storage.revision ? old : data.storage);
    } catch (failure) { setError(errorText(failure)); }
  }, [job.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const problem = cronError(String(form.get('cron') ?? '')) || timezoneError(String(form.get('timezone') ?? ''));
    if (problem) { setScheduleError(problem); return; }
    setScheduleError('');
    setBusy(true);
    try {
      const response = await backupsApi.schedule(job.id, { cron: textField(form, 'cron'), timezone: textField(form, 'timezone'), enabled: form.has('enabled') });
      onChange(response.job);
      setNextAt(response.job.nextAt);
      setEditing(null);
    } catch (failure) { setScheduleError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function run() {
    manualKey.current ??= requestKey();
    setError('');
    setBusy(true);
    try {
      const result = await backupsApi.run(job.id, manualKey.current);
      manualKey.current = null;
      setRuns((previous) => [result.run, ...previous.filter((item) => item.id !== result.run.id)].slice(0, 30));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setRenameError('');
    try {
      const { job: updated } = await backupsApi.rename(job.id, String(new FormData(event.currentTarget).get('name') ?? ''));
      onChange(updated);
      setRenaming(false);
    } catch (failure) { setRenameError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <section className="detail">
    <div className="heading job-head">
      {renaming && !job.deletionMode ? <form className="rename-form" onSubmit={rename}>
        <label>Имя задания<input name="name" defaultValue={job.name} maxLength={100} required autoFocus /></label>
        <p>Имя для путей в S3 останется «{job.s3Name}».</p>
        <Issue>{renameError}</Issue>
        <div className="actions">
          <Button variant="primary" disabled={busy}>Сохранить имя</Button>
          <Button type="button" disabled={busy} onClick={() => { setRenameError(''); setRenaming(false); }}>Отмена</Button>
        </div>
      </form> : <div><h2>{job.name}</h2><p>{sourceLabel(job)}</p></div>}
      <div className="job-toolbar">
        <div className="job-toolbar-side">
          {!job.deletionMode && <Button disabled={busy} aria-expanded={renaming} onClick={() => { setRenameError(''); setRenaming((open) => !open); }}>Переименовать</Button>}
          <DeleteResource label="Удалить задание" name={job.name} mode={job.deletionMode} disabled={busy}
            warning="Новые запуски остановятся. Safekeep удалит локальные копии, копии во всех S3 и историю задания."
            onDelete={async (mode) => {
              const { deletionMode } = await backupsApi.remove(job.id, mode);
              onChange({ ...job, deletionMode, enabled: false, nextAt: null });
            }} />
        </div>
        {!job.deletionMode && <Button variant="primary" onClick={run} disabled={busy}>Запустить сейчас</Button>}
      </div>
    </div>
    {job.source.sshConnectionId && <SshConnectionEditor id={job.source.sshConnectionId} />}
    {job.deletionMode === 'retention' && <p role="status">{deletionStatus(job.deletionMode)}.</p>}
    {!job.deletionMode && <>
      <div className="job-settings-summary">
        <section>
          <div className="job-settings-heading">
            <h3>Расписание</h3>
            <Button type="button" aria-expanded={editing === 'schedule'} onClick={() => {
              setScheduleError('');
              if (editing === 'schedule') setEditing(null);
              else { setTimezone(job.timezone); setCron(job.cron); setEditing('schedule'); }
            }}>{editing === 'schedule' ? 'Отмена' : 'Изменить'}</Button>
          </div>
          {editing === 'schedule' ? <form className="job-inline-form" onSubmit={save}>
            <label>Cron<input name="cron" value={cron} aria-invalid={Boolean(cronError(cron) || scheduleCheck.remoteError)} autoFocus
              ref={(node) => { node?.setCustomValidity(cronError(cron) || scheduleCheck.remoteError); }} onChange={(event) => setCron(event.target.value)} required spellCheck={false} autoComplete="off" /></label>
            <label>Часовой пояс<TimezoneField value={timezone} onChange={setTimezone} /></label>
            <Issue>{scheduleError || scheduleCheck.local || scheduleCheck.remoteError}</Issue>
            <label className="checkbox"><input name="enabled" type="checkbox" defaultChecked={job.enabled} /> Расписание включено</label>
            <div className="actions">
              <Button variant="primary" disabled={busy}>Сохранить расписание</Button>
            </div>
          </form> : <>
            <p>{!job.enabled ? 'Приостановлено' : nextAt ? `Следующий запуск ${when(nextAt, job.timezone)}` : 'Включено'}</p>
            <p className="job-schedule-meta"><code>{job.cron}</code><span>{job.timezone}</span></p>
          </>}
        </section>
        <section>
          <div className="job-settings-heading">
            <h3>Хранение</h3>
            <Button type="button" aria-expanded={editing === 'storage'} onClick={() => { clearAdded(); setEditing(editing === 'storage' ? null : 'storage'); }}>
              {editing === 'storage' ? 'Отмена' : 'Изменить'}
            </Button>
          </div>
          {editing === 'storage' ? <RetentionEditor jobId={job.id} localLocation={localLocation} policy={policy}
            onSave={(saved) => { setPolicy(saved); clearAdded(); setEditing(null); }}
            onCancel={() => { clearAdded(); setEditing(null); }}
            profiles={profiles} added={added} addStorage={addStorage} clearAdded={clearAdded} allowPanel={job.nodeId !== null} />
            : <dl className="job-storage-summary">
              {storagePlaces.map(({ id, name, days }) => <div key={id}><dt>{name}</dt><dd>{days === 0 ? 'Бессрочно' : `${days} дн.`}</dd></div>)}
            </dl>}
        </section>
      </div>
    </>}
    <Issue>{error}</Issue>
    <h3>История запусков</h3>
    {!runs.length && <p>Для этого задания пока нет запусков.</p>}
    <ul className="run-list">{runs.map((item) => <RunEntry key={item.id} item={item} job={job} busy={busy} run={run} localLocation={localLocation} />)}</ul>
  </section>;
}

function RunEntry({ item, job, busy, run, localLocation }: { item: Run; job: Job; busy: boolean; run: () => void; localLocation: string }) {
  const archive = item.result?.archive;
  return <li className="run-card">
    <header className="run-header">
      <div className="run-heading">
        <strong className="run-status" data-status={archive?.partial ? 'partial' : item.status}>
          {archive?.partial ? 'Частичный архив' : job.source.engine === 's3' && item.status === 'succeeded' ? 'Архив создан' : runStatus(item.status, job.source.mode)}
        </strong>
        <time dateTime={new Date(item.scheduledAt ?? item.createdAt).toISOString()}>{when(item.scheduledAt ?? item.createdAt, job.timezone)}</time>
        <span>{item.trigger === 'schedule' ? 'По расписанию' : 'Вручную'}</span>
      </div>
      {archive && <span className="run-file">
        <code>{archive.downloadName ?? archive.file}</code><span>{archive.bytes.toLocaleString('ru')} Б</span>
      </span>}
    </header>
    <Issue>{item.error}</Issue>
    {!job.deletionMode && ['failed', 'interrupted'].includes(item.status) && <div className="actions">
      <Button disabled={busy} onClick={run}>Запустить новый бэкап</Button>
    </div>}
    <RunCopies run={item} jobId={job.id} timezone={job.timezone} localLocation={localLocation} allowRetry={!job.deletionMode} />
  </li>;
}
