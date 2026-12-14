import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { ENVIRONMENT_FIELDS, ENVIRONMENT_PANEL, ENVIRONMENT_PERMISSIONS, type Control, type Row } from '../../../../src/domain/environment-panel.mjs';
import { iconSize } from '../icons';
import { errorOf, messageFor } from '../../runner-error';
import { ConfirmDialog } from '../confirm';
import { ViewportBar } from './ViewportBar';

type Changes = Record<string, { via: string | null; reason?: string; degraded?: boolean }>;
type Platform = 'web' | 'android' | 'ios';
/** The device is asked what it accepts for at most this long: the panel never waits in silence. */
const READ_DEADLINE_MS = 8000;
/** What each session's device last said it accepts: coming back to the tab shows it at once and reads again behind it. */
const lastRead = new Map<string, Changes>();
/** The place the person last applied in each session: the fields start there. */
const lastPlace = new Map<string, { latitude: string; longitude: string }>();
/** Forgets what was kept for a session that no longer exists. */
/** The option the person last applied in each row, per session: coming back to the tab shows which one is on. */
const lastApplied = new Map<string, Record<string, string>>();
export function forgetEnvironment(sessionId: string) { lastRead.delete(sessionId); lastPlace.delete(sessionId); lastApplied.delete(sessionId); }
const warningOf = (control: Control | null) => control?.ops[0].kind === 'permissions' ? 'Todas as permissões do app voltam ao estado de fábrica.'
  : control?.ops[0].op === 'uninstall' ? 'Isto remove o app deste aparelho, com os dados dele, e não dá para desfazer.'
    : 'Isto apaga dados do app neste aparelho e não dá para desfazer.';
const where: Record<Platform, string> = { web: 'no navegador', android: 'no Android', ios: 'no iPhone' };
/** A pasted "lat, long" pair (as maps copy it) fills both fields. */
function pastedPlace(text: string) {
  const [latitude, longitude, ...rest] = text.split(',').map(part => part.trim());
  return rest.length === 0 && longitude !== undefined && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && latitude !== '' && longitude !== '' ? { latitude, longitude } : null;
}
const keyOf = ({ kind, op }: { kind: string; op: string }) => `${kind}.${op}`;

