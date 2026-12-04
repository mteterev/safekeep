'use client';

import { useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { DeleteResource, deletionStatus } from '@/shared/ui/delete-resource';
import { MonitoringThreshold } from '@/features/monitoring/threshold';
import type { Profile, StorageCheck, StorageUsage } from '@/features/storage/types';
import { ProfileDialog } from '@/features/storage/profile-dialog';
import { storageApi } from '@/features/storage/api';
import { Button } from '@/shared/ui/button';

const probes = { list: 'Список объектов', write: 'Запись', read: 'Чтение', delete: 'Удаление тестового объекта' };

export function StorageDetails({ profile, onChange }: { profile: Profile; onChange: (profile: Profile) => void }) {
  const [checks, setChecks] = useState<StorageCheck | null>(null);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    setBusy(true);
    setError('');
    try {
      if (action === 'usage') setUsage(await storageApi.usage(profile.id));
      else setChecks(await storageApi.check(profile.id));
    }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <section className="detail">
    <div className="heading"><div><h2>{profile.name}</h2><p className="mono">{profile.endpoint} · {profile.bucket}{profile.prefix && ` / ${profile.prefix}`}</p></div>
      <div className="actions">
        {!profile.deletionMode && <Button type="button" disabled={busy} onClick={() => setEditing(true)}>Редактировать</Button>}
        <DeleteResource label="Удалить хранилище" name={profile.name} mode={profile.deletionMode} disabled={busy}
          warning="Хранилище будет убрано из заданий. Safekeep удалит свои копии в этом S3. Локальные копии и копии в других S3 сохранят действующие сроки хранения."
          onDelete={async (mode) => onChange({ ...profile, ...await storageApi.remove(profile.id, mode) })} />
      </div></div>
    {profile.deletionMode === 'retention' && <p role="status">{deletionStatus(profile.deletionMode)}.</p>}
    {!profile.deletionMode && <><form className="schedule-form" onSubmit={check}>
      <div className="actions">
        <Button variant="primary" value="check" disabled={busy}>Проверить S3</Button>
        <Button value="usage" disabled={busy}>Измерить объём</Button>
      </div>
    </form>
    {busy && <p role="status">Проверяем доступ…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {usage && ('error' in usage ? <p className="error" role="alert">Не удалось измерить объём · {usage.error}</p> :
      <p>Объекты Safekeep · {usage.objects.toLocaleString('ru')} шт. · {usage.bytes.toLocaleString('ru')} Б · {new Date(usage.measuredAt).toLocaleString('ru')}</p>)}
    {checks && <ul className="run-list">{Object.entries(probes).map(([key, label]) => <li key={key}>
      {label} · {checks[key]?.ok ? 'Доступно' : checks[key]?.error ?? 'Не проверено'}
    </li>)}</ul>}
    <MonitoringThreshold kind="storage" id={profile.id} /></>}
    {editing && <ProfileDialog profile={profile} onClose={() => setEditing(false)} onSave={onChange} />}
  </section>;
}
