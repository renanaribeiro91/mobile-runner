import { useEffect, useState } from 'react';
import { invoke } from '../../../shared/runner/runner';
import { explain } from '../../../shared/runner/runner-error';
import { useFlash } from '../../../shared/components/busy';
import { ConfirmDialog } from '../../../shared/components/confirm';
import type { Installer } from '../../requirements/components/install-tool';
import type { RequirementsFocus } from '../../requirements/components/prerequisites';
import { ProjectDetail } from './ProjectDetail';
import { ProjectList } from './ProjectList';
import { useRepositories } from '../hooks/use-repositories';
import '../styles/projects.css';

type Props = { focus: RequirementsFocus | null; installer: Installer; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void };

export function Projects({ focus, installer, onNewSession, onOpenSettings, onOpenGuide }: Props) {
  const [id, setId] = useState('');
  // What another screen asked for stops counting once the person picks a project here: reopening one never jumps back to an old request.
  const [answered, setAnswered] = useState<RequirementsFocus | null>(null);
  const asked = focus === answered ? null : focus;
  const [removing, setRemoving] = useState('');
  const [done, setDone] = useState('');
  const [failure, setFailure] = useState('');
  useFlash(done, setDone);
  const { repositories, broken, running, refresh, loadRunning } = useRepositories(error => setFailure(explain(error)));
  const selected = repositories.find(item => item.id === id);
  const listed = !selected;
  useEffect(() => { if (listed) loadRunning(); }, [listed, loadRunning]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage a um novo foco ou à chegada da lista, não a cada render.
  useEffect(() => { if (asked?.kind === 'project' && repositories.some(item => item.id === asked.repositoryId)) setId(asked.repositoryId); }, [asked, repositories.length]);
  async function change(work: () => Promise<unknown>, message: string) {
    setFailure('');
    try { await work(); setDone(message); } catch (error) { setFailure(explain(error)); }
  }
  const open = (next: string) => { setAnswered(focus); setId(next); };
  const registered = (added: string) => { setAnswered(focus); void change(async () => { await refresh(); setId(added); }, 'Projeto adicionado.'); };
  const remove = () => {
    const target = removing;
    setRemoving('');
    void change(async () => { await invoke('catalog.remove', { id: target }); setId(''); await refresh(); }, 'Projeto removido.');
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
