import { Switch } from '../../../../shared/choice/components/switch';
import { permissionLabel, permissionStates, platformControl } from '../../connection/model/agent-commands';
import { AGENT_MAY_ACT } from '../../connection/constants/agent-commands.constants.ts';
import { CONTROL_ABOUT, PLATFORMS } from '../../overview/constants/agents.constants';
import { Step } from '../../overview/components/Step';
import type { useAgentPermission } from '../hooks/use-agent-permission';

export function ControlStep({ allowed, permissionFailure, changePermission }: ReturnType<typeof useAgentPermission>) {
  const shown = permissionLabel(allowed ?? undefined);
  return <Step name="O que o agente pode fazer no app" marker="4" description={CONTROL_ABOUT}
    badge={<span className="badge" data-tone={shown.tone}>{shown.text}</span>}
    action={<label className="agent-switch"><span>{AGENT_MAY_ACT}</span><Switch checked={allowed === true} onChange={event => { void changePermission(event.target.checked); }} /></label>}
    alert={permissionFailure ? <p role="alert">{permissionFailure}</p> : undefined}>
    <ul className="agent-list agent-facts">
      {Object.values(permissionStates).map(state => <li key={state.name}><strong>{state.name}</strong><span className="hint">{state.text}</span></li>)}
    </ul>
    <ul className="agent-list agent-platforms">{PLATFORMS.map(platform => <li key={platform}><strong>{platformControl[platform].name}</strong><span className="hint">{platformControl[platform].text}</span></li>)}</ul>
  </Step>;
}
