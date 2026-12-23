export type AgentName = 'claude';
export type AgentState = { agent: AgentName; state: 'not-installed' | 'not-connected' | 'connected' | 'outdated' | 'unknown'; installUrl?: string };
export type AgentActivity = { active: boolean; sessions: string[] };
export type Shown = { text: string; tone?: 'ok' | 'warn' };
export type Platform = 'web' | 'android' | 'ios';

export const agentLabels: Record<AgentName, string> = { claude: 'Claude Code' };

export const stateLabels: Record<AgentState['state'], Shown> = {
  'not-installed': { text: 'Não instalado' },
  'not-connected': { text: 'Não conectado' },
  connected: { text: 'Conectado', tone: 'ok' },
  outdated: { text: 'Desatualizado', tone: 'warn' },
  unknown: { text: 'Não conferido', tone: 'warn' },
};

/** The one name of the permission, in the session and in Agentes. */
export const AGENT_MAY_ACT = 'Agente pode tocar e digitar';

/** What the permission means, the same on every platform. */
export const permissionStates = {
  allowed: { name: 'Permitido', text: 'O agente pode tocar, digitar, rolar e navegar no app quando você pedir algo a ele.' },
  denied: { name: 'Só leitura', text: 'O agente ainda inicia a sessão, lê logs e rede, usa o inspetor e tira prints. Ele não toca nem digita. Você continua usando tudo normalmente.' },
};

export function permissionLabel(allowed?: boolean): Shown {
  if (allowed === undefined) return { text: 'Verificando…' };
  return allowed ? { text: permissionStates.allowed.name, tone: 'ok' } : { text: permissionStates.denied.name };
}

/** How the agent touches on each platform: the one text the Agents tab and the session both show. */
export const platformControl: Record<Platform, { name: string; text: string }> = {
  web: { name: 'Navegador', text: 'O agente usa a própria janela da sessão. Nada é instalado e não há automatizador.' },
  android: { name: 'Android', text: 'O Runner toca pela depuração do aparelho, por cabo ou Wi-Fi. Nenhum app aparece na tela e não há automatizador.' },
  ios: { name: 'iPhone e Simulador', text: 'O iOS só aceita toques de fora por um app no aparelho, o automatizador. Ele é um adicional: o Runner abre e fecha sozinho, e o seu app roda com ou sem ele. Sem cabo, ele também mostra a tela do iPhone, mesmo sem agente.' },
};

/** What the permission of a session explains: what it means now and its platform's line. */
export function controlAbout(allowed: boolean | undefined, platform: Platform): string {
  return [allowed !== undefined && permissionStates[allowed ? 'allowed' : 'denied'].text, platformControl[platform].text].filter(Boolean).join(' ');
}
