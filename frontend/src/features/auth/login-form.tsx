'use client';

import { useState, type FormEvent } from 'react';
import { ApiFailure, errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { Brand } from '@/shared/ui/brand';
import { authApi, type User } from './api';
import { Button } from '@/shared/ui/button';

export function LoginForm({ onLogin, setup, onSetupClosed }: { onLogin: (user: User) => void; setup: boolean; onSetupClosed: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = textField(form, 'login');
    const password = textField(form, 'password');
    setError('');
    setBusy(true);
    try {
      if (setup) {
        const confirmPassword = textField(form, 'confirmPassword');
        if (password !== confirmPassword) { setError('Пароли не совпадают'); return; }
        onLogin((await authApi.setup({ login, password, confirmPassword })).user);
      } else {
        await authApi.signIn({ login, password });
        onLogin((await authApi.session()).user);
      }
    }
    catch (failure) {
      if (setup && failure instanceof ApiFailure && failure.status === 409) onSetupClosed();
      setError(errorText(failure));
    }
    finally { setBusy(false); }
  }
  return <main className="login-screen"><section className="login-panel" aria-labelledby="login-title">
    <Brand /><h1 id="login-title">{setup ? 'Создать первого администратора' : 'Вход в панель'}</h1>
    <form key={String(setup)} onSubmit={submit}>
      <label>Логин<input name="login" autoComplete="username" required minLength={setup ? 3 : undefined} maxLength={100} /></label>
      <label>Пароль<input name="password" type="password" autoComplete={setup ? 'new-password' : 'current-password'} required
        minLength={setup ? 12 : undefined} maxLength={256} /></label>
      {setup && <label>Повторите пароль<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={256} /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <Button variant="primary" disabled={busy}>{setup ? 'Создать администратора' : 'Войти'}</Button>
    </form>
  </section></main>;
}
