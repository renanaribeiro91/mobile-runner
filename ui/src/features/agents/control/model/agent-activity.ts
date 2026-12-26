import type { AgentActivity } from '../../connection/types/agent-commands.types';

export const activityOf = (value: unknown): AgentActivity => { const found = value as Partial<AgentActivity> | null; return { active: found?.active === true, sessions: Array.isArray(found?.sessions) ? found.sessions : [] }; };
