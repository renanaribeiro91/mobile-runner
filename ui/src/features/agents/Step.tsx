import type { ReactNode } from 'react';

/** One numbered step of the Agents tab, a card like the other tabs': title, badge and action sit in fixed columns, so a state change never moves them. */
export function Step({ name, marker, tone, optional = false, description, badge, action, alert, children }: { name: string; marker: string; tone?: 'ok' | 'warn'; optional?: boolean; description: string; badge?: ReactNode; action?: ReactNode; alert?: ReactNode; children?: ReactNode }) {
  return <section className="agent-step" aria-label={name}>
    <div className="row agent-row agent-head">
      <div className="row-main">
        <div className="agent-title"><span className="agent-num" data-tone={tone} aria-hidden="true">{marker}</span><h2>{name}{optional && <> <small>opcional</small></>}</h2></div>
        <p className="hint">{description}</p>
      </div>
      <div className="agent-badge">{badge}</div>
      <div className="agent-action">{action}</div>
    </div>
    {alert}
    {children && <div className="block">{children}</div>}
  </section>;
}
