import { ArrowLeft, Play, Trash2 } from 'lucide-react';
import { MoreMenu } from '../../../../shared/menu/components/MoreMenu';

export function ProjectHead({ name, onBack, onNewSession, onRemove }: { name: string; onBack: () => void; onNewSession: () => void; onRemove: () => void }) {
  return <div className="project-head">
    <button type="button" className="ghost" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Todos os projetos</button>
    <h2 id="project-title">{name}</h2>
    <div className="actions"><button type="button" className="primary" onClick={onNewSession}><Play size={16} aria-hidden="true" />Nova sessão</button>
      <MoreMenu>{close => <button type="button" role="menuitem" className="ghost" onClick={() => { close(); onRemove(); }}><Trash2 size={16} aria-hidden="true" />Remover projeto</button>}</MoreMenu></div>
  </div>;
}
