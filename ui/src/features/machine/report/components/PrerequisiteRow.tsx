import { type ReactNode } from 'react';
import { CheckRow } from '../../../../shared/text/components/CheckRow';
import type { Prerequisite, ToolUpdate } from '../types/machine.types';
import { ProjectsNote } from './ProjectsNote';
import { titleOf } from '../model/machine-report';
import { states } from '../constants/prerequisite-states.constants';

export function PrerequisiteRow({ item, action, update }: { item: Prerequisite; action: ReactNode; update?: ToolUpdate }) {
  const { state, label } = item.optional ? { state: 'pending', label: 'Opcional' } : states[item.status] ?? { state: 'blocked', label: 'Falta' };
  return <CheckRow state={state} label={label} title={titleOf(item)} action={action}>
    {item.what && <span>{item.what}</span>}
    {update && <span>Versão {update.current} · <strong>nova versão {update.latest}</strong> (opcional){update.note && `. ${update.note}`}</span>}
    {item.status !== 'ok' && <><span>{item.message}</span>{!action && item.action && item.action !== item.message && <span>{item.action}</span>}</>}
    {item.projects && <ProjectsNote note={item.projects} />}
  </CheckRow>;
}
