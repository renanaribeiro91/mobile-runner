import type { RowActions } from '../types/plan-rows.types';
import { targetLabels } from '../constants/plan-rows.constants';

/** "Abrir configuração" and, when there is a guide for it, "Como configurar". */
export function ConfigureActions({ onConfigure, onHowTo }: Pick<RowActions, 'onConfigure' | 'onHowTo'>) {
  return <><button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>{onHowTo && <button type="button" className="link" onClick={onHowTo}>Como configurar</button>}</>;
}
