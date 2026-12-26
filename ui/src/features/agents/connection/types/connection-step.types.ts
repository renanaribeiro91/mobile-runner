import type { AgentState } from './agent-commands.types';

export type Channel = 'agents.connect' | 'agents.disconnect';
export type Props = { item: AgentState; inUse: boolean; working: boolean; failure: string; onChange: (agent: AgentState['agent'], channel: Channel) => void };
