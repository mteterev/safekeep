'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { api, errorText } from '@/shared/api/client';
import { Button } from '@/shared/ui/button';
import { Dialog, useDialogClose } from '@/shared/ui/dialog';
import { ErrorMessage } from '@/shared/ui/error-message';

export type SshConnection = { id: string; name: string; host: string; port: number; username: string; method: 'key' | 'password' };
const endpoint = '/api/ssh-connections';

export function SshSourceFields({ enabled, onSourceChange }: { enabled: boolean; onSourceChange: () => void }) {
  const [connections, setConnections] = useState<SshConnection[]>([]);
  const [selected, select] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    api<{ connections: SshConnection[] }>(endpoint).then(({ connections }) => {
      if (active) setConnections((previous) => [...connections, ...previous.filter((item) => !connections.some(({ id }) => id === item.id))]);
    }).catch((failure) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [enabled]);

  if (!enabled) return null;
  const connection = connections.find((item) => item.id === selected);
  return <>
    <fieldset className="job-fields">
      <legend>SSH-сервер</legend>
      <label>SSH-подключение<select name="sshConnectionId" required value={selected} onChange={(event) => { select(event.target.value); onSourceChange(); }}>
        <option value="">Выберите подключение</option>
        {connections.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <div className="actions">
        <Button type="button" onClick={() => setAdding(true)}>Добавить SSH-подключение</Button>
        <Button type="button" disabled={!connection} onClick={() => setEditing(true)}>Изменить</Button>
        <Button type="button" variant="danger" disabled={!connection} onClick={() => setRemoving(true)}>Удалить</Button>
      </div>
      <p className="job-field-note">Удаление сохранит подключение, пока его использует действующее задание.</p>
      <ErrorMessage>{error}</ErrorMessage>
    </fieldset>
    {adding && createPortal(<SshDialog onClose={() => setAdding(false)} onSave={(item) => {
      setConnections((previous) => [...previous.filter(({ id }) => id !== item.id), item]);
      select(item.id);
      onSourceChange();
    }} />, document.body)}
    {editing && connection && createPortal(<SshDialog connection={connection} onClose={() => setEditing(false)} onSave={(item) => {
      setConnections((previous) => previous.map((current) => current.id === item.id ? item : current));
    }} />, document.body)}
    {removing && connection && createPortal(<RemoveSshDialog connection={connection} onClose={() => setRemoving(false)} onRemoved={() => {
      setConnections((previous) => previous.filter((item) => item.id !== connection.id));
      select('');
      onSourceChange();
    }} />, document.body)}
  </>;
}

export function SshConnectionEditor({ id }: { id: string }) {
  const [connection, setConnection] = useState<SshConnection | null>();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<{ connections: SshConnection[] }>(endpoint).then(({ connections }) => {
      if (active) setConnection(connections.find((item) => item.id === id) ?? null);
    }).catch((failure) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [id]);
  return <section className="ssh-connection">
    <div className="job-settings-heading"><h3>SSH-подключение</h3></div>
    {connection ? <p>{connection.name} · {connection.username}@{connection.host}:{connection.port}</p> : connection === null ? <p>Подключение уже удалено. Новые дампы этого задания через него не пойдут.</p> : !error && <p>Загружаем подключение…</p>}
    <ErrorMessage>{error}</ErrorMessage>
    {connection && <div className="actions">
      <Button type="button" onClick={() => setEditing(true)}>Изменить</Button>
      <Button type="button" variant="danger" onClick={() => setRemoving(true)}>Удалить</Button>
    </div>}
    {editing && connection && createPortal(<SshDialog connection={connection} onClose={() => setEditing(false)} onSave={setConnection} />, document.body)}
    {removing && connection && createPortal(<RemoveSshDialog connection={connection} onClose={() => setRemoving(false)} onRemoved={() => setConnection(null)} />, document.body)}
  </section>;
}

function SshDialog({ connection, onClose, onSave }: { connection?: SshConnection; onClose: () => void; onSave: (connection: SshConnection) => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [method, setMethod] = useState<'key' | 'password'>(connection?.method ?? 'key');
  const sameMethod = connection?.method === method;
  return <Dialog title={connection ? 'Изменить SSH-подключение' : 'Новое SSH-подключение'} busy={saving} showClose={false} onClose={onClose}>
    <SshForm connection={connection} method={method} setMethod={setMethod} sameMethod={sameMethod} error={error} saving={saving} setError={setError} setSaving={setSaving} onSave={onSave} />
  </Dialog>;
}

function SshForm({ connection, method, setMethod, sameMethod, error, saving, setError, setSaving, onSave }: {
  connection?: SshConnection; method: 'key' | 'password'; setMethod: (method: 'key' | 'password') => void; sameMethod: boolean;
  error: string; saving: boolean; setError: (value: string) => void; setSaving: (value: boolean) => void; onSave: (connection: SshConnection) => void;
}) {
  const close = useDialogClose();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    try {
      let authentication;
      if (method === 'key') {
        const file = fields.get('keyFile');
        if (file instanceof File && file.size) {
          if (file.size > 12_000) { setError('Выберите файл приватного ключа размером до 12 КБ'); return; }
          authentication = { privateKey: await file.text(), passphrase: fields.get('passphrase') };
        } else if (!sameMethod) { setError('Выберите файл приватного ключа размером до 12 КБ'); return; }
        else authentication = {};
      } else {
        const password = fields.get('password');
        if ((typeof password === 'string' && password.length) || !sameMethod) authentication = { password };
        else authentication = {};
      }
      const { connection: saved } = await api<{ connection: SshConnection }>(connection ? `${endpoint}/${connection.id}` : endpoint, {
        name: fields.get('name'), host: fields.get('host'), port: Number(fields.get('port')),
        username: fields.get('username'), method, ...authentication,
      }, connection ? 'PATCH' : 'POST');
      onSave(saved);
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setSaving(false); }
  }

  return <form onSubmit={save}>
      <label>Имя<input name="name" required maxLength={100} defaultValue={connection?.name} /></label>
      <div className="input-pair">
        <label>SSH-хост<input name="host" required maxLength={253} defaultValue={connection?.host} /></label>
        <label>Порт<input name="port" type="number" min={1} max={65535} defaultValue={connection?.port ?? 22} required /></label>
      </div>
      <label>Пользователь SSH<input name="username" maxLength={128} required defaultValue={connection?.username} /></label>
      <label>Способ входа<select value={method} onChange={(event) => {
        setMethod(event.target.value === 'password' ? 'password' : 'key');
        setError('');
      }}>
        <option value="key">Приватный ключ</option>
        <option value="password">Пароль</option>
      </select></label>
      {method === 'key' ? <>
        <label>Файл приватного ключа<input name="keyFile" type="file" required={!sameMethod} /></label>
        {sameMethod && <p className="job-field-note">Файл не выбран: останется сохранённый ключ.</p>}
        <details><summary>Ключ защищён паролем</summary>
          <label>Пароль к ключу<input name="passphrase" type="password" maxLength={512} autoComplete="off" /></label>
        </details>
      </> : <label>Пароль SSH<input name="password" type="password" required={!sameMethod} maxLength={512} autoComplete="off" placeholder={sameMethod ? 'Оставьте пустым, чтобы не менять' : undefined} /></label>}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions">
        <Button type="button" disabled={saving} onClick={close}>Отмена</Button>
        <Button variant="primary" disabled={saving}>{saving ? 'Сохраняем…' : 'Проверить и сохранить'}</Button>
      </div>
    </form>;
}

function RemoveSshDialog({ connection, onClose, onRemoved }: { connection: SshConnection; onClose: () => void; onRemoved: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Dialog title="Удалить SSH-подключение?" busy={busy} showClose={false} onClose={onClose}>
    <RemoveSshForm connection={connection} error={error} busy={busy} setError={setError} setBusy={setBusy} onRemoved={onRemoved} />
  </Dialog>;
}

function RemoveSshForm({ connection, error, busy, setError, setBusy, onRemoved }: {
  connection: SshConnection; error: string; busy: boolean; setError: (value: string) => void; setBusy: (value: boolean) => void; onRemoved: () => void;
}) {
  const close = useDialogClose();
  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`${endpoint}/${connection.id}`, undefined, 'DELETE');
      onRemoved();
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={remove}>
      <p><strong>{connection.name}</strong></p>
      <p>Действующее задание сохранит это подключение. Удаление пройдёт, когда такие задания будут удалены и текущий дамп, если он идёт, завершится.</p>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions">
        <Button type="button" autoFocus disabled={busy} onClick={close}>Отмена</Button>
        <Button variant="danger" disabled={busy}>{busy ? 'Удаляем…' : 'Удалить подключение'}</Button>
      </div>
    </form>;
}
