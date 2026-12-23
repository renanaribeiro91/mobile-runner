export type AgentName = 'claude';
export type AgentState = { agent: AgentName; state: 'not-installed' | 'not-connected' | 'connected' | 'outdated' | 'unknown'; installUrl?: string };
export type AgentActivity = { active: boolean; sessions: string[] };
export type AgentControlState = { allowed: boolean; automator: boolean; state: string; reason?: string };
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
  denied: { name: 'Só leitura', text: 'O agente ainda inicia a sessão, lê logs e rede, usa o inspetor e tira prints. Ele não toca nem digita.' },
};

export function permissionLabel(allowed?: boolean): Shown {
  if (allowed === undefined) return { text: 'Verificando…' };
  return allowed ? { text: permissionStates.allowed.name, tone: 'ok' } : { text: permissionStates.denied.name };
}

/** How the agent touches on each platform: the one text the Agents tab and the session both show. */
export const platformControl: Record<Platform, { name: string; text: string }> = {
  web: { name: 'Navegador', text: 'O agente usa a própria janela da sessão. Nada é instalado e não há automatizador.' },
  android: { name: 'Android', text: 'O Runner toca pela depuração do aparelho, por cabo ou Wi-Fi. Nenhum app aparece na tela e não há automatizador.' },
  ios: { name: 'iPhone e Simulador', text: 'Só aqui existe o automatizador: um app que o Runner abre no aparelho, porque o iOS não aceita toques de fora sem ele. Ele abre sozinho na primeira ação do agente, ou quando você clica em Abrir automatizador para tocar por aqui, e fecha quando a sessão termina. Rodar o app, ver a tela, logs, rede e Espelhamento não precisam dele.' },
};

/** The automator the person or the agent opened on an iPhone or Simulator. */
export function automatorLabel(control: AgentControlState | null): Shown {
  if (control?.state === 'ready') return { text: 'Aberto', tone: 'ok' };
  return !control || ['idle', 'preparing'].includes(control.state) ? { text: 'Abrindo…' } : { text: 'Indisponível', tone: 'warn' };
}

/** Why the automator the person or the agent opened is not working now; empty while it works, opens or is closed. */
export function controlProblem(control: AgentControlState | null): string {
  if (!control?.automator || ['ready', 'idle', 'preparing'].includes(control.state)) return '';
  return `O automatizador não está disponível agora${control.reason ? `: ${control.reason.split('. ')[0].replace(/\.$/, '')}` : ''}.`;
}

/** What the permission of a session explains: what it means now and its platform's line. */
export function controlAbout(control: AgentControlState | null, platform: Platform): string {
  return [control && (control.allowed ? permissionStates.allowed.text : permissionStates.denied.text), platformControl[platform].text].filter(Boolean).join(' ');
}
