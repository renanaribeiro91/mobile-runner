import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { controlAbout, permissionStates } from '../../../../agents/connection/model/agent-commands';
import { AGENT_MAY_ACT } from '../../../../agents/connection/constants/agent-commands.constants.ts';
import type { Platform } from '../../../../agents/connection/types/agent-commands.types';
import { useAgentActivity } from '../../../../agents/control/hooks/use-agent-activity';
import { Hint } from '../../../../../shared/text/components/Hint';
import { Switch } from '../../../../../shared/choice/components/Switch';
import { READ_MS } from '../constants/agent-control.constants.ts';
import type { Permission } from '../types/agent-control.types';

/** What the agent may do in this session, the same on every platform. Nothing the person does on the screen depends on it. */
export function AgentControl({ sessionId, active, platform }: { sessionId: string; active: boolean; platform: Platform }) {
  const [allowed, setAllowed] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const turn = useRef(0);
  const acting = useAgentActivity().sessions.includes(sessionId);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer asked before the switch moved says how it was, not how it is.
    const read = (asked = turn.current) => invoke('device.agentControl', { sessionId })
      .then(value => { if (live && asked === turn.current) setAllowed((value as Permission).allowed); }, () => {})
      .then(() => { if (live) timer = setTimeout(() => { void read(); }, READ_MS); });
    void read();
    return () => { live = false; clearTimeout(timer); };
  }, [sessionId, active]);
  async function change(wanted: boolean) {
    turn.current += 1;
    setBusy(true); setFailure(''); setAllowed(wanted);
    try { setAllowed((await ask<Permission>('device.agentControl', { sessionId, allowed: wanted })).allowed); }
    catch (error) { setAllowed(!wanted); setFailure(explain(error)); } finally { setBusy(false); }
  }
  return <div className="agent-session" data-testid="agent-control">
    <strong>{AGENT_MAY_ACT}</strong>
    <Hint label={AGENT_MAY_ACT} text={controlAbout(allowed, platform)} />
    <Switch checked={allowed ?? false} disabled={busy || allowed === undefined} onChange={event => { void change(event.target.checked); }} aria-label={AGENT_MAY_ACT} />
    {allowed === false && <span className="badge">{permissionStates.denied.name}</span>}
    <span className="agent-session-now">Agente nesta sessão <span className="badge" data-tone={acting ? 'accent' : undefined} data-live={acting || undefined} data-testid="agent-acting">{acting ? 'Agindo' : 'Parado'}</span></span>
    {failure && <p role="alert">{failure}</p>}
  </div>;
}
