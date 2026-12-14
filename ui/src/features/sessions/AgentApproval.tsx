import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../confirm';
import { errorOf, messageFor } from '../../runner-error';

type Request = { sessionId?: string; id: string; op: string; app?: string; device?: string };
const isRequest = (value: unknown): value is Request => {
  const item = value as Request | undefined;
  return !!item && (item.sessionId === undefined || typeof item.sessionId === 'string') && typeof item.id === 'string' && typeof item.op === 'string'
    && (item.app === undefined || typeof item.app === 'string') && (item.device === undefined || typeof item.device === 'string');
};

/** What each request erases, in words for the person: the title and the line under it. */
function wording({ op, app, device }: Request): [title: string, body: string] {
  if (op === 'accept_licenses') return ['Aceitar as licenças do Android SDK?', 'O Claude pediu para instalar o Android SDK. Os termos são da Google (developer.android.com/studio/terms); só continue se você os leu e aceita.'];
  if (op === 'install_file') return ['Instalar o app no aparelho?', `O Claude pediu para instalar ${app ?? 'um app'} em ${device ?? 'um aparelho'}. Só continue se você reconhece este arquivo.`];
  const where = device ?? 'este aparelho';
  const target = app ?? 'o app desta sessão';
  if (op === 'uninstall') return ['Desinstalar o app?', `O Claude pediu para desinstalar ${target} de ${where}. O app e os dados dele saem do aparelho.`];
  if (op === 'clear_data') return ['Apagar os dados do app?', `O Claude pediu para apagar os dados de ${target} em ${where}: login, preferências e arquivos. O app continua instalado.`];
  return ['Restaurar as permissões?', `O Claude pediu para restaurar as permissões de todos os apps em ${where}. Cada app volta a perguntar quando precisar.`];
}

/** The agent asked to erase something: one dialog says what and where, and nothing runs until the person allows it. Always mounted, so it shows on any screen. */
export function AgentApproval() {
  const [queue, setQueue] = useState<Request[]>([]);
  const [problem, setProblem] = useState('');
  const [answering, setAnswering] = useState(false);
  useEffect(() => window.runner.on(message => {
    if (message.event !== 'device.confirmation' || !isRequest(message.payload)) return;
    const request = message.payload;
    setQueue(current => current.some(item => item.id === request.id) ? current : [...current, request]);
  }), []);
  const request = queue[0];

  async function answer(allow: boolean) {
    if (!request || answering) return;
    setAnswering(true);
    try { await window.runner.invoke('device.approve', { ...(request.sessionId ? { sessionId: request.sessionId } : {}), id: request.id, allow }); setProblem(''); setQueue(current => current.slice(1)); }
    catch (error) {
      if (allow) setProblem(messageFor(errorOf(error).code));
      else setQueue(current => current.slice(1));
    }
    finally { setAnswering(false); }
  }
  const [title, body] = request ? wording(request) : ['', ''];
  return <ConfirmDialog open={!!request} title={title} confirmLabel="Permitir" onCancel={() => { void answer(false); }} onConfirm={() => { void answer(true); }}>
    <p>{body}</p>
    <p className="hint">{request?.op === 'accept_licenses' || request?.op === 'install_file' ? 'Se você cancelar, nada é instalado.' : 'Se você cancelar, o Claude não apaga nada.'}</p>
    {problem && <p role="alert">{problem}</p>}
  </ConfirmDialog>;
}
