import type { ReactNode } from 'react';

export function ErrorMessage({ children }: { children: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}
