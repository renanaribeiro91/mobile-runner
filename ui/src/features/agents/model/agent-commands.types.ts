export type AgentName = 'claude';
export type AgentState = { agent: AgentName; state: 'not-installed' | 'not-connected' | 'connected' | 'outdated' | 'unknown'; installUrl?: string };
export type AgentActivity = { active: boolean; sessions: string[] };
export type Shown = { text: string; tone?: 'ok' | 'warn' };
export type Platform = 'web' | 'android' | 'ios';
