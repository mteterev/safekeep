'use client';

import { useRef, useState, type ReactNode } from 'react';
import { errorText } from '@/shared/api/client';
import { ErrorMessage as Issue } from '@/shared/ui/error-message';
import { backupsApi } from '@/features/backups/api';
import { requestKey, when } from '@/features/backups/model/format';
import type { Copy, Run } from '@/features/backups/types';
import { Button } from '@/shared/ui/button';

const copiesStatus: Record<string, string> = { pending: 'Ожидает выгрузки', uploading: 'Выгружается', failed: 'Ошибка выгрузки', uploaded: 'Доступна', expired: 'Удалена', cancelled: 'Выгрузка отменена' };

function CopyFacts({ rows, attempts, timezone }: {
  rows: { label: string; value: string }[];
  attempts?: Copy['attempts'];
  timezone: string;
}) {
  if (!rows.length && !attempts?.length) return null;
  return <div className="run-facts">
    {rows.length > 0 && <dl>
      {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd><code>{row.value}</code></dd></div>)}
    </dl>}
    {!!attempts?.length && <>
      <h4>Попытки</h4>
      <ul>{attempts.map((attempt) => <li key={attempt.number}>{when(attempt.startedAt, timezone)} · {attempt.error ?? (attempt.finishedAt ? 'Успешно' : 'В процессе')}</li>)}</ul>
    </>}
  </div>;
}

function CopyRow({ name, status, state, actions, facts, children }: {
  name: string; status: string; state: string; actions?: ReactNode; facts?: ReactNode; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const label = <>
    {facts && <span className="run-chevron" aria-hidden="true" />}
    <strong>{name}</strong>
    <span className="run-copy-status" data-status={state}>{status}</span>
  </>;
  return <li className="run-copy">
    <div className="run-copy-main">
      {facts ? <button type="button" className="run-copy-label" aria-expanded={open} aria-label={open ? `Скрыть сведения: ${name}` : `Сведения: ${name}`} onClick={() => setOpen((value) => !value)}>{label}</button>
        : <div className="run-copy-label">{label}</div>}
      {actions && <div className="run-copy-actions" role="group" aria-label={name}>{actions}</div>}
    </div>
    {children}
    {open && facts}
  </li>;
}

export function RunCopies({ run, jobId, timezone, localLocation, allowRetry }: { run: Run; jobId: string; timezone: string; localLocation: string; allowRetry: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const retryKeys = useRef(new Map<string, string>());
  const [submitted, setSubmitted] = useState<{ storageId: string; attempt: number } | null>(null);
  const copies = run.result?.copies ?? [];
  const local = run.result?.local;
  const panel = run.result?.panel;

  async function retry(storageId: string, attempt: number) {
    const key = retryKeys.current.get(storageId) ?? requestKey();
    retryKeys.current.set(storageId, key);
    setBusy(true);
    setError('');
    try {
      await backupsApi.retry(jobId, run.id, key, storageId);
      retryKeys.current.delete(storageId);
      setSubmitted({ storageId, attempt });
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function download(storageId: string, file: string) {
    setBusy(true);
    setError('');
    try {
      const { url } = await backupsApi.download(jobId, run.id, storageId, file);
      window.location.assign(url);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const archive = run.result?.archive;
  if (!archive) return null;
  const archiveName = archive.downloadName ?? archive.file;
  const manifestName = archive.manifestName ?? 'manifest.json';
  return <>
    {archive.warnings?.map((warning) => <Issue key={warning}>{warning}</Issue>)}
    {(local || panel || copies.length > 0) && <ul className="run-copies" aria-label="Копии архива">
      {local && <CopyRow name={localLocation} state={local.status} status={copiesStatus[local.status] ?? local.status}
        facts={<CopyFacts timezone={timezone} rows={[{ label: 'Каталог', value: `${run.id}/${archive.file}` }, { label: 'SHA-256', value: archive.sha256 }]} />}
        actions={local.available && <>
          <a className="button-link" href={backupsApi.localDownload(jobId, run.id, archive.file)} download={archiveName} aria-label={`Скачать архив: ${localLocation}`}>Скачать архив</a>
          <a className="button-link" href={backupsApi.localDownload(jobId, run.id, 'manifest.json')} download={manifestName} aria-label={`Скачать манифест: ${localLocation}`}>Манифест</a>
        </>}>
        <Issue>{local.error}</Issue>
      </CopyRow>}
      {panel && <CopyRow name="Сервер панели" state={panel.status} status={panel.available ? 'Доступна' : copiesStatus[panel.status] ?? panel.status}
        facts={<CopyFacts timezone={timezone} attempts={panel.attempts} rows={[{ label: 'Каталог', value: `${run.id}/${archive.file}` }]} />}
        actions={panel.available ? <>
          <a className="button-link" href={backupsApi.localDownload(jobId, run.id, archive.file, true)} download={archiveName} aria-label="Скачать архив с панели">Скачать архив</a>
          <a className="button-link" href={backupsApi.localDownload(jobId, run.id, 'manifest.json', true)} download={manifestName} aria-label="Скачать манифест с панели">Манифест</a>
        </> : allowRetry && local?.available && panel.status === 'failed' && <Button
          disabled={busy || (submitted?.storageId === 'panel' && submitted.attempt === panel.attempt)}
          onClick={() => retry('panel', panel.attempt)}>Повторить копирование</Button>}>
        <Issue>{panel.error}</Issue>
      </CopyRow>}
      {copies.map((copy) => <CopyRow key={copy.id} name={copy.name} state={copy.status} status={copiesStatus[copy.status] ?? copy.status}
        facts={(copy.key || copy.attempts.length > 0) ? <CopyFacts timezone={timezone} attempts={copy.attempts} rows={copy.key ? [{ label: 'Ключ', value: copy.key }] : []} /> : undefined}
        actions={copy.status === 'uploaded' ? <>
          <Button disabled={busy} onClick={() => download(copy.id, archive.file)} aria-label={`Скачать архив из ${copy.name}`}>Скачать архив</Button>
          <Button disabled={busy} onClick={() => download(copy.id, 'manifest.json')} aria-label={`Скачать манифест из ${copy.name}`}>Манифест</Button>
        </> : allowRetry && local?.available && copy.canRetry && <Button
          disabled={busy || (submitted?.storageId === copy.id && submitted.attempt === copy.attempts.length)}
          onClick={() => retry(copy.id, copy.attempts.length)}>Повторить выгрузку</Button>}>
        <Issue>{copy.error}</Issue>
        {copy.retentionError && <Issue>Ошибка очистки · {copy.retentionError}</Issue>}
      </CopyRow>)}
    </ul>}
    <Issue>{error}</Issue>
  </>;
}
