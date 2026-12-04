'use client';

import { useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { Button } from '@/shared/ui/button';
import { Dialog, useDialogClose } from '@/shared/ui/dialog';
import { storageApi } from './api';
import type { Profile, StorageInput } from './types';

export function ProfileDialog({ profile, onClose, onSave }: { profile?: Profile; onClose: () => void; onSave: (profile: Profile) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Dialog title={profile ? 'Изменить S3-хранилище' : 'Добавить S3-хранилище'} busy={busy} onClose={onClose}>
    <ProfileForm profile={profile} error={error} busy={busy} setError={setError} setBusy={setBusy} onSave={onSave} />
  </Dialog>;
}

function ProfileForm({ profile, error, busy, setError, setBusy, onSave }: {
  profile?: Profile; error: string; busy: boolean; setError: (value: string) => void; setBusy: (value: boolean) => void; onSave: (profile: Profile) => void;
}) {
  const close = useDialogClose();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const input: StorageInput = {
        name: textField(form, 'name'), endpoint: textField(form, 'endpoint'), region: textField(form, 'region'),
        bucket: textField(form, 'bucket'), prefix: textField(form, 'prefix'), pathStyle: form.has('pathStyle'),
        accessKey: textField(form, 'accessKey'), secretKey: textField(form, 'secretKey'),
      };
      const { storage } = profile ? await storageApi.update(profile.id, input) : await storageApi.create(input);
      onSave(storage);
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <label>Имя<input name="name" maxLength={100} required defaultValue={profile?.name} /></label>
    <label>Адрес S3<input name="endpoint" type="url" placeholder="https://storage.example.org" required defaultValue={profile?.endpoint} readOnly={profile?.locationLocked} /></label>
    <div className="input-pair"><label>Бакет<input name="bucket" required defaultValue={profile?.bucket} readOnly={profile?.locationLocked} /></label><label>Регион<input name="region" defaultValue={profile?.region ?? 'us-east-1'} required /></label></div>
    <label>Префикс<input name="prefix" placeholder="Необязательно" defaultValue={profile?.prefix} readOnly={profile?.locationLocked} /></label>
    {profile?.locationLocked && <p className="job-field-note">Адрес, бакет и префикс закреплены: в хранилище есть копии, и очистка ищет их по этим настройкам. Имя, регион, ключи и способ адресации можно сменить.</p>}
    <label className="checkbox"><input name="pathStyle" type="checkbox" defaultChecked={profile?.pathStyle ?? true} /> Бакет в пути URL</label>
    <label>Access key<input name="accessKey" type="password" autoComplete="off" required={!profile} placeholder={profile ? 'Оставьте пустым, чтобы не менять' : undefined} /></label>
    <label>Secret key<input name="secretKey" type="password" autoComplete="new-password" required={!profile} placeholder={profile ? 'Оставьте пустым, чтобы не менять' : undefined} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <Button variant="primary" disabled={busy}>{profile ? 'Сохранить изменения' : 'Сохранить хранилище'}</Button>
  </form>;
}
