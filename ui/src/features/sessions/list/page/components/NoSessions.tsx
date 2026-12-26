import { Play, Plus, Terminal } from 'lucide-react';
import { messageFor } from '../../../../../shared/runner/model/runner-error';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import type { ProjectNames } from '../hooks/use-project-names';

/** No session yet: the way to the first one. */
export function NoSessions({ catalogState, onNewSession, onConfigureRepositories }: { catalogState: ProjectNames['state']; onNewSession?: () => void; onConfigureRepositories?: () => void }) {
  return <div className="empty-state"><Terminal className="empty-icon" aria-hidden="true" /><h2>Nenhuma sessão ainda</h2>
  <p>{catalogState === 'empty' ? 'Cadastre um projeto para iniciar a primeira sessão. O aparelho e os logs aparecem aqui.' : 'Inicie uma sessão para acompanhar o aparelho e os logs aqui.'}</p>
  {catalogState === 'loading' && <p role="status">Consultando seus projetos…</p>}
  {catalogState === 'error' && <p role="alert">{messageFor('CORE_FAILURE')}</p>}
  {catalogState === 'empty' && onConfigureRepositories && <button type="button" className="primary" onClick={onConfigureRepositories}><Plus size={iconSize.md} aria-hidden="true" />Adicionar projeto</button>}
  {catalogState === 'ready' && onNewSession && <button type="button" className="primary" onClick={onNewSession}><Play size={iconSize.md} aria-hidden="true" />Iniciar sessão</button>}
</div>;
}
