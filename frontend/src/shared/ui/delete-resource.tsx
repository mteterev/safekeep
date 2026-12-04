'use client';

import { useState, type FormEvent } from 'react';
import { errorText } from '../api/client';
import { deletionStatus, type DeletionMode } from '../model/deletion';
import { Button } from './button';
import { Dialog, useDialogClose } from './dialog';
import { ErrorMessage } from './error-message';

export { deletionStatus, type DeletionMode };

export function DeleteResource({ label, name, warning, mode, disabled, onDelete }: {
  label: string;
  name: string;
  warning: string;
  mode?: DeletionMode | null;
  disabled?: boolean;
  onDelete: (mode: DeletionMode) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<DeletionMode>('retention');
  const chooseMode = mode === null;

  if (mode === 'immediate') return <span role="status">{deletionStatus(mode)}</span>;
  return <>
    <Button variant="danger" disabled={disabled} onClick={() => { setError(''); setChoice('retention'); setOpen(true); }}>
      {mode === 'retention' ? 'Удалить сейчас…' : `${label}…`}
    </Button>
    {open && <Dialog title={`${label}?`} showClose={false} busy={busy} onClose={() => setOpen(false)}>
      <DeleteForm name={name} warning={warning} chooseMode={chooseMode} choice={choice} setChoice={setChoice} error={error} busy={busy}
        onSubmit={async () => {
          setBusy(true);
          setError('');
          try {
            await onDelete(chooseMode ? choice : 'immediate');
            return true;
          } catch (failure) {
            setError(errorText(failure));
            return false;
          } finally { setBusy(false); }
        }} />
    </Dialog>}
  </>;
}

function DeleteForm({ name, warning, chooseMode, choice, setChoice, error, busy, onSubmit }: {
  name: string;
  warning: string;
  chooseMode: boolean;
  choice: DeletionMode;
  setChoice: (mode: DeletionMode) => void;
  error: string;
  busy: boolean;
  onSubmit: () => Promise<boolean>;
}) {
  const close = useDialogClose();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSubmit()) close();
  }
  return <form onSubmit={submit}>
    <p><strong>{name}</strong></p>
    <p>{warning}</p>
    {chooseMode && <fieldset className="deletion-modes" disabled={busy}>
      <legend>Режим удаления</legend>
      <label className="checkbox"><input type="radio" name="deletion" checked={choice === 'retention'} onChange={() => setChoice('retention')} /> По срокам хранения</label>
      <p>Запись удалится после последней копии. Бессрочные копии будут ждать немедленной очистки.</p>
      <label className="checkbox"><input type="radio" name="deletion" checked={choice === 'immediate'} onChange={() => setChoice('immediate')} /> Удалить копии сейчас</label>
    </fieldset>}
    <ErrorMessage>{error}</ErrorMessage>
    <div className="actions">
      <Button type="button" autoFocus disabled={busy} onClick={close}>Отмена</Button>
      <Button type="submit" variant="danger" disabled={busy}>{busy ? 'Отправляем…' : chooseMode && choice === 'retention' ? 'Удалить по срокам хранения' : 'Подтвердить удаление'}</Button>
    </div>
  </form>;
}
