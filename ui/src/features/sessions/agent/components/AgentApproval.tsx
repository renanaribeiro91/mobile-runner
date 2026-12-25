import { invoke, useRunner } from '../../../../shared/runner/runner';
import { useState } from 'react';
import { ConfirmDialog } from '../../../../shared/components/confirm';
import { explain } from '../../../../shared/runner/runner-error';
import { CLEANUP_ITEMS, OLD_ITEM } from '../../../../../../src/shared/domain/values/disk-groups.mjs';

type Request = { sessionId?: string; id: string; op: string; app?: string; device?: string; groups?: string[]; sessions?: string[]; count?: number; port?: number; program?: string; project?: string; version?: string };
const isRequest = (value: unknown): value is Request => {
  const item = value as Request | undefined;
  return !!item && (item.sessionId === undefined || typeof item.sessionId === 'string') && typeof item.id === 'string' && typeof item.op === 'string'
    && (item.app === undefined || typeof item.app === 'string') && (item.device === undefined || typeof item.device === 'string') && (item.groups === undefined || Array.isArray(item.groups)) && (item.sessions === undefined || Array.isArray(item.sessions));
};

const itemNames = (groups: string[]) => [...CLEANUP_ITEMS, OLD_ITEM].filter(item => item.groups.every(group => groups.includes(group))).map(item => item.name).join(', ');

/** What each request does, in words for the person: the title, the line under it and what cancelling means. */
function wording({ op, app, device, groups, sessions, count, port, program, project, version }: Request): [title: string, body: string, ifCancelled: string] {
  const nothing = 'Se você cancelar, o agente não apaga nada.';
  if (op === 'accept_licenses') return ['Aceitar as licenças do Android SDK?', 'O agente pediu para instalar o Android SDK. Os termos são da Google (developer.android.com/studio/terms); só continue se você os leu e aceita.', 'Se você cancelar, nada é instalado.'];
  if (op === 'install_file') return ['Instalar o app no aparelho?', `O agente pediu para instalar ${app ?? 'um app'} em ${device ?? 'um aparelho'}. Só continue se você reconhece este arquivo.`, 'Se você cancelar, nada é instalado.'];
  if (op === 'cache_prune') return ['Liberar espaço?', `O agente pediu para apagar: ${itemNames(groups ?? []) || 'dados do Runner'}. Tudo isso é refeito quando precisar, e as sessões em andamento ficam.`, nothing];
  if (op === 'remove_sessions') return [count === 1 ? 'Excluir a sessão?' : 'Excluir as sessões?', `O agente pediu para excluir da lista ${count === 1 ? 'uma sessão parada' : `${count} sessões paradas`}${sessions?.length ? `: ${sessions.join(', ')}${(count ?? 0) > sessions.length ? ' e outras' : ''}` : ''}, com logs, capturas e gravações.`, nothing];
  if (op === 'stop_port') return ['Encerrar o programa da porta?', `O agente pediu para encerrar ${program ?? 'o programa'} que ocupa a porta ${port}.`, 'Se você cancelar, o programa continua rodando.'];
  if (op === 'remove_project') return ['Tirar o projeto do Runner?', `O agente pediu para tirar ${project ?? 'o projeto'} da lista. A pasta do projeto não é apagada.`, 'Se você cancelar, o projeto continua na lista.'];
  if (op === 'save_contract') return ['Salvar a configuração do projeto?', `O agente pediu para gravar o .mobile-runner.json de ${project ?? 'um projeto'}. Só continue se você revisou a mudança.`, 'Se você cancelar, o arquivo não muda.'];
  if (op === 'apply_update') return ['Atualizar o Runner?', `O agente pediu para instalar a versão ${version ?? 'nova'}. O Runner reabre quando terminar.`, 'Se você cancelar, o Runner continua na versão atual.'];
  if (op === 'share_session') return ['Compartilhar a sessão na rede?', `O agente pediu para abrir a sessão de ${project ?? 'um projeto'} para outros aparelhos da sua rede, por um link que expira.`, 'Se você cancelar, a sessão continua só neste computador.'];
  if (op === 'replace_app') return ['Apagar o app do aparelho e instalar o novo?', `${app ?? 'O app'} já está em ${device ?? 'este aparelho'} e não é uma versão de desenvolvimento (veio da loja ou de outra origem). Para instalar do zero, o Runner apaga o app e os dados dele no aparelho.`, 'Se você cancelar, o Runner instala por cima e mantém os dados do app.'];
  const where = device ?? 'este aparelho';
  if (op === 'start_over') return ['Começar o app do zero?', `O agente pediu para apagar o app e os dados dele em ${where} e instalar de novo o desta sessão: login, preferências e arquivos saem.`, nothing];
  const target = app ?? 'o app desta sessão';
  if (op === 'uninstall') return ['Desinstalar o app?', `O agente pediu para desinstalar ${target} de ${where}. O app e os dados dele saem do aparelho.`, nothing];
  if (op === 'clear_data') return ['Apagar os dados do app?', `O agente pediu para apagar os dados de ${target} em ${where}: login, preferências e arquivos. O app continua instalado.`, nothing];
  return ['Restaurar as permissões?', `O agente pediu para restaurar as permissões de todos os apps em ${where}. Cada app volta a perguntar quando precisar.`, nothing];
}

/** The agent asked to erase something: one dialog says what and where, and nothing runs until the person allows it. Always mounted, so it shows on any screen. */
export function AgentApproval() {
  const [queue, setQueue] = useState<Request[]>([]);
  const [problem, setProblem] = useState('');
  const [answering, setAnswering] = useState(false);
  useRunner('device.confirmation', payload => {
    if (!isRequest(payload)) return;
    const request = payload;
    setQueue(current => current.some(item => item.id === request.id) ? current : [...current, request]);
  });
  const request = queue[0];

  async function answer(allow: boolean) {
    if (!request || answering) return;
    setAnswering(true);
    try { await invoke('device.approve', { ...(request.sessionId ? { sessionId: request.sessionId } : {}), id: request.id, allow }); setProblem(''); setQueue(current => current.slice(1)); }
    catch (error) {
      if (allow) setProblem(explain(error));
      else setQueue(current => current.slice(1));
    }
    finally { setAnswering(false); }
  }
  const [title, body, ifCancelled] = request ? wording(request) : ['', '', ''];
  return <ConfirmDialog open={!!request} title={title} confirmLabel="Permitir" onCancel={() => { void answer(false); }} onConfirm={() => { void answer(true); }}>
    <p>{body}</p>
    <p className="hint">{ifCancelled}</p>
    {problem && <p role="alert">{problem}</p>}
  </ConfirmDialog>;
}
