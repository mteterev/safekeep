'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { gib } from '@/features/nodes/format';
import { monitoringApi, type Settings, type ThresholdKind } from './api';
import { usePolling } from '@/shared/model/use-polling';
import { Button } from '@/shared/ui/button';


const size = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });

export function MonitoringThreshold({ kind, id }: { kind: ThresholdKind; id: string }) {
  const [settings, setSettings] = useState<Settings>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    monitoringApi.settings(kind, id).then((value) => { if (active) setSettings(value); }).catch((err) => { if (active) setError(errorText(err)); });
    return () => { active = false; };
  }, [kind, id]);

  usePolling(7000, async () => {
    const value = await monitoringApi.settings(kind, id);
    setSettings((current) => current && current.limitGiB === value.limitGiB ? { ...current, usage: value.usage, thresholdExceeded: value.thresholdExceeded, disk: value.disk } : current);
  }, [kind, id, settings?.limitGiB], { enabled: kind === 'panel' || !!settings?.limitGiB, immediate: false });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const limit = data.get('limitGiB');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setSettings(await monitoringApi.save(kind, id, { limitGiB: limit === '' ? null : Number(limit) }));
      setRevision((value) => value + 1);
      setNotice('Порог сохранён.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const usage = settings?.usage;
  const place = kind === 'storage' ? 'storage' : 'disk';
  const title = place === 'storage' ? 'Порог объёма архивов' : 'Порог свободного места';
  const hint = place === 'storage'
    ? 'Панель покажет предупреждение, когда архивы превысят порог объёма.'
    : 'Панель покажет предупреждение, когда свободное место опустится ниже порога.';
  const alert = kind === 'panel' ? 'На сервере панели мало свободного места.' : place === 'storage' ? 'Архивы превысили порог объёма.' : 'На ноде мало свободного места.';
  return <section className="monitoring-threshold">
    <h3>{title}</h3>
    <p>{hint}</p>
    <p className="job-field-note">Для уведомлений в Telegram настройте бота и привяжите личный чат в разделе <a href="/telegram">Telegram</a>.</p>
    {settings?.disk && <dl className="metrics">
      <div><dt>Свободно на диске</dt><dd className="mono">{gib(settings.disk.availableBytes)} из {gib(settings.disk.totalBytes)}</dd></div>
      <div><dt>Время измерения</dt><dd className="mono">{new Date(settings.disk.measuredAt).toLocaleString('ru')}</dd></div>
    </dl>}
    {settings?.disk === null && <p className="error" role="alert">Не удалось измерить свободное место.</p>}
    {settings?.thresholdExceeded && settings.limitGiB !== null && <p className="notice" role="alert">
      {alert} Порог {size.format(settings.limitGiB)} ГиБ.
    </p>}
    {error && <p className="error" role="alert">{error}</p>}
    {settings && <form className="schedule-form" key={revision} onSubmit={save}>
      <label>{place === 'storage' ? 'Максимум, ГиБ' : 'Минимум, ГиБ'}<input name="limitGiB" type="number" step="any" min="0.01" max="1000000" defaultValue={settings.limitGiB ?? ''} placeholder="Без порога" /></label>
      <Button disabled={busy}>Сохранить порог</Button>
    </form>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {usage && ('error' in usage ? <p className="error">Не удалось измерить объём. {usage.error}</p> : <p>
      Последнее измерение: {size.format(usage.bytes / 1024 ** 3)} ГиБ, {usage.objects.toLocaleString('ru')} объектов. {new Date(usage.measuredAt).toLocaleString('ru')}.
    </p>)}
  </section>;
}