/** The device's own state as a settings pane, like Xcode's Environment Overrides and Android Studio's Extended Controls: one row per setting, only what the session's platform really does (the rest says why). */
export function EnvironmentPanel({ sessionId, platform, screenOf }: { sessionId: string; platform: Platform; screenOf?: string }) {
  const [changes, setChanges] = useState<Changes | null>(() => lastRead.get(sessionId) ?? null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [asking, setAsking] = useState<Control | null>(null);
  const [applied, setApplied] = useState(() => lastApplied.get(sessionId) ?? {});
  const [place, setPlace] = useState(() => lastPlace.get(sessionId) ?? { latitude: '', longitude: '' });
  const permissions = ENVIRONMENT_PERMISSIONS[platform];
  const [permission, setPermission] = useState(permissions[0]?.[0] ?? '');

  const [placeHint, setPlaceHint] = useState('');
  // The fields start where the device is when it can say (never a made-up place); otherwise they start empty with the reason.
  useEffect(() => {
    if (lastPlace.has(sessionId)) return;
    let live = true;
    window.runner.invoke('device.location', { sessionId }).then(value => {
      if (!live) return;
      const found = value as { latitude?: number; longitude?: number; reason?: string };
      if (typeof found.latitude === 'number' && typeof found.longitude === 'number') setPlace(current => current.latitude || current.longitude ? current : { latitude: String(found.latitude), longitude: String(found.longitude) });
      else setPlaceHint(found.reason ?? '');
    }, () => {});
    return () => { live = false; };
  }, [sessionId]);
  const reads = useRef(0);
  const load = useCallback(() => {
    const mine = ++reads.current;
    setProblem('');
    if (!lastRead.has(sessionId)) setChanges(null);
    let late: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => { late = setTimeout(() => reject(new Error('DEADLINE')), READ_DEADLINE_MS); });
    return Promise.race([window.runner.invoke('device.capabilities', { sessionId, open: true }), deadline]).then(
      value => { if (mine !== reads.current) return; const read = (value as { operations?: Changes }).operations ?? {}; lastRead.set(sessionId, read); setChanges(read); },
      failure => { if (mine !== reads.current) return; if (failure instanceof Error && failure.message === 'DEADLINE') setProblem('O aparelho demorou a responder. Tente de novo; se continuar, confira se ele está ligado e desbloqueado.'); else { const error = errorOf(failure); setProblem(error.reason ?? messageFor(error.code)); } },
    ).finally(() => clearTimeout(late));
  }, [sessionId]);
  // Opening the tab reads the device again.
  useEffect(() => { void load(); }, [load]);
  const why = (control: Control) => control.ops.map(item => changes?.[keyOf(item)]).find(entry => entry && !entry.via)?.reason;
  // One line per reason for the whole panel, not one under every row it touches.
  const limits = changes ? [...new Set(Object.values(changes).filter(entry => entry.via && entry.degraded && entry.reason).map(entry => entry.reason as string))] : [];
  const available = (control: Control) => changes !== null && control.ops.every(item => changes[keyOf(item)]?.via);

  async function run(control: Control, extra?: Record<string, string>, said = `${control.label}: feito`, numbers?: Record<string, number>) {
    setBusy(control.id); setDone(''); setProblem('');
    try {
      for (const item of control.ops) await window.runner.invoke('device.operate', { sessionId, kind: item.kind, op: item.op, ...(item.params || extra || numbers ? { params: { ...item.params, ...extra, ...numbers } } : {}) });
      setDone(said);
      return true;
    } catch (failure) { const error = errorOf(failure); setProblem(error.reason ?? messageFor(error.code)); return false; }
    finally { setBusy(''); }
  }
  const pick = (control: Control, row?: Row) => {
    if (control.ask) return setAsking(control);
    const segment = row?.type === 'segments' ? row : undefined;
    void run(control, undefined, segment ? `${segment.label}: ${control.label}` : undefined).then(ok => {
      if (ok && segment) setApplied(current => { const next = { ...current, [segment.id]: control.id }; lastApplied.set(sessionId, next); return next; });
    });
  };
  const button = (control: Control, row: Row) => <button key={control.id} type="button" className={row.danger ? 'danger env-action' : 'env-action'} aria-pressed={row.type === 'segments' ? applied[row.id] === control.id : undefined}
    disabled={!available(control) || busy !== ''} title={why(control) ?? control.hint} onClick={() => pick(control, row)}>{control.label}</button>;

  const rowOf = (row: Row) => {
    const controls = row.type === 'actions' ? row.controls.filter(available) : row.controls;
    return <fieldset className="env-seg"><legend className="sr-only">{row.label}</legend>{controls.map(control => button(control, row))}</fieldset>;
  };
  const permissionLabel = permissions.find(([id]) => id === permission)?.[1] ?? 'Permissão';
  const visible = (row: Row) => row.controls.some(available);

  const anything = changes !== null && (ENVIRONMENT_PANEL.some(group => group.rows.some(visible)) || available(ENVIRONMENT_FIELDS.grant) || available(ENVIRONMENT_FIELDS.place));
  const latitude = Number(place.latitude), longitude = Number(place.longitude);
  const placeValid = place.latitude.trim() !== '' && place.longitude.trim() !== '' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  const apply = () => { lastPlace.set(sessionId, place); return run(ENVIRONMENT_FIELDS.place, undefined, 'Localização aplicada', { latitude, longitude }); };
  const firstReason = changes ? Object.values(changes).map(entry => entry.reason).find(Boolean) : undefined;
  return <div className="env-panel" data-testid="environment-panel">
      {problem && <p role="alert" className="hint env-state">{problem}<button type="button" className="env-action" onClick={() => void load()}><RotateCw size={iconSize.md} aria-hidden="true" />Tentar de novo</button></p>}
      {changes === null && !problem && <p className="hint env-state" role="status">Lendo o que este aparelho aceita…</p>}
      {changes && !anything && !problem && <p className="hint env-state" role="status">{firstReason ?? 'Este aparelho não aceita mudanças agora.'} <button type="button" className="env-action" onClick={() => void load()}><RotateCw size={iconSize.md} aria-hidden="true" />Ler de novo</button></p>}
      {screenOf && <section className="env-group" aria-label="Tela"><h3>Tela</h3><div className="env-row" data-wide="true"><ViewportBar sessionId={sessionId} project={screenOf} /></div></section>}
      {changes && ENVIRONMENT_PANEL.map(group => {
        const rows = group.rows.filter(visible);
        const fields = (group.id === 'app' && available(ENVIRONMENT_FIELDS.grant)) || (group.id === 'localizacao' && available(ENVIRONMENT_FIELDS.place));
        // A group with nothing the platform does is not shown: the panel lists only what exists.
        if (rows.length === 0 && !fields) return null;
        return <section key={group.id} className="env-group" aria-label={group.title} data-danger={group.id === 'dados-do-app' ? 'true' : undefined}>
          <h3>{group.title}</h3>
          {group.rows.filter(row => row.type === 'segments' || visible(row)).map(row => visible(row)
            ? <div key={row.id} className="env-row" data-wide={row.type === 'actions' ? 'true' : undefined}>{row.type !== 'actions' && <span className="env-label">{row.label}</span>}{rowOf(row)}</div>
            : <div key={row.id} className="env-row" title={why(row.controls[0])}><span className="env-label">{row.label}</span><span className="hint" data-testid="env-unavailable">Não disponível {where[platform]}</span></div>)}
          {fields && group.id === 'localizacao' && <form className="env-row" onSubmit={event => { event.preventDefault(); if (placeValid) void apply(); }}><span className="env-label">Local</span>
            <div className="env-field env-place"><input type="number" inputMode="decimal" step="any" min={-90} max={90} aria-label="Latitude" placeholder="Latitude" value={place.latitude} onPaste={event => { const pair = pastedPlace(event.clipboardData.getData('text')); if (pair) { event.preventDefault(); setPlace(pair); } }} onChange={event => setPlace(current => ({ ...current, latitude: event.target.value }))} />
              <input type="number" inputMode="decimal" step="any" min={-180} max={180} aria-label="Longitude" placeholder="Longitude" value={place.longitude} onChange={event => setPlace(current => ({ ...current, longitude: event.target.value }))} />
              <fieldset className="env-seg"><legend className="sr-only">Ação do local</legend>
                <button type="submit" className="env-action" disabled={busy !== '' || !placeValid}>Aplicar</button>
                {available(ENVIRONMENT_FIELDS.unplace) && <button type="button" className="env-action" disabled={busy !== ''} onClick={() => void run(ENVIRONMENT_FIELDS.unplace, undefined, 'Localização removida')}>Remover</button>}</fieldset></div>{placeHint && !place.latitude && !place.longitude && <p className="hint env-place-hint">{placeHint}</p>}</form>}
          {fields && group.id === 'app' && <>
            {available(ENVIRONMENT_FIELDS.grant) && <div className="env-row"><span className="env-label">Permissão</span>
              <div className="env-field"><select aria-label="Permissão" value={permission} onChange={event => setPermission(event.target.value)}>{permissions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                <fieldset className="env-seg"><legend className="sr-only">Ação da permissão</legend>
                  <button type="button" className="env-action" disabled={busy !== ''} onClick={() => void run(ENVIRONMENT_FIELDS.grant, { permission }, `${permissionLabel}: concedida`)}>Conceder</button>
                  <button type="button" className="env-action" disabled={busy !== ''} onClick={() => void run(ENVIRONMENT_FIELDS.revoke, { permission }, `${permissionLabel}: retirada`)}>Retirar</button>
                  {available(ENVIRONMENT_FIELDS.reset) && <button type="button" className="danger env-action" disabled={busy !== ''} onClick={() => pick(ENVIRONMENT_FIELDS.reset)}>Restaurar</button>}</fieldset></div></div>}
          </>}
        </section>;
      })}
      {limits.length > 0 && <p className="hint env-limits">{limits.join(' ')}</p>}
      {done && <p className="hint env-done" role="status">{done}</p>}
    <ConfirmDialog open={asking !== null} title={`${asking?.label}?`} confirmLabel={asking?.label ?? 'Confirmar'} onCancel={() => setAsking(null)} onConfirm={() => { const control = asking; setAsking(null); if (control) void run(control); }}>
      <p>{warningOf(asking)}</p>
    </ConfirmDialog>
  </div>;
}
