'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { usePolling } from '@/shared/model/use-polling';
import { telegramApi, type LinkCode, type Settings } from '@/features/telegram/api';

export function useTelegramSettings() {
  const [settings, setSettings] = useState<Settings>();
  const [code, setCode] = useState<LinkCode>();
  const [busy, setBusy] = useState(false);
  const [editToken, setEditToken] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { telegramApi.settings().then(setSettings).catch((failure) => setError(errorText(failure))); }, []);
  const watching = !!code || settings?.state === 'connecting' || settings?.state === 'error';
  usePolling(3000, async () => {
    const current = await telegramApi.settings();
    setSettings(current);
    if (code && (current.mode || Date.now() >= code.expiresAt)) setCode(undefined);
  }, [code, settings?.state], { enabled: watching, immediate: false });

  async function action(run: () => Promise<void>) {
    setError('');
    setNotice('');
    setBusy(true);
    try { await run(); } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  function saveToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const token = String(new FormData(form).get('token') ?? '').trim();
    void action(async () => {
      setSettings(await telegramApi.configure(token));
      form.reset();
      setCode(undefined);
      setEditToken(false);
      setNotice('Токен сохранён.');
    });
  }

  function saveMode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mode = new FormData(event.currentTarget).get('mode');
    void action(async () => {
      setSettings(await telegramApi.mode(mode === 'all' ? 'all' : 'warnings'));
      setNotice('Режим уведомлений сохранён.');
    });
  }

  function unlink() {
    void action(async () => { setSettings(await telegramApi.unlink()); setCode(undefined); setNotice('Telegram отвязан.'); });
  }

  function createLink() { void action(async () => { setCode(await telegramApi.link()); }); }

  return { settings, code, busy, editToken, setEditToken, error, notice, saveToken, saveMode, unlink, createLink };
}
