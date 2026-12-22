import { useEffect, useRef, useState } from 'react';
import { explain } from '../../runner-error';
import { controlAbout, controlLabel, controlProblem, type AgentControlState, type Platform } from '../agents/agent-commands';
import { useAgentActivity } from '../agents/use-agent-activity';
import { Hint } from '../hint';
import { Switch } from '../switch';

const SOON_MS = 3000;
const CALM_MS = 15000;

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
    const read = (asked = turn.current) => window.runner.invoke('device.agentControl', { sessionId }).then(
      value => { if (!live) return; const found = value as AgentControlState; if (asked === turn.current) setControl(found); timer = setTimeout(() => { void read(); }, found.enabled && found.state !== 'ready' ? SOON_MS : CALM_MS); },
      () => { if (live) timer = setTimeout(() => { void read(); }, CALM_MS); });
    void read();
    // What changes the control's state (the agent switching it on, a reconnection, a refusal) is read at once, not at the next calm turn.
    const unsubscribe = window.runner.on(message => {
      const event = message.payload as { sessionId?: string; verb?: string } | undefined;
      if (message.event === 'device.activity' && event?.sessionId === sessionId && ['engage', 'reconnect', 'refused'].includes(event.verb ?? '')) { clearTimeout(timer); void read(); }
    });
    return () => { live = false; clearTimeout(timer); unsubscribe(); };
  }, [sessionId, active]);
  async function change(enabled: boolean) {
    const before = control;
    turn.current += 1;
    setBusy(true); setFailure(''); setControl({ enabled, declined: !enabled, state: enabled ? 'preparing' : 'idle' });
    try { setControl(await window.runner.invoke('device.agentControl', { sessionId, enabled }) as AgentControlState); } catch (error) { setControl(before); setFailure(explain(error)); } finally { setBusy(false); }
  }
  const shown = controlLabel(control);
  const problem = controlProblem(control);
  return <div className="agent-session" data-testid="agent-control">
    <strong>Controle pelo agente</strong>
    <Hint label="Controle pelo agente" text={controlAbout(control, platform)} />
    <span className="badge" data-tone={shown.tone}>{shown.text}</span>
    <Switch checked={control?.enabled ?? false} disabled={busy || !control} onChange={event => { void change(event.target.checked); }} aria-label="Controle pelo agente" />
    <span className="agent-session-now">Agente nesta sessão <span className="badge" data-tone={acting ? 'accent' : undefined} data-live={acting || undefined} data-testid="agent-acting">{acting ? 'Agindo' : 'Parado'}</span></span>
    {problem && <p className="hint">{problem}</p>}
    {failure && <p role="alert">{failure}</p>}
  </div>;
}
