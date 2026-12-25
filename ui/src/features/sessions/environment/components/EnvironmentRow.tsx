import type { Platform } from '../model/environment-memory.types';
import type { Props } from '../model/environment-row.types';

const where: Record<Platform, string> = { web: 'no navegador', android: 'no Android', ios: 'no iPhone' };

/** One setting: its options, or why this platform does not have it. */
export function EnvironmentRow({ row, platform, environment: { available, busy, why }, applied, onPick }: Props) {
  const actions = row.type === 'actions';
  const controls = actions ? row.controls.filter(available) : row.controls;
  if (!row.controls.some(available)) return <div className="env-row" title={why(row.controls[0])}><span className="env-label">{row.label}</span><span className="hint" data-testid="env-unavailable">Não disponível {where[platform]}</span></div>;
  return <div className="env-row" data-wide={actions ? 'true' : undefined}>{!actions && <span className="env-label">{row.label}</span>}
    <fieldset className="env-seg"><legend className="sr-only">{row.label}</legend>{controls.map(control => <button key={control.id} type="button" className={row.danger ? 'danger env-action' : 'env-action'} aria-pressed={row.type === 'segments' ? applied === control.id : undefined}
      disabled={!available(control) || busy} title={why(control) ?? control.hint} onClick={() => onPick(control, row)}>{control.label}</button>)}</fieldset></div>;
}
