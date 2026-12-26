import { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { ENVIRONMENT_FIELDS, ENVIRONMENT_PANEL, type Control, type Row } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';
import { ConfirmDialog } from '../../../../../shared/choice/components/confirm';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { ViewportBar } from '../../../viewport/bar/components/ViewportBar';
import { EnvironmentRow } from './EnvironmentRow';
import { lastApplied } from '../model/environment-memory';
import type { Platform } from '../types/environment-memory.types';
import { PermissionField } from '../../forms/components/PermissionField';
import { PlaceForm } from '../../forms/components/PlaceForm';
import { useEnvironment } from '../hooks/use-environment';

const warningOf = (control: Control | null) => control?.ops[0].kind === 'permissions' ? 'Todas as permissões do app voltam ao estado de fábrica.'
  : control?.ops[0].op === 'uninstall' ? 'Isto remove o app deste aparelho, com os dados dele, e não dá para desfazer.'
    : 'Isto apaga dados do app neste aparelho e não dá para desfazer.';

/** The device's own state as a settings pane, like Xcode's Environment Overrides and Android Studio's Extended Controls: one row per setting, only what the session's platform really does (the rest says why). */
export function EnvironmentPanel({ sessionId, platform, screenOf }: { sessionId: string; platform: Platform; screenOf?: string }) {
  const environment = useEnvironment(sessionId);
  const { changes, problem, done, load, run, available, limits, firstReason } = environment;
  const [asking, setAsking] = useState<Control | null>(null);
  const [applied, setApplied] = useState(() => lastApplied.get(sessionId) ?? {});
  async function pick(control: Control, row: Row) {
    if (control.ask) { setAsking(control); return; }
    if (row.type !== 'segments') { void run(control); return; }
    if (!await run(control, { said: `${row.label}: ${control.label}` })) return;
    const next = { ...lastApplied.get(sessionId), [row.id]: control.id };
    lastApplied.set(sessionId, next); setApplied(next);
  }
  const visible = (row: Row) => row.controls.some(available);
  // A group with nothing the platform does is not shown: the panel lists only what exists.
  const groups = ENVIRONMENT_PANEL.map(group => ({ ...group, grant: group.id === 'app' && available(ENVIRONMENT_FIELDS.grant), place: group.id === 'localizacao' && available(ENVIRONMENT_FIELDS.place) }))
    .filter(group => group.grant || group.place || group.rows.some(visible));
  const again = (text: string) => <button type="button" className="env-action" onClick={() => void load()}><RotateCw size={iconSize.md} aria-hidden="true" />{text}</button>;
  return <div className="env-panel" data-testid="environment-panel">
    {problem && <p role="alert" className="hint env-state">{problem}{again('Tentar de novo')}</p>}
    {changes === null && !problem && <p className="hint env-state" role="status">Lendo o que este aparelho aceita…</p>}
    {changes && !groups.length && !problem && <p className="hint env-state" role="status">{firstReason ?? 'Este aparelho não aceita mudanças agora.'} {again('Ler de novo')}</p>}
    {screenOf && <section className="env-group" aria-label="Tela"><h3>Tela</h3><div className="env-row" data-wide="true"><ViewportBar sessionId={sessionId} project={screenOf} /></div></section>}
    {groups.map(group => <section key={group.id} className="env-group" aria-label={group.title} data-danger={group.id === 'dados-do-app' ? 'true' : undefined}>
      <h3>{group.title}</h3>
      {group.rows.filter(row => row.type === 'segments' || visible(row)).map(row => <EnvironmentRow key={row.id} row={row} platform={platform} environment={environment} applied={applied[row.id]} onPick={(control, picked) => { void pick(control, picked); }} />)}
      {group.place && <PlaceForm sessionId={sessionId} environment={environment} />}
      {group.grant && <PermissionField platform={platform} environment={environment} onReset={() => setAsking(ENVIRONMENT_FIELDS.reset)} />}
    </section>)}
    {limits.length > 0 && <p className="hint env-limits">{limits.join(' ')}</p>}
    {done && <p className="hint env-done" role="status">{done}</p>}
    <ConfirmDialog open={asking !== null} title={`${asking?.label}?`} confirmLabel={asking?.label ?? 'Confirmar'} onCancel={() => setAsking(null)} onConfirm={() => { const control = asking; setAsking(null); if (control) void run(control); }}>
      <p>{warningOf(asking)}</p>
    </ConfirmDialog>
  </div>;
}
