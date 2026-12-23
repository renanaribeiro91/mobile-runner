import { invoke, onRunner } from '../../runner';
import { useEffect, useRef, useState } from 'react';
import { explain } from '../../runner-error';
import { AGENT_MAY_ACT, automatorLabel, controlAbout, controlProblem, permissionStates, type AgentControlState, type Platform } from '../agents/agent-commands';
import { useAgentActivity } from '../agents/use-agent-activity';
import { Hint } from '../hint';
import { Switch } from '../switch';

const SOON_MS = 3000;
const CALM_MS = 15000;

/** What the agent may do in this session, the same on every platform; on an iPhone or Simulator, also the automator that touching through the Runner needs. */
export function AgentControl({ sessionId, active, platform }: { sessionId: string; active: boolean; platform: Platform }) {
  const [control, setControl] = useState<AgentControlState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const turn = useRef(0);
  const acting = useAgentActivity().sessions.includes(sessionId);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer asked before the switch moved says how it was, not how it is.
    const read = (asked = turn.current) => invoke('device.agentControl', { sessionId }).then(
      value => { if (!live) return; const found = value as AgentControlState; if (asked === turn.current) setControl(found); timer = setTimeout(() => { void read(); }, found.automator && found.state !== 'ready' ? SOON_MS : CALM_MS); },
      () => { if (live) timer = setTimeout(() => { void read(); }, CALM_MS); });
    void read();
    // What changes the control's state (the agent opening the automator, a reconnection, a refusal) is read at once, not at the next calm turn.
    const unsubscribe = onRunner('device.activity', payload => {
      const event = payload as { sessionId?: string; verb?: string } | undefined;
      if (event?.sessionId === sessionId && ['engage', 'reconnect', 'refused'].includes(event.verb ?? '')) { clearTimeout(timer); void read(); }
    });
    return () => { live = false; clearTimeout(timer); unsubscribe(); };
  }, [sessionId, active]);
  async function change(wanted: { allowed: boolean } | { automator: boolean }) {
    const before = control;
    turn.current += 1;
    setBusy(true); setFailure('');
    setControl(now => now && { ...now, ...wanted, ...('allowed' in wanted && !wanted.allowed ? { automator: false } : {}), state: 'idle' });
    try { setControl(await invoke('device.agentControl', { sessionId, ...wanted }) as AgentControlState); } catch (error) { setControl(before); setFailure(explain(error)); } finally { setBusy(false); }
  }
  const automator = automatorLabel(control);
  const problem = controlProblem(control);
  return <div className="agent-session" data-testid="agent-control">
    <strong>{AGENT_MAY_ACT}</strong>
    <Hint label={AGENT_MAY_ACT} text={controlAbout(control, platform)} />
    <Switch checked={control?.allowed ?? false} disabled={busy || !control} onChange={event => { void change({ allowed: event.target.checked }); }} aria-label={AGENT_MAY_ACT} />
    {control?.allowed === false && <span className="badge">{permissionStates.denied.name}</span>}
    {platform === 'ios' && control && <span className="agent-session-automator">
      <button type="button" disabled={busy} onClick={() => { void change({ automator: !control.automator }); }}>{control.automator ? 'Fechar automatizador' : 'Abrir automatizador'}</button>
      {control.automator && <span className="badge" data-tone={automator.tone}>{automator.text}</span>}</span>}
    <span className="agent-session-now">Agente nesta sessão <span className="badge" data-tone={acting ? 'accent' : undefined} data-live={acting || undefined} data-testid="agent-acting">{acting ? 'Agindo' : 'Parado'}</span></span>
    {problem && <p className="hint">{problem}</p>}
    {failure && <p role="alert">{failure}</p>}
  </div>;
}
