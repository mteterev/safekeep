'use client';

import { useCallback, useRef, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { ErrorMessage } from '@/shared/ui/error-message';
import { backupsApi } from '@/features/backups/api';
import { DirectSourceFields } from './fields/direct-source';
import { NodeSourceFields } from './fields/node-source';
import { archiveLocation, engines, requestKey, type Engine } from '@/features/backups/model/format';
import { ScheduleFields } from './schedule-fields';
import { readStorageFields, StorageFields } from './fields/storage';
import type { Job, Options, SourceInput, SourceMode } from '@/features/backups/types';
import { Button } from '@/shared/ui/button';

const sourceKeys = ['host', 'nodeId', 'container', 'database', 'user', 'password', 'authDatabase', 'collection', 'tenant', 'apiKey', 'sshConnectionId', 'command'] as const;

function engineOf(value: string): SourceInput['engine'] {
  if (value === 's3' || value === 'custom') return value;
  if (value in engines) return value as Engine;
  return 'postgres';
}

function readSource(form: FormData): SourceInput {
  const engine = engineOf(textField(form, 'engine'));
  const selected = textField(form, 'mode');
  const mode: SourceMode = engine === 'custom' ? 'docker-exec' : selected === 'node-network' ? 'node-network' : 'direct';
  const source: SourceInput = { mode, engine };
  for (const key of sourceKeys) if (form.has(key)) source[key] = textField(form, key);
  if (form.has('ssl')) source.ssl = textField(form, 'ssl') === 'require' ? 'require' : 'disable';
  if (form.has('port')) source.port = Number(form.get('port'));
  if (engine === 's3') source.profile = {
    endpoint: textField(form, 's3Endpoint'), bucket: textField(form, 's3Bucket'), region: textField(form, 's3Region'),
    prefix: textField(form, 's3Prefix'), accessKey: textField(form, 's3AccessKey'), secretKey: textField(form, 's3SecretKey'), pathStyle: form.has('s3PathStyle'),
  };
  return source;
}

type SourceCheck = { state: 'idle' | 'checking' | 'ok' } | { state: 'failed'; error: string };

export function NewJobForm({ onSave, profiles, addStorage, added }: { onSave: (job: Job) => void } & Options) {
  const [draftId] = useState(requestKey);
  const [engine, setEngine] = useState<Engine | 's3' | 'custom'>('postgres');
  const [connection, setMode] = useState<Exclude<SourceMode, 'docker-exec'> | 'ssh'>('direct');
  const mode = connection === 'node-network' && engine === 'custom' ? 'docker-exec' : connection;
  const [nodeName, setNodeName] = useState<string | null>(null);
  const [nodeReady, setNodeReady] = useState(false);
  const [check, setCheck] = useState<SourceCheck>({ state: 'idle' });
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const sourceRef = useRef<HTMLFieldSetElement>(null);
  const sourceVersion = useRef(0);
  const viaNode = mode === 'docker-exec' || mode === 'node-network';
  const sourceReady = !viaNode || nodeReady;
  const selectEngine = <label>Тип источника<select name="engine" value={engine} onChange={(event) => setEngine(event.target.value as typeof engine)}>
    {Object.entries(engines).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
    {connection !== 'ssh' && <option value="s3">S3-совместимое хранилище</option>}
    {viaNode && <option value="custom">Docker Exec</option>}
  </select></label>;

  function changeConnection(value: typeof connection) {
    if ((engine === 'custom' && value !== 'node-network') || (engine === 's3' && value === 'ssh')) setEngine('postgres');
    setMode(value);
  }

  const clearCheck = useCallback(() => {
    sourceVersion.current++;
    setCheck({ state: 'idle' });
  }, []);

  async function checkSource() {
    if (!formRef.current || !sourceRef.current || !sourceReady) return;
    const fields = sourceRef.current.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea');
    for (const field of fields) if (field.name !== 'name' && field.willValidate && !field.reportValidity()) return;
    const version = ++sourceVersion.current;
    setCheck({ state: 'checking' });
    try {
      await backupsApi.checkSource(readSource(new FormData(formRef.current)));
      if (version === sourceVersion.current) setCheck({ state: 'ok' });
    } catch (error) {
      if (version === sourceVersion.current) setCheck({ state: 'failed', error: errorText(error) });
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (!sourceReady || saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setSaveError('');
    try {
      const { job } = await backupsApi.create({ ...readSource(form), draftId, name: textField(form, 'name'), cron: textField(form, 'cron'),
        timezone: textField(form, 'timezone'), enabled: form.has('enabled'), storage: readStorageFields(form) });
      onSave(job);
    } catch (error) { setSaveError(errorText(error)); }
    finally { setSaving(false); }
  }

  return <form ref={formRef} onSubmit={save} className="new-job-form">
    <fieldset ref={sourceRef} className="job-fields" disabled={saving} onChange={(event) => {
      if (event.currentTarget.contains(event.target) && event.target.name !== 'name') clearCheck();
    }}>
      <legend>Источник</legend>
      <label>Имя задания<input name="name" maxLength={100} required /></label>
      <fieldset className="job-mode">
        <legend>Способ подключения</legend>
        <div className="job-mode-options">
          <label>
            <input name="mode" type="radio" value="direct" checked={connection === 'direct'} onChange={() => changeConnection('direct')} />
            <span><strong>Напрямую</strong><small>Панель подключается по адресу источника.</small></span>
          </label>
          <label>
            <input name="mode" type="radio" value="ssh" checked={connection === 'ssh'} onChange={() => changeConnection('ssh')} />
            <span><strong>Через SSH-туннель</strong><small>Панель подключается к БД через SSH-сервер.</small></span>
          </label>
          <label>
            <input name="mode" type="radio" value="node-network" checked={connection === 'node-network'} onChange={() => changeConnection('node-network')} />
            <span><strong>Через ноду</strong><small>{engine === 's3' ? 'Нода читает объекты по адресу S3.' : engine === 'custom' ? 'Нода выполняет указанную команду внутри контейнера.' : 'Нода подключается к базе по сети Docker.'}</small></span>
          </label>
        </div>
      </fieldset>
      {!viaNode && selectEngine}
      <DirectSourceFields engine={engine === 'custom' ? 'postgres' : engine} active={!viaNode} ssh={mode === 'ssh'} onSourceChange={clearCheck} />
      <NodeSourceFields engine={engine} active={viaNode} sourceSelect={viaNode ? selectEngine : null} onReady={setNodeReady} onNodeName={setNodeName} onEdit={clearCheck} />
      <div className="actions">
        <Button type="button" onClick={checkSource} disabled={!sourceReady || check.state === 'checking'}>{mode === 'docker-exec' ? 'Проверить контейнер' : 'Проверить подключение'}</Button>
        <div role="status">
          {check.state === 'checking' && <span className="job-field-note">Проверяем подключение…</span>}
          {check.state === 'ok' && <span className="good">{mode === 'docker-exec' ? 'Контейнер доступен для Docker Exec' : 'Источник доступен'}</span>}
        </div>
      </div>
      {check.state === 'failed' && <ErrorMessage>{check.error}</ErrorMessage>}
    </fieldset>
    <StorageFields profiles={profiles} add={addStorage} added={added} disabled={saving} allowPanel={viaNode} localLocation={archiveLocation(mode === 'ssh' ? 'direct' : mode, nodeName)} />
    <ScheduleFields draftId={draftId} disabled={saving} />
    <ErrorMessage>{saveError}</ErrorMessage>
    <Button variant="primary" disabled={saving || !sourceReady}>{saving ? 'Создаём задание…' : 'Создать задание'}</Button>
  </form>;
}
