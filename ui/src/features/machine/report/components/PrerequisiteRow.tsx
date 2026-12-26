import { type ReactNode } from 'react';
import { CheckRow } from '../../../../shared/text/components/CheckRow';
import type { Prerequisite } from '../types/machine.types';
import { titleOf } from '../model/machine-report';
import { states } from '../constants/prerequisite-states.constants';

export function PrerequisiteRow({ item, action }: { item: Prerequisite; action: ReactNode }) {
  const { state, label } = item.optional ? { state: 'pending', label: 'Opcional' } : states[item.status] ?? { state: 'blocked', label: 'Falta' };
  return <CheckRow state={state} label={label} title={titleOf(item)} action={action}>
    {item.what && <span>{item.what}</span>}
    {item.status !== 'ok' && <><span>{item.message}</span>{!action && item.action && item.action !== item.message && <span>{item.action}</span>}</>}
  </CheckRow>;
}
