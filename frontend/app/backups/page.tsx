'use client';

import { useEffect, useState } from 'react';
import { errorText } from '@/shared/api/client';
import { ErrorMessage as Issue } from '@/shared/ui/error-message';
import { deletionStatus } from '@/shared/model/deletion';
import { Dialog } from '@/shared/ui/dialog';
import { ResourceCard, ResourceList } from '@/shared/ui/resource-card';
import { storageApi } from '@/features/storage/api';
import { ProfileDialog } from '@/features/storage/profile-dialog';
import type { Profile } from '@/features/storage/types';
import { backupsApi } from '@/features/backups/api';
import { JobDetail } from './job-detail';
import { NewJobForm } from './new-job-form';
import { runStatus, sourceLabel, when } from '@/features/backups/model/format';
import type { Job } from '@/features/backups/types';
import { usePolling } from '@/shared/model/use-polling';
import { Button } from '@/shared/ui/button';

export default function BackupsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, select] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [addingStorage, setAddingStorage] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    backupsApi.list().then(({ jobs }) => {
      if (current) setJobs((previous) => [...jobs.filter((job) => !previous.some((item) => item.id === job.id)), ...previous]);
    })
      .catch((failure) => { if (current) setError(errorText(failure)); })
      .finally(() => { if (current) setLoading(false); });
    storageApi.list().then(({ storages }) => {
      if (current) setProfiles((previous) => [...storages.filter((profile) => !profile.deletionMode && !previous.some((item) => item.id === profile.id)), ...previous]);
    })
      .catch((failure) => { if (current) setStorageError(errorText(failure)); });
    return () => { current = false; };
  }, []);

  usePolling(5000, async () => { setJobs((await backupsApi.list()).jobs); }, [], { immediate: false });

  function update(job: Job) {
    setJobs((old) => [...old.filter((item) => item.id !== job.id), job].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
    select(job.id);
    setCreating(false);
  }

  const job = jobs.find((item) => item.id === selected);
  const options = { profiles, added, addStorage: () => setAddingStorage(true), clearAdded: () => setAdded(null) };
  return <>
    <main className="workspace">
      <div className="heading"><div><h1>Задания</h1><p>Резервные копии баз данных</p></div>
        <Button variant="primary" onClick={() => { setAdded(null); setCreating(!creating); }}>{creating ? 'Закрыть форму' : 'Добавить задание'}</Button></div>
      <Issue>{error}</Issue>
      {storageError && (creating || job) && <Issue>Не удалось загрузить список S3. {storageError}</Issue>}
      {!loading && !jobs.length && !error && !creating && <p className="empty">Добавьте задание, чтобы настроить первый бэкап.</p>}
      {jobs.length > 0 && <ResourceList>
        {jobs.map((item) => <JobCard key={item.id} job={item} pressed={selected === item.id} onOpen={() => { setAdded(null); select(item.id); setCreating(false); }} />)}
      </ResourceList>}
    </main>
    {creating && <Dialog variant="sheet" title="Новое задание" onClose={() => { setCreating(false); setAdded(null); }}><NewJobForm onSave={(job) => { setAdded(null); update(job); }} {...options} /></Dialog>}
    {job && !creating && <Dialog variant="sheet" key={job.id} title="Задание" onClose={() => { select(''); setAdded(null); }}><JobDetail job={job} onChange={update} {...options} /></Dialog>}
    {addingStorage && <ProfileDialog onClose={() => setAddingStorage(false)} onSave={(item) => { setProfiles((old) => [...old.filter((profile) => profile.id !== item.id), item]); setAdded(item.id); }} />}
  </>;
}

function JobCard({ job, pressed, onOpen }: { job: Job; pressed: boolean; onOpen: () => void }) {
  const failed = job.overview?.latestStatus === 'failed' || job.overview?.latestStatus === 'interrupted';
  const tone = job.deletionMode || failed ? 'bad' : job.enabled ? 'good' : 'idle';
  const status = job.deletionMode ? deletionStatus(job.deletionMode) : failed ? 'Ошибка' : job.enabled ? 'Активно' : 'Приостановлено';
  const alerts = job.deletionMode ? [] : [
    failed && job.overview?.latestStatus ? runStatus(job.overview.latestStatus, job.source.mode) : '',
    job.overview?.failedCopies ? `Ошибки S3 в последнем запуске · ${job.overview.failedCopies}` : '',
    job.overview?.delayed ? `Задержанные операции · ${job.overview.delayed}` : '',
  ].filter((item): item is string => Boolean(item));
  return <ResourceCard title={job.name} status={status} tone={tone} subtitle={sourceLabel(job)} pressed={pressed} onOpen={onOpen} alerts={alerts} facts={[
    { label: 'Расписание', value: `${job.cron} · ${job.timezone}` },
    { label: 'Последний бэкап', value: job.overview?.lastBackup ? when(job.overview.lastBackup, job.timezone) : 'Пока нет' },
  ]} />;
}
