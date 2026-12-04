'use client';

import { createContext, useContext, useEffect, useId, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { Button } from './button';

const DialogClose = createContext<() => void>(() => {});

export function useDialogClose() {
  return useContext(DialogClose);
}

export function Dialog({ title, eyebrow, variant = 'modal', showClose = true, busy = false, onClose, children }: {
  title: string;
  eyebrow?: string;
  variant?: 'modal' | 'sheet';
  showClose?: boolean;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function close() { ref.current?.close(); }
  function cancel(event: SyntheticEvent<HTMLDialogElement, Event>) { if (busy) event.preventDefault(); }
  const closeButton = showClose ? <Button type="button" disabled={busy} onClick={close}>Закрыть</Button> : null;

  return <DialogClose.Provider value={close}>
    {variant === 'sheet'
      ? <dialog className="resource-dialog" ref={ref} aria-label={title} closedby="any" onClose={onClose} onCancel={cancel}>
        <header className="resource-dialog-bar"><strong>{title}</strong>{closeButton}</header>
        <div className="resource-dialog-content">{children}</div>
      </dialog>
      : <dialog ref={ref} aria-labelledby={titleId} closedby="any" onClose={onClose} onCancel={cancel}>
        <div className="dialog-header">
          <div>{eyebrow && <p className="step">{eyebrow}</p>}<h2 id={titleId}>{title}</h2></div>
          {closeButton}
        </div>
        {children}
      </dialog>}
  </DialogClose.Provider>;
}
