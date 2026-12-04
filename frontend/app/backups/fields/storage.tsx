'use client';

import { useEffect, useState } from 'react';
import type { Profile, StorageSettings } from '@/features/storage/types';
import { Button } from '@/shared/ui/button';

export function readStorageFields(form: FormData): StorageSettings {
  const readDays = (key: string) => {
    const value = form.get(form.has('sharedDays') ? 'sharedDays' : key);
    return typeof value === 'string' && value !== '' ? Number(value) : 0;
  };
  return { localDays: readDays('localDays'), ...(form.has('panelCopy') ? { panelDays: readDays('panelDays') } : {}),
    targets: form.getAll('target').map(String).map((id) => ({ id, days: readDays(`s3-${id}`) })) };
}

export function StorageFields({ profiles, initial, add, added, disabled, localLocation, allowPanel }: { profiles: Profile[]; initial?: StorageSettings; add: () => void; added: string | null; disabled?: boolean; localLocation: string; allowPanel: boolean }) {
  const [selected, setSelected] = useState(() => new Set(initial?.targets.map((item) => item.id)));
  const [panel, setPanel] = useState(initial?.panelDays !== undefined);
  const [sharedDays, setSharedDays] = useState(String(initial?.localDays ?? 0));
  const [separate, setSeparate] = useState(() => !!initial && (
    (initial.panelDays !== undefined && initial.panelDays !== initial.localDays) ||
    initial.targets.some(({ days }) => days !== initial.localDays)
  ));
  const [days, setDays] = useState<Record<string, string>>(() => ({
    ...(initial ? { localDays: String(initial.localDays) } : {}),
    ...(initial?.panelDays === undefined ? {} : { panelDays: String(initial.panelDays) }),
    ...Object.fromEntries((initial?.targets ?? []).map(({ id, days }) => [`s3-${id}`, String(days)])),
  }));
  const activeProfiles = profiles.filter(({ id }) => selected.has(id));
  const hasDestinations = (allowPanel && panel) || activeProfiles.length > 0;
  const customize = hasDestinations && separate;
  const duration = (name: string) => <input name={name} type="number" min={0} max={36500}
    value={days[name] ?? sharedDays} onChange={(event) => {
      const { value } = event.target;
      setDays((previous) => ({ ...previous, [name]: value }));
    }} />;
  useEffect(() => { if (added) setSelected((previous) => new Set([...previous, added])); }, [added]);
  return <fieldset className="storage-fields" disabled={disabled}>
    <legend>Хранение</legend>
    <h3>Места хранения</h3>
    <div className="storage-origin"><strong>Исходный архив</strong><span>{localLocation}</span></div>
    <div className="storage-options">
      {allowPanel && <label className="checkbox"><input type="checkbox" name="panelCopy" checked={panel} onChange={(event) => setPanel(event.target.checked)} />Копия на сервере панели</label>}
      {profiles.map((item) => <label className="checkbox" key={item.id}><input name="target" type="checkbox" value={item.id} checked={selected.has(item.id)}
          onChange={(event) => {
            const enabled = event.target.checked;
            setSelected((previous) => { const next = new Set(previous); if (enabled) next.add(item.id); else next.delete(item.id); return next; });
          }} />S3 · {item.name}</label>)}
    </div>
    <Button type="button" onClick={add}>Добавить S3-хранилище</Button>
    <div className="storage-retention">
      <h3>Срок хранения, дней</h3>
      {hasDestinations && <label className="checkbox"><input type="checkbox" checked={separate} onChange={(event) => {
        const enabled = event.target.checked;
        if (!enabled) setSharedDays(days.localDays ?? sharedDays);
        setSeparate(enabled);
      }} />Отдельный срок для каждой копии</label>}
      {customize ? <div className="storage-durations">
        <label>Исходный архив{duration('localDays')}</label>
        {allowPanel && panel && <label>Сервер панели{duration('panelDays')}</label>}
        {activeProfiles.map(({ id, name }) => <label key={id}>S3 · {name}{duration(`s3-${id}`)}</label>)}
      </div> : <div className="storage-durations">
        <label>{hasDestinations ? 'Все копии' : 'Исходный архив'}<input name="sharedDays" type="number" min={0} max={36500}
          value={separate ? days.localDays ?? sharedDays : sharedDays} onChange={(event) => {
            setSharedDays(event.target.value);
            if (separate) setDays((previous) => ({ ...previous, localDays: event.target.value }));
            else setDays({});
          }} /></label>
      </div>}
      <p className="job-field-note">0 — бессрочно.</p>
      {allowPanel && <p className="job-field-note">Исходник на ноде удаляется по сроку, если есть копия на панели или в S3.</p>}
    </div>
  </fieldset>;
}
