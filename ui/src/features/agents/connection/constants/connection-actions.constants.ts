import { Plug, RefreshCw, Unplug, type LucideIcon } from 'lucide-react';
import type { AgentState } from '../types/agent-commands.types';
import type { Channel } from '../types/connection-step.types';

export const actions: Partial<Record<AgentState['state'], { channel: Channel; text: string; working: string; Icon: LucideIcon; primary?: boolean }>> = {
  'not-connected': { channel: 'agents.connect', text: 'Conectar', working: 'Conectando…', Icon: Plug, primary: true },
  outdated: { channel: 'agents.connect', text: 'Atualizar conexão', working: 'Atualizando…', Icon: RefreshCw, primary: true },
  connected: { channel: 'agents.disconnect', text: 'Desconectar', working: 'Desconectando…', Icon: Unplug },
};
