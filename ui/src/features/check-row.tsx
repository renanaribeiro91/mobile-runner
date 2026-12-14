import type { ReactNode } from 'react';

const tones: Record<string, string> = { ok: 'ok', warn: 'warn' };

export function CheckRow({ state, label, title, action, children }: { state?: string; label: string; title: string; action?: ReactNode; children?: ReactNode }) {
  const tone = state === 'pending' || !state ? undefined : tones[state] ?? 'blocked';
  return <li data-status={state}>
    <span className="state" data-state={tone}>{label}</span>
    <div className="check-body"><strong>{title}</strong>{children}</div>
    {action && <span className="check-action">{action}</span>}
  </li>;
}
