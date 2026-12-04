'use client';

import type { ReactNode } from 'react';
import { Button } from './button';

export type ResourceTone = 'good' | 'bad' | 'idle';

export function ResourceList({ children }: { children: ReactNode }) {
  return <div className="resource-list">{children}</div>;
}

export function ResourceCard({ title, status, tone = 'idle', subtitle, facts, alerts = [], pressed, onOpen }: {
  title: string;
  status: string;
  tone?: ResourceTone;
  subtitle: string;
  facts: { label: string; value: string }[];
  alerts?: string[];
  pressed: boolean;
  onOpen: () => void;
}) {
  return <Button className="resource-card" aria-pressed={pressed} onClick={onOpen}>
    <span className="resource-card-title"><strong>{title}</strong><span className="resource-chip" data-tone={tone}>{status}</span></span>
    <span className="resource-card-subtitle">{subtitle}</span>
    {facts.length > 0 && <span className="resource-card-facts">
      {facts.map((fact) => <span className="resource-fact" key={fact.label}><span>{fact.label}</span><b>{fact.value}</b></span>)}
    </span>}
    {alerts.length > 0 && <span className="resource-card-alerts">{alerts.join(' · ')}</span>}
  </Button>;
}
