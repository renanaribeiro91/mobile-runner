import { FolderGit2, Trash2 } from 'lucide-react';
import { messageFor } from '../../../shared/runner/runner-error';
import { AddProject } from './AddProject';
import type { BrokenRepository, Repository } from '../model/repository.types';

const folderName = (path: string, fallback: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? fallback;

type Props = { repositories: Repository[]; broken: BrokenRepository[]; running: Set<string>; onOpen: (id: string) => void; onRemove: (id: string) => void; onAdded: (id: string) => void };

/** Every registered project; one whose folder is gone stays, saying why and asking for the new folder. */
export function ProjectList({ repositories, broken, running, onOpen, onRemove, onAdded }: Props) {
  if (repositories.length === 0 && broken.length === 0) return <div className="empty-state"><FolderGit2 className="empty-icon" aria-hidden="true" />
          <h3>Nenhum projeto ainda</h3><p>Escolha a pasta de um projeto Git deste computador.</p><AddProject onAdded={onAdded} /></div>;
  return <>
    <div className="list-head"><AddProject onAdded={onAdded} /></div>
    <ul className="rows project-list" aria-label="Projetos cadastrados">{repositories.map(repo => <li className="project-row" key={repo.id}>
      <button type="button" className="project-open" onClick={() => onOpen(repo.id)} aria-label={`Abrir ${repo.manifest.displayName}`}>
        <span className="row-main"><strong>{repo.manifest.displayName}</strong>
          {folderName(repo.checkoutPath, repo.id) !== repo.manifest.displayName && <span>{folderName(repo.checkoutPath, repo.id)}</span>}</span>
        {running.has(repo.id) && <span className="state" data-state="ok">Em execução</span>}
      </button>
      <button type="button" className="ghost icon-only" aria-label={`Remover ${repo.manifest.displayName}`} onClick={() => onRemove(repo.id)}><Trash2 size={16} aria-hidden="true" /></button>
    </li>)}{broken.map(item => { const name = folderName(item.checkoutPath, item.id); return <li className="project-row is-broken" key={item.id}>
      <span className="row-main"><strong>{name}</strong><span>{messageFor(item.problem)}</span></span>
      <span className="actions"><AddProject compact label="Escolher a nova pasta" replaces={item.id} onAdded={onAdded} />
        <button type="button" className="ghost icon-only" onClick={() => onRemove(item.id)} aria-label={`Remover ${name}`}><Trash2 size={16} aria-hidden="true" /></button></span>
    </li>; })}</ul>
  </>;
}
