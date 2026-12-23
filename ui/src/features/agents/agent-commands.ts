export type AgentName = 'claude';
export type AgentState = { agent: AgentName; state: 'not-installed' | 'not-connected' | 'connected' | 'outdated' | 'unknown'; installUrl?: string };
export type AgentActivity = { active: boolean; sessions: string[] };
export type AgentControlState = { enabled: boolean; declined: boolean; state: string; reason?: string };
export type Shown = { text: string; tone?: 'ok' | 'warn' };
export type Platform = 'ios' | 'android';

export const agentLabels: Record<AgentName, string> = { claude: 'Claude Code' };

export const stateLabels: Record<AgentState['state'], Shown> = {
  'not-installed': { text: 'Não instalado' },
  'not-connected': { text: 'Não conectado' },
  connected: { text: 'Conectado', tone: 'ok' },
  outdated: { text: 'Desatualizado', tone: 'warn' },
  unknown: { text: 'Não conferido', tone: 'warn' },
};

/** The switch of one session: what the core says (`declined` is the person turning it off) in the words of the screen. */
export function controlLabel(control: AgentControlState | null): Shown {
  if (!control) return { text: 'Verificando…' };
  if (!control.enabled) return control.declined ? { text: 'Desligado', tone: 'warn' } : { text: 'Automático' };
  if (control.state === 'ready') return { text: 'Ligado', tone: 'ok' };
  if (control.state === 'idle' || control.state === 'preparing') return { text: 'Preparando…' };
  return { text: 'Indisponível', tone: 'warn' };
}

/** What each state of the switch means, and how the control works on each platform: the one text the Agents tab and the session's switch both show. */
export const controlStates = {
  auto: { name: 'Automático', text: 'Liga na primeira vez que o agente olhar ou mexer na tela.' },
  on: { name: 'Ligado', text: 'O agente pode ler a tela, tocar e digitar.' },
  off: { name: 'Desligado', text: 'O agente não mexe nesta sessão.' },
};

export const platformControl: Record<'web' | Platform, { name: string; text: string }> = {
  web: { name: 'Navegador', text: 'Não precisa de automatizador nem de chave: o agente usa a própria janela da sessão.' },
  android: { name: 'Android', text: 'Não instala nenhum app no aparelho: o Runner controla pela depuração USB, sem aparecer na tela. O seu toque pela sessão funciona sempre; a chave só permite ou bloqueia o agente.' },
  ios: { name: 'iPhone e Simulador', text: 'Precisa do automatizador, um app que o Runner abre no aparelho e que aparece na tela enquanto está ligado. Sem ele, a tela da sessão fica só para ver: toque no próprio aparelho ou na janela do Simulador. Ele sai do aparelho sozinho pouco depois que a última sessão termina. O Espelhamento também o usa para mostrar um iPhone e tem a chave dele.' },
};

/** Why the control the person or the agent switched on is not working now; empty while it works, prepares or is off. */
export function controlProblem(control: AgentControlState | null): string {
  if (!control?.enabled || ['ready', 'idle', 'preparing'].includes(control.state)) return '';
  return `O controle do aparelho não está disponível agora${control.reason ? `: ${control.reason.split('. ')[0].replace(/\.$/, '')}` : ''}.`;
}

/** What the switch of a session explains: the state it is in and its platform's line. */
export function controlAbout(control: AgentControlState | null, platform: Platform): string {
  const state = !control || controlProblem(control) ? '' : !control.enabled ? (control.declined ? controlStates.off.text : controlStates.auto.text)
    : control.state === 'ready' ? controlStates.on.text : 'O controle do aparelho está sendo preparado.';
  return [state, platformControl[platform].text].filter(Boolean).join(' ');
}
