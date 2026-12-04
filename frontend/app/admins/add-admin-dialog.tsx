'use client';

import { useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { adminsApi, type Admin } from '@/features/admins/api';
import { Button } from '@/shared/ui/button';
import { Dialog, useDialogClose } from '@/shared/ui/dialog';

export function AddAdminDialog({ close, added }: { close: () => void; added: (admin: Admin) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Dialog title="Новый администратор" busy={busy} onClose={close}>
    <AddAdminForm error={error} busy={busy} setError={setError} setBusy={setBusy} added={added} />
  </Dialog>;
}

function AddAdminForm({ error, busy, setError, setBusy, added }: {
  error: string; busy: boolean; setError: (value: string) => void; setBusy: (value: boolean) => void; added: (admin: Admin) => void;
}) {
  const close = useDialogClose();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = textField(form, 'password');
    if (password !== textField(form, 'confirmation')) { setError('Пароли не совпадают'); return; }
    setError('');
    setBusy(true);
    try {
      const { admin } = await adminsApi.create({ login: textField(form, 'login'), password });
      added(admin);
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <label>Логин<input name="login" autoComplete="off" required minLength={3} maxLength={100} /></label>
    <label>Пароль<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} aria-describedby="password-hint" /></label>
    <p className="field-note" id="password-hint">Минимум 12 символов</p>
    <label>Повторите пароль<input name="confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={256} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <Button variant="primary" disabled={busy}>Создать администратора</Button>
  </form>;
}
