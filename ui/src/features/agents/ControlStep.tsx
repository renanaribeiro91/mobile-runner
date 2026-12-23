import { Switch } from '../switch';
import { controlStates, platformControl } from './agent-commands';
import { CONTROL_ABOUT, PLATFORMS } from './agents.constants';
import { Step } from './Step';
import { useControlAll } from './use-control-all';

export function ControlStep({ controlAll, controlFailure, changeControlAll }: ReturnType<typeof useControlAll>) {
  return <Step name="Controle do aparelho pelo agente" marker="4" description={CONTROL_ABOUT}
    badge={<span className="badge" data-tone={controlAll ? 'ok' : undefined}>{controlAll ? controlStates.on.name : controlStates.auto.name}</span>}
    action={<label className="agent-switch"><span>Ligar em todas</span><Switch checked={controlAll === true} onChange={event => { void changeControlAll(event.target.checked); }} /></label>}
    alert={controlFailure ? <p role="alert">{controlFailure}</p> : undefined}>
    <ul className="agent-list agent-facts">
      {Object.values(controlStates).map(state => <li key={state.name}><strong>{state.name}</strong><span className="hint">{state.text}</span></li>)}
    </ul>
    <ul className="agent-list agent-platforms">{PLATFORMS.map(platform => <li key={platform}><strong>{platformControl[platform].name}</strong><span className="hint">{platformControl[platform].text}</span></li>)}</ul>
  </Step>;
}
