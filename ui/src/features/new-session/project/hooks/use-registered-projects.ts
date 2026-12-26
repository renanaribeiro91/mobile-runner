import { useEffect, useRef, useState } from 'react';
import { invoke, useRunner } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { recall } from '../../../../shared/memory/model/last-choice';
import { draft, projectChosen } from '../../choice/model/session-choice';
import type { Repository } from '../../choice/types/session-choice.types';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';

const isRepository = (item: unknown): item is Repository => {
  const { id, manifest } = (item ?? {}) as Partial<Repository>;
  return typeof id === 'string' && Boolean(manifest) && typeof manifest?.displayName === 'string' &&
    typeof manifest.stages === 'object' && typeof manifest.platforms === 'object' && Array.isArray(manifest.variants);
};
const isBroken = (item: unknown) => Boolean(item && typeof item === 'object' && 'problem' in item);

/** The registered projects, read again whenever the screen opens or one is added or removed elsewhere (another window, an agent). `wanted` is the project another screen asked for. */
export function useRegisteredProjects({ active, choice: { dispatch, requestId, pressed }, wanted }: { active: boolean; choice: SessionChoice; wanted?: { id: string; request: number } }) {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [failure, setFailure] = useState('');
  const [loading, setLoading] = useState(true);
  const reading = useRef(0), answered = useRef(0);

  async function refresh(added?: string) {
    const current = ++reading.current;
    ++requestId.current;
    dispatch({ type: 'report', report: draft }); // Recarregar o catálogo invalida o plano anterior.
    setLoading(true);
    try {
      const listed = await invoke('catalog.list', {});
      if (reading.current !== current) return;
      const loaded = Array.isArray(listed) ? listed.filter(item => !isBroken(item)) : null;
      if (!loaded?.every(isRepository)) throw new Error('Invalid catalog');
      setRepositories(loaded);
      const repository = added ? loaded.find(item => item.id === added) : undefined;
      dispatch(repository ? projectChosen(repository) : { type: 'catalog', repositories: loaded, memory: recall() });
      setFailure('');
    } catch (error) {
      if (reading.current === current) setFailure(explain(error));
    } finally {
      if (reading.current === current) setLoading(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: recarrega o catálogo ao abrir ou fechar a tela.
  useEffect(() => {
    if (active) void refresh();
    else dispatch({ type: 'report', report: draft });
    return () => { ++requestId.current; ++reading.current; };
  }, [active]);
  useRunner('catalog.changed', () => { if (active) void refresh(); });

  // biome-ignore lint/correctness/useExhaustiveDependencies: dispatch e pressed são estáveis.
  useEffect(() => {
    const repository = wanted && answered.current !== wanted.request ? repositories.find(item => item.id === wanted.id) : undefined;
    if (!wanted || !repository) return;
    answered.current = wanted.request;
    pressed.current = false;
    dispatch(projectChosen(repository));
  }, [wanted, repositories]);

  return { repositories, failure, loading, refresh };
}
