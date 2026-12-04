'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { Button } from '@/shared/ui/button';
import { CommandSnippet } from '@/shared/ui/command-snippet';
import { Dialog, useDialogClose } from '@/shared/ui/dialog';
import { ErrorMessage } from '@/shared/ui/error-message';
import { nodesApi } from './api';
import type { Check, Install, Node } from './types';

export function NodeSetupDialog({ existing, onClose, onCreated, onChecked, completeLabel = 'Открыть ноду' }: {
  existing: string | null; onClose: () => void; onCreated: (node: Node) => void; onChecked: (result: Check) => void; completeLabel?: string;
}) {
  const [step, setStep] = useState(existing ? 2 : 1);
  const [id, setId] = useState(existing);
  const [install, setInstall] = useState<Install | null>(null);
  const [result, setResult] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (existing) nodesApi.install(existing).then(setInstall).catch((failure) => setError(errorText(failure)));
  }, [existing]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      let current = id;
      if (!current) {
        const { node } = await nodesApi.create({
          name: textField(data, 'name'), host: textField(data, 'host'), port: Number(data.get('port')),
          scheme: textField(data, 'scheme') === 'https' ? 'https' : 'http', secret: textField(data, 'secret'),
        });
        current = node.id;
        setId(current);
        onCreated(node);
      }
      setInstall(await nodesApi.install(current));
      setStep(2);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function check() {
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const tested = await nodesApi.check(id!);
      setResult(tested);
      onChecked(tested);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <Dialog title="Добавить ноду" eyebrow={`Шаг ${step} из 3`} onClose={onClose}>
    {step === 1 && <form onSubmit={create}>
      <label>Имя<input name="name" required maxLength={100} placeholder="Сервер резервного копирования" /></label>
      <div className="form-row"><label>IP или домен<input name="host" required placeholder="backup.example.org" spellCheck={false} /></label>
        <label>Порт<input name="port" type="number" required min={1} max={65535} defaultValue={8788} /></label></div>
      <label>Протокол<select name="scheme"><option value="http">HTTP в закрытой сети</option><option value="https">HTTPS через обратный прокси</option></select></label>
      <label>Секрет ноды<input name="secret" type="password" autoComplete="new-password" minLength={24} maxLength={256} placeholder="Оставьте пустым для генерации" /></label>
      <Button variant="primary" disabled={busy}>Получить Docker Compose</Button>
    </form>}
    {step === 2 && install && <section>
      {install.image === 'safekeep-node:local' && <CommandSnippet label="Собрать образ ноды из корня репозитория" content="docker build --build-context engine=./packages/engine -t safekeep-node:local ./node" />}
      {install.requiresTlsProxy && <p>Направьте HTTPS на порт 8788 ноды и включите WebSocket Upgrade для <code>/v1/commands</code>.</p>}
      <CommandSnippet label="Подготовить каталог" content={install.prepare} />
      <CommandSnippet label="docker-compose.yaml" content={install.compose} preview={install.composePreview} />
      <CommandSnippet label="Запустить ноду" content={install.start} />
      <Button variant="primary" onClick={() => setStep(3)}>Перейти к проверке</Button>
    </section>}
    {step === 3 && <section>
      <p>Панель проверит секрет, версию API и доступ к Docker.</p>
      {busy && <p role="status">Проверяем подключение…</p>}
      {result && <><p role="status">Нода подключена</p><ErrorMessage>{result.inventoryError}</ErrorMessage></>}
      <div className="actions">
        <Button onClick={() => { setError(''); setStep(2); }}>Команды установки</Button>
        <Button variant="primary" onClick={check} disabled={busy}>Проверить подключение</Button>
        {result && <FinishButton label={completeLabel} />}
      </div>
    </section>}
    <ErrorMessage>{error}</ErrorMessage>
  </Dialog>;
}

function FinishButton({ label }: { label: string }) {
  const close = useDialogClose();
  return <Button variant="primary" onClick={close}>{label}</Button>;
}
