'use client';

import { useEffect, useState } from 'react';
import { errorText } from '@/shared/api/client';
import { deletionStatus } from '@/shared/model/deletion';
import { Dialog } from '@/shared/ui/dialog';
import { ResourceCard, ResourceList } from '@/shared/ui/resource-card';
import { storageApi } from '@/features/storage/api';
import { ProfileDialog } from '@/features/storage/profile-dialog';
import { StorageDetails } from './storage-details';
import type { Profile } from '@/features/storage/types';
import { usePolling } from '@/shared/model/use-polling';
import { Button } from '@/shared/ui/button';

export default function StoragePage() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selected, setSelected] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const deleting = profiles.some((profile) => profile.deletionMode);
  useEffect(() => {
    storageApi.list().then(({ storages }) => {
      setProfiles((previous) => [...storages, ...previous.filter((item) => !storages.some((profile) => profile.id === item.id))]);
    }).catch((failure) => setError(errorText(failure)));
  }, []);
  usePolling(4000, async () => { setProfiles((await storageApi.list()).storages); }, [deleting], { enabled: deleting, immediate: false });
  const profile = profiles.find((item) => item.id === selected);
  return <>
    <main className="workspace">
      <div className="heading"><h1>S3-хранилища</h1><Button variant="primary" onClick={() => setAdding(true)}>Добавить хранилище</Button></div>
      {error && <p className="error" role="alert">{error}</p>}
      {!profiles.length && <p className="empty">Добавьте хранилище, чтобы выбрать его в задании.</p>}
      {profiles.length > 0 && <ResourceList>
        {profiles.map((item) => <ResourceCard key={item.id} title={item.name} pressed={selected === item.id} onOpen={() => setSelected(item.id)}
          tone={item.deletionMode ? 'bad' : 'good'} status={item.deletionMode ? deletionStatus(item.deletionMode) : 'Доступно'} subtitle={item.endpoint}
          facts={[{ label: 'Бакет', value: item.bucket }, { label: 'Префикс', value: item.prefix || 'Без префикса' }]} />)}
      </ResourceList>}
    </main>
    {profile && <Dialog variant="sheet" key={profile.id} title="S3-хранилище" onClose={() => setSelected('')}><StorageDetails profile={profile}
      onChange={(updated) => setProfiles((items) => items.map((item) => item.id === updated.id ? updated : item))} /></Dialog>}
    {adding && <ProfileDialog onClose={() => setAdding(false)} onSave={(item) => { setProfiles((previous) => [...previous, item]); setSelected(item.id); }} />}
  </>;
}
