import { Skeleton } from '../../../shared/components/skeleton';
import { AccessStep } from './AccessStep';
import type { AgentState } from '../model/agent-commands.types';
import { AgentSummary } from './AgentSummary';
import { ConnectionStep } from './ConnectionStep';
import { ControlStep } from './ControlStep';
import { Copiloto } from './Copiloto';
import { useAgentActivity } from '../hooks/use-agent-activity';
import { useAgentConnection } from '../hooks/use-agent-connection';
import { useAgentPermission } from '../hooks/use-agent-permission';
import { useDeviceAccess } from '../hooks/use-device-access';

export function Agents() {
  const { agent, checked, failure, stepFailure, copiloto, setCopiloto, working, change } = useAgentConnection();
  const { access, accessUnread, granting, grantFailure, grant } = useDeviceAccess();
  const permission = useAgentPermission();
  const activity = useAgentActivity();
  // The tab appears whole: the connection, the Copiloto, the accesses and the setting arrive together, never one after another.
  if (!failure && (!checked || !access || permission.allowed === null)) return <Skeleton label="Verificando o agente e este computador…" rows={4} />;
  const item: AgentState = agent ?? { agent: 'claude', state: 'unknown' };
  const groups = accessUnread ? [] : access ?? [];
  const missing = groups.flatMap(group => group.items.filter(entry => entry.state === 'missing').map(entry => ({ group, entry })));
  return <>
    <AgentSummary connected={item.state === 'connected'} missing={missing} accessUnread={accessUnread} failure={failure} />
    <ConnectionStep item={item} inUse={activity.active} working={working} failure={stepFailure} onChange={(name, channel) => { void change(name, channel); }} />
    {copiloto && <Copiloto copiloto={copiloto} usable={item.state !== 'not-installed'} marker="2" onChange={setCopiloto} />}
    <AccessStep groups={groups} missing={missing.length} accessUnread={accessUnread} granting={granting} grantFailure={grantFailure} onGrant={id => { void grant(id); }} />
    <ControlStep {...permission} />
  </>;
}
