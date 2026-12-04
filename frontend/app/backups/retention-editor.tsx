'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { ErrorMessage as Issue } from '@/shared/ui/error-message';
import type { StoragePolicy } from '@/features/storage/types';
import { backupsApi } from '@/features/backups/api';
import { readStorageFields, StorageFields } from './fields/storage';
import type { Options, Preview } from '@/features/backups/types';
import { Button } from '@/shared/ui/button';

export function RetentionEditor({ jobId, policy, onSave, onCancel, profiles, added, addStorage, localLocation, allowPanel }: { jobId: string; policy: StoragePolicy; onSave: (value: StoragePolicy) => void; onCancel: () => void; localLocation: string; allowPanel: boolean } & Options) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (added) setPreview(null); }, [added]);

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readStorageFields(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try { setPreview(await backupsApi.preview(jobId, { ...fields, revision: policy.revision })); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function save() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const { storage } = await backupsApi.saveStorage(jobId, { token: preview.token });
      onSave(storage);
      setPreview(null);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <form className="job-inline-form" onSubmit={review} onChange={() => setPreview(null)}>
    <StorageFields key={policy.revision} profiles={profiles} initial={policy} add={addStorage} added={added} disabled={busy} localLocation={localLocation} allowPanel={allowPanel} />
    <div className="actions">
      <Button disabled={busy}>Проверить изменение сроков</Button>
      <Button type="button" disabled={busy} onClick={onCancel}>Отмена</Button>
    </div>
    {preview && <div className="storage-preview" role="status">
      <p>Под удаление после изменения попадут локальные копии: {preview.local}.</p>
      {allowPanel && <p>Копии на панели под удаление: {preview.panel}.</p>}
      {preview.targets.map((target) => <p key={target.id}>{target.name} · облачные копии под удаление: {target.copies}</p>)}
      <Button variant="primary" type="button" disabled={busy} onClick={save}>Сохранить правила хранения</Button>
    </div>}
    <Issue>{error}</Issue>
  </form>;
}
