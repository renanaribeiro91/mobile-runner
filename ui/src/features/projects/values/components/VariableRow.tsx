import { useEffect, useRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { BusyText } from '../../../../shared/feedback/components/BusyText';
import type { Variable } from '../../configuration/types/contract-model.types';
import { useVariableValue } from '../hooks/use-variable-value';

/** `filled` is null when the vault could not be read: the row then says so instead of claiming it is empty. */
export function VariableRow({ variable, scope, filled, open, onSaved }: { variable: Variable; scope: string; filled: boolean | null; open: boolean; onSaved: () => void }) {
  const { value, shown, failure, busy, changed, change, toggle, save } = useVariableValue({ scope, key: variable.name, filled, onSaved });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { input.current?.scrollIntoView({ block: 'center' }); input.current?.focus(); } }, [open]);
  return <li className="variable-row">
    <code>{variable.name}</code>
    <span className="state" data-state={filled === null ? 'warn' : filled ? 'ok' : variable.optional ? 'warn' : 'blocked'}>{filled === null ? 'Não foi possível ler' : filled ? 'Preenchida' : variable.optional ? 'Vazia, opcional' : 'Vazia'}</span>
    <span className="inline secret-input">
      <input ref={input} type={shown ? 'text' : 'password'} aria-label={`Valor de ${variable.name}`} placeholder={filled ? '••••••••' : 'Valor'} value={value} autoComplete="off" spellCheck={false} onChange={event => change(event.target.value)} />
      <button type="button" className="ghost" aria-label={shown ? `Ocultar valor de ${variable.name}` : `Mostrar valor de ${variable.name}`} aria-pressed={shown} onClick={() => { void toggle(); }}>
        {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>
      <button type="button" className="primary" disabled={busy || !changed} aria-busy={busy} aria-label={`Salvar ${variable.name}`} onClick={() => { void save(); }}><BusyText busy={busy} idle="Salvar" working="Salvando…" /></button>
    </span>
    {failure && <span role="alert" className="row-alert">{failure}</span>}
  </li>;
}
