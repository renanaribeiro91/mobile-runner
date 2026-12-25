import { ClipboardList, Copy, ExternalLink, FolderOpen, Play, Power, Square } from 'lucide-react';
import { isUncertain } from '../../../../../../src/shared/domain/sessions/session-states.mjs';
import { iconSize } from '../../../../shared/components/icons';
import { MoreMenu } from '../../../projects/components/more-menu';
import type { Session } from '../../shared/model/session.types';
import { failureOf } from '../../shared/model/session-text';
import { ShareButton } from '../../links/components/ShareSession';
import { terminalStates } from '../../shared/model/status';

type Props = { session: Session; identity: string; running: boolean; stopping: boolean; rerunning: boolean; revealing: boolean; powerOff?: () => void; gathering: boolean; onTicket: () => void;
  onStop: () => void; onRetryStop: () => void; onRerun: () => void; onReveal: () => void; onCopy: (address: string) => void };

/** What can be done to the open session now. */
export function SessionActionsBar({ session, identity, running, stopping, rerunning, revealing, powerOff, gathering, onTicket, onStop, onRetryStop, onRerun, onReveal, onCopy }: Props) {
  const terminal = terminalStates.has(session.state), uncertain = isUncertain(session);
  // Only a web session has an address worth opening or copying; a module served to a host (remoteUrl) is copied, never opened: the host's page is what shows it.
  const link = running && session.platform === 'web' && (session.remoteUrl || session.serverUrl);
  const address = session.remoteUrl ? session.remoteUrl.replace(/remoteEntry\.m?js$/, '') : `${session.serverUrl}/`;
  return <>
    {session.platform === 'web' && session.serverUrl && running && <ShareButton sessionId={session.id} />}
    {link && !session.remoteUrl && <a className="button" href={address} target="_blank" rel="noreferrer" title="Abrir no navegador"><ExternalLink size={16} aria-hidden="true" />Abrir</a>}
    {terminal && !uncertain
      ? <button type="button" className={failureOf(session) ? 'primary' : undefined} aria-label={`Iniciar novamente ${identity}`} disabled={rerunning} aria-busy={rerunning} onClick={onRerun}>
        <Play size={iconSize.md} aria-hidden="true" />{rerunning ? 'Verificando…' : 'Iniciar novamente'}</button>
      : <button type="button" data-testid="session-stop" aria-label={`${uncertain ? 'Tentar parar de novo' : 'Parar'} ${identity}`} disabled={stopping} onClick={uncertain ? onRetryStop : onStop}><Square size={iconSize.md} aria-hidden="true" />{stopping ? 'Parando…' : uncertain ? 'Tentar parar de novo' : 'Parar'}</button>}
    <MoreMenu label="Mais ações">{close => <>
      <button type="button" role="menuitem" className="ghost" disabled={gathering} title="Junta resumo, capturas, vídeos e logs desta sessão numa pasta e copia o texto do ticket." onClick={() => { close(); onTicket(); }}><ClipboardList size={iconSize.md} aria-hidden="true" />Juntar evidências para o ticket</button>
      {link && <button type="button" role="menuitem" className="ghost" onClick={() => { close(); onCopy(address); }}><Copy size={iconSize.md} aria-hidden="true" />Copiar endereço</button>}
      {session.artifact && <button type="button" role="menuitem" className="ghost" disabled={revealing} onClick={() => { close(); onReveal(); }}><FolderOpen size={iconSize.md} aria-hidden="true" />Mostrar o app na pasta</button>}
      {powerOff && <button type="button" role="menuitem" className="ghost" title="Desliga o emulador agora. O app fecha e a sessão continua aberta, sem aparelho; use Ligar o emulador de novo, ou inicie outra sessão, para ligar outra vez." onClick={() => { close(); powerOff(); }}><Power size={iconSize.md} aria-hidden="true" />Desligar o emulador</button>}
    </>}</MoreMenu>
  </>;
}
