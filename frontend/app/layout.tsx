import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PanelShell } from '@/layout/panel-shell';
import '@/shared/styles/globals.css';

export const metadata: Metadata = { title: 'Safekeep' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="ru"><body><PanelShell>{children}</PanelShell></body></html>;
}
