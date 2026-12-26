import { Settings } from 'lucide-react';
import type { RowFix } from '../../project/types/project-requirements.types';
import { targetLabels } from '../constants/plan-rows.constants';
import type { RowActions } from '../types/plan-rows.types';
import { ConfigureActions } from './ConfigureActions';

/** The button that solves a line of the verification from this screen. */
export function RowFixButton({ fix, stage, actions: { onConfigure, onOpenSettings, onHowTo, onVerifyAgain } }: { fix: RowFix; stage: string; actions: RowActions }) {
  if (fix === 'verify') return <button type="button" onClick={onVerifyAgain}>Verificar de novo</button>;
  if (fix === 'configure') return <ConfigureActions onConfigure={onConfigure} onHowTo={onHowTo} />;
  if (fix === 'settings') return <button type="button" onClick={onOpenSettings}><Settings size={16} aria-hidden="true" />Abrir Ajustes</button>;
  if (fix === 'values') return <button type="button" onClick={() => onConfigure({ tab: 'values', stage })}>{targetLabels.values}</button>;
  return <button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>;
}
