'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { errorText, sessionEnded } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { authApi, type User } from '@/features/auth/api';
import { Button } from '@/shared/ui/button';
import { Dialog, useDialogClose } from '@/shared/ui/dialog';
import { AddAdminDialog } from './add-admin-dialog';
import { adminsApi, type Admin } from '@/features/admins/api';

export default function AdminsPage() {
  const [admins, setAdmins] = useState<Admin[] | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [adding, setAdding] = useState(false);
  const [passwordFor, setPasswordFor] = useState<Admin | null>(null);
  const [removing, setRemoving] = useState<Admin | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    adminsApi.list().then((data) => setAdmins(data.admins)).catch((failure) => setError(errorText(failure)));
    authApi.session().then((data) => setUser(data.user)).catch(() => {});
  }, []);

  return <main className="workspace">
    <div className="heading"><div><h1>Администраторы</h1><p>Учётные записи с полным доступом к панели.</p></div>
      <Button variant="primary" onClick={() => { setNotice(''); setAdding(true); }} disabled={!admins}>Добавить администратора</Button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {admins ? <section className="account-list" aria-label="Список администраторов">
      <ul>{admins.map((admin) => <li key={admin.id}>
        <span className="account-name">{admin.login}{user?.id === admin.id && <span className="status"> · текущий вход</span>}</span>
        <span className="actions">
          <Button type="button" onClick={() => { setNotice(''); setPasswordFor(admin); }}>Сменить пароль</Button>
          {admins.length > 1 && <Button type="button" variant="danger" onClick={() => { setNotice(''); setRemoving(admin); }}>Удалить</Button>}
        </span>
      </li>)}</ul>
    </section> : !error && <p className="empty" role="status">Загружаем учётные записи…</p>}
    {adding && <AddAdminDialog close={() => setAdding(false)} added={(admin) => {
      setNotice(`Администратор «${admin.login}» добавлен.`);
      setAdmins((previous) => [...previous ?? [], admin].sort((a, b) => a.login.localeCompare(b.login, 'ru')));
    }} />}
    {passwordFor && <PasswordDialog admin={passwordFor} close={() => setPasswordFor(null)} saved={() => {
      setNotice(`Пароль администратора «${passwordFor.login}» изменён.`);
    }} />}
    {removing && <RemoveAdminDialog admin={removing} self={user?.id === removing.id} close={() => setRemoving(null)} removed={() => {
      if (user?.id === removing.id) window.dispatchEvent(new Event(sessionEnded));
      else {
        setNotice(`Администратор «${removing.login}» удалён.`);
        setAdmins((previous) => previous?.filter((item) => item.id !== removing.id) ?? null);
      }
    }} />}
  </main>;
}

function PasswordDialog({ admin, close, saved }: { admin: Admin; close: () => void; saved: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Dialog title="Новый пароль" busy={busy} onClose={close}>
    <PasswordForm admin={admin} error={error} busy={busy} setError={setError} setBusy={setBusy} saved={saved} />
  </Dialog>;
}

function PasswordForm({ admin, error, busy, setError, setBusy, saved }: {
  admin: Admin; error: string; busy: boolean; setError: (value: string) => void; setBusy: (value: boolean) => void; saved: () => void;
}) {
  const close = useDialogClose();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = textField(form, 'password');
    const confirmPassword = textField(form, 'confirmPassword');
    if (password !== confirmPassword) { setError('Пароли не совпадают'); return; }
    setError('');
    setBusy(true);
    try {
      await adminsApi.password(admin.id, { password, confirmPassword });
      saved();
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <p>{admin.login}</p>
    <label>Пароль<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} aria-describedby="password-hint" /></label>
    <p className="field-note" id="password-hint">Минимум 12 символов. Другие сессии этой учётной записи будут закрыты.</p>
    <label>Повторите пароль<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={256} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <Button variant="primary" disabled={busy}>Сохранить пароль</Button>
  </form>;
}

function RemoveAdminDialog({ admin, self, close, removed }: { admin: Admin; self: boolean; close: () => void; removed: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Dialog title="Удалить администратора?" busy={busy} showClose={false} onClose={close}>
    <RemoveAdminForm admin={admin} self={self} error={error} busy={busy} setError={setError} setBusy={setBusy} removed={removed} />
  </Dialog>;
}

function RemoveAdminForm({ admin, self, error, busy, setError, setBusy, removed }: {
  admin: Admin; self: boolean; error: string; busy: boolean; setError: (value: string) => void; setBusy: (value: boolean) => void; removed: () => void;
}) {
  const close = useDialogClose();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await adminsApi.remove(admin.id);
      removed();
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <p><strong>{admin.login}</strong></p>
    <p>{self ? 'Это текущий вход. Сессия закроется сразу после удаления.' : 'Сессии этой учётной записи закроются. Привязка Telegram тоже удалится.'}</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions">
      <Button type="button" autoFocus disabled={busy} onClick={close}>Отмена</Button>
      <Button variant="danger" disabled={busy}>{busy ? 'Удаляем…' : 'Удалить администратора'}</Button>
    </div>
  </form>;
}
