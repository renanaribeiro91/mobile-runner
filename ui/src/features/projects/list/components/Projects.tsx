import { useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';
import { ProjectDetail } from '../../detail/components/ProjectDetail';
import { ProjectList } from './ProjectList';
import { useProjectChange } from '../hooks/use-project-change';
import { useRepositories } from '../hooks/use-repositories';
import '../styles/projects.css';
import type { Props } from '../types/projects.types';

export function Projects({ focus, installer, onNewSession, onOpenSettings, onOpenGuide }: Props) {
  const [picked, setPicked] = useState('');
  // What another screen asked for stops counting once the person picks a project here: reopening one never jumps back to an old request.
  const [answered, setAnswered] = useState<RequirementsFocus | null>(null);
  const asked = focus === answered ? null : focus;
  const [removing, setRemoving] = useState('');
  const { done, failure, change, fail } = useProjectChange();
  const { repositories, broken, running, refresh, loadRunning } = useRepositories(fail);
  const requested = asked?.kind === 'project' && repositories.some(item => item.id === asked.repositoryId) ? asked.repositoryId : undefined;
  const id = requested ?? picked;
  const selected = repositories.find(item => item.id === id);
  const listed = !selected;
  useEffect(() => { if (listed) loadRunning(); }, [listed, loadRunning]);
  const open = (next: string) => { setAnswered(focus); setPicked(next); };
  const registered = (added: string) => { setAnswered(focus); void change(async () => { await refresh(); setPicked(added); }, 'Projeto adicionado.'); };
  const remove = () => {
    const target = removing;
    setRemoving('');
    void change(async () => { await invoke('catalog.remove', { id: target }); open(''); await refresh(); }, 'Projeto removido.');
  };
  return <section aria-labelledby={selected ? 'project-title' : undefined} aria-label={selected ? undefined : 'Projetos'}>
    {selected
      ? <ProjectDetail key={id} selected={selected} focus={asked} installer={installer} onBack={() => open('')} onRemove={() => setRemoving(id)} onNewSession={onNewSession} onOpenSettings={onOpenSettings} onOpenGuide={onOpenGuide} />
      : <ProjectList repositories={repositories} broken={broken} running={running} onOpen={open} onRemove={setRemoving} onAdded={registered} />}
    <ConfirmDialog open={removing !== ''} title="Remover este projeto?" confirmLabel="Remover projeto" onCancel={() => setRemoving('')} onConfirm={remove}>
      <p>{repositories.find(item => item.id === removing)?.manifest.displayName ?? 'Este cadastro'} sai da lista do Runner. A pasta e o código no seu computador não são apagados.</p>
    </ConfirmDialog>
    {done && <p className="notice" data-tone="ok" role="status">{done}</p>}
    {failure && <p className="notice" role="alert">{failure}</p>}
  </section>;
}
