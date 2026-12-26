import { memo } from 'react';
import { PlatformIcon } from '../../../../../shared/icons/components/PlatformIcon';
import { platformName, spoken } from '../../../workspace/facts/model/fact-text';
import type { RowView } from '../../../workspace/facts/types/session-facts.types';
import { when, whenFull } from '../../../shared/state/model/session-text';
import { KindTag } from '../../space/components/KindTag';
import { Duration } from './Duration';

export const SessionRow = memo(function SessionRow({ row, live = false, selectedId, setSelectedId, checked, toggle }: { row: RowView; live?: boolean; selectedId: string; setSelectedId: (id: string) => void; checked?: boolean; toggle?: () => void }) {
  const identity = [spoken(row), when(row.createdAt) && `iniciada ${when(row.createdAt)}`].filter(Boolean).join(', ');
  return <article data-testid="session-card" className="session-item" data-state={row.state} data-kind={row.kind} aria-label={identity} aria-current={selectedId === row.id ? 'true' : undefined} data-checkable={toggle ? 'true' : undefined}>
    {toggle && <input type="checkbox" className="session-check" aria-label={`Selecionar ${identity}`} checked={checked} onChange={toggle} />}
    <button type="button" className="session-row" aria-pressed={selectedId === row.id} onClick={() => setSelectedId(row.id)}>
      <span className="session-project"><strong title={row.label}>{row.label}</strong><KindTag kind={row.kind} />{row.relation && <small data-testid="session-relation">{row.relation}</small>}</span>
      <span className="session-version" data-testid="session-row-version" title={row.version}>{row.version}</span>
      <span className="session-code" data-testid="session-row-code" title={row.code}>{row.code}</span>
      <span className="session-env" title={row.stage}>{row.stage}{row.variant && <small>{row.variant}</small>}</span>
      <span className="session-platform" title={row.device || platformName(row.platform)}><PlatformIcon platform={row.platform} />{row.device || platformName(row.platform)}</span>
      <span className="session-status" data-testid="session-status"><span className="badge" data-tone={row.status[1]} title={row.status[0]}>{row.status[0]}</span></span>
      <time dateTime={row.createdAt} title={whenFull(row.createdAt)}>{when(row.createdAt)}</time>
      <Duration row={row} live={live} />
    </button>
  </article>;
}, (before, after) => before.live === after.live && before.selectedId === after.selectedId && before.checked === after.checked && Boolean(before.toggle) === Boolean(after.toggle)
  && Object.entries(before.row).every(([key, value]) => key === 'status' ? after.row.status[0] === before.row.status[0] && after.row.status[1] === before.row.status[1] : value === after.row[key as keyof RowView]));
