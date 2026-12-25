import { useEffect, useRef, useState } from 'react';
import { invoke, useRunner } from '../../../shared/runner/runner';
import type { Repository } from '../model/session-choice.types';
import { TYPING_MS, SHOW_WAIT_MS } from '../model/use-version-options.constants.ts';
import type { VersionManifest, VersionOptions, Options } from '../model/use-version-options.types';

/** An answer without environments says nothing about this version: what registration saw stands. */
function readOptions(key: string, registered: Repository, result: unknown): VersionOptions {
  const found = result as (VersionManifest & Omit<VersionOptions, 'key' | 'manifest'>) | null;
  if (!found?.stages) return { key, manifest: registered.manifest };
  const { contract, noConfiguration, unreadable } = found;
  return { key, manifest: found, ...(contract ? { contract } : {}), ...(noConfiguration ? { noConfiguration } : {}), ...(unreadable ? { unreadable } : {}) };
}

/** What one version of the project offers (core `session.options`), remembered while the screen is in use. */
export function useVersionOptions({ active, registered, sourceMode, ref, validRef, typed, onChanged }: Options) {
  const [version, setVersion] = useState<VersionOptions | null>(null);
  const [slow, setSlow] = useState(false);
  const [projectTick, setProjectTick] = useState(0);
  const cache = useRef(new Map<string, VersionOptions>());
  const hasRef = sourceMode !== 'local';
  const key = registered ? `${registered.id}\0${sourceMode}\0${hasRef ? ref : ''}` : '';
  // A version already seen is answered from memory; a new one shows a loading state, never the previous version's choices.
  const resolved = version?.key === key ? version : cache.current.get(key);
  const loading = Boolean(registered) && validRef && !resolved;

  // Typing a version waits for the person to stop; a click (mode, project, a branch from the list) asks at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: key já resume projeto, modo e versão; active pede a leitura de novo quando a tela volta.
  useEffect(() => {
    if (!active || !registered || !validRef || cache.current.has(key)) return;
    let live = true;
    const wait = setTimeout(() => {
      invoke('session.options', { repositoryId: registered.id, sourceMode, ...(hasRef ? { ref } : {}) }).then(result => {
        if (!live) return;
        const next = readOptions(key, registered, result);
        if (next.manifest !== registered.manifest) cache.current.set(key, next);
        setVersion(next);
      }, () => { if (live) setVersion({ key, manifest: registered.manifest }); });
    }, typed ? TYPING_MS : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [key, validRef, active, projectTick]);
  // The project's folder changed (checkout, pull, commit, project file): what was read from it is dropped and read again at once.
  useRunner('project.changed', payload => {
    const id = (payload as { repositoryId?: string } | undefined)?.repositoryId;
    if (!id) return;
    for (const known of cache.current.keys()) if (known.startsWith(`${id}\0`)) cache.current.delete(known);
    onChanged(); setProjectTick(tick => tick + 1);
  });
  // The cache only lives while the screen is in use: leaving it, where a configuration may be saved, starts clean and coming back reads the version again.
  useEffect(() => { if (!active) cache.current.clear(); }, [active]);
  // A short wait shows nothing; only a real one shows the placeholder, so quick answers do not flash.
  // biome-ignore lint/correctness/useExhaustiveDependencies: key é o gatilho: cada consulta nova reinicia a espera do indicador.
  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SHOW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [loading, key]);
  return { resolved, loading, slow };
}
