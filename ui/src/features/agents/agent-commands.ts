export type AgentName = 'claude';
export type AgentState = { agent: AgentName; state: 'not-installed' | 'not-connected' | 'connected' | 'outdated' | 'unknown'; installUrl?: string };

export const agentLabels: Record<AgentName, string> = { claude: 'Claude Code' };

export const stateLabels: Record<AgentState['state'], { text: string; tone?: 'ok' | 'warn' }> = {
  'not-installed': { text: 'Não instalado' },
  'not-connected': { text: 'Não conectado' },
  connected: { text: 'Conectado', tone: 'ok' },
  outdated: { text: 'Desatualizado', tone: 'warn' },
  unknown: { text: 'Não foi possível conferir agora', tone: 'warn' },
};

export const activityText = (active: number) => active === 0 ? '' : 'Em uso pelo Claude agora';
