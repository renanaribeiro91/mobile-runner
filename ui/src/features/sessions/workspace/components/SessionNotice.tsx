import type { ReactNode } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import type { NoticeTone } from '../model/session-notice.types';

const icons = { info: Info, warn: TriangleAlert, danger: CircleAlert };

/** The one shape of every message on the Session screen: what happened, what still works, and what to do. */
export function SessionNotice({ tone, title, children, action, testId, alert = false }: { tone: NoticeTone; title?: string; children?: ReactNode; action?: ReactNode; testId?: string; alert?: boolean }) {
  const Icon = icons[tone];
  return <div className="session-notice" data-tone={tone} data-testid={testId} role={alert ? 'alert' : 'status'}>
    <Icon size={16} aria-hidden="true" />
    <div className="session-notice-body">{title && <strong>{title}</strong>}{children && <span>{children}</span>}</div>
    {action}
  </div>;
}
