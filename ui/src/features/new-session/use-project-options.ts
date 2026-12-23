import { useEffect, useRef, useState } from 'react';
import { invoke, useRunner } from '../../runner';
import { platformsForHost } from '../platform-labels';
import { firstRunnable, stageLabel } from '../stages';
import { commitChange, folderChange, readRefs, resolveCommit, type GitRefs, type ResolvedCommit } from './git-refs';
import { isRef, optionsFor } from './session-choice';
import type { ContractOptions, Repository } from './session-choice.types';
import type { SessionChoice } from './use-session-choice';

type VersionManifest = Pick<Repository['manifest'], 'stages' | 'platforms' | 'variants'>;
type VersionOptions = { key: string; manifest: VersionManifest; contract?: ContractOptions; noConfiguration?: boolean; unreadable?: string };
const TYPING_MS = 250, SHOW_WAIT_MS = 150;
const ALL_PLATFORMS = ['web', 'android', 'ios'];
const NO_OPTIONS = { stages: [] as string[], platforms: [] as string[], variants: [] as string[] };

/** What can be chosen in the version selected: it comes from that version's contract (core `session.options`), not from what registration saw. */
export function useProjectOptions({ active, choice, registered }: { active: boolean; choice: SessionChoice; registered?: Repository }) {
  const { selection, dispatch, refTouched, stagePicked } = choice;
  const { repositoryId, sourceMode, platform, stage, variant } = selection;
  const [gitRefs, setGitRefs] = useState<{ repositoryId: string; refs: GitRefs | null } | null>(null);
  const [version, setVersion] = useState<VersionOptions | null>(null);
  const [commit, setCommit] = useState<ResolvedCommit | null>(null);
  const [slow, setSlow] = useState(false);
  const [refsTick, setRefsTick] = useState(0);
  const [projectTick, setProjectTick] = useState(0);
  const cache = useRef(new Map<string, VersionOptions>());
  const rereadRefs = () => setRefsTick(tick => tick + 1);

  const hasRef = sourceMode !== 'local';
  const ref = selection.ref.trim();
  const validRef = !hasRef || isRef(ref);
  const key = registered ? `${registered.id}\0${sourceMode}\0${hasRef ? ref : ''}` : '';
  // A version already seen is answered from memory; a new one shows a loading state, never the previous version's choices.
  const resolved = version?.key === key ? version : cache.current.get(key);
  const loading = Boolean(registered) && validRef && !resolved;
  const contract = resolved?.contract;
  const selected = registered && resolved
    ? { ...registered, manifest: { ...registered.manifest, ...resolved.manifest, ...(contract ? { platforms: { web: {}, android: {}, ios: {} } } : {}) } } : registered;
  const noConfiguration = resolved?.noConfiguration === true;
  const cell = (name: string): { available: boolean; reason?: string } => noConfiguration ? { available: false }
    : contract ? contract.availability[variant]?.[stage]?.[name] ?? { available: false } : { available: true };
  const refs = gitRefs?.repositoryId === repositoryId ? gitRefs.refs : null;

  // The branches and tags are read again when the screen comes back, the window regains focus or the project changes: the folder may have changed branch meanwhile.
  useEffect(() => {
    const reread = () => setRefsTick(tick => tick + 1);
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!repositoryId || !active) { if (!repositoryId) setGitRefs(null); return; }
    let live = true;
    void readRefs(repositoryId).then(found => { if (live) setGitRefs({ repositoryId, refs: found }); });
    return () => { live = false; };
  }, [repositoryId, active, refsTick]);

  // Typing a version waits for the person to stop; a click (mode, project, a branch from the list) asks at once.
  const typedRef = hasRef && ![...refs?.branches ?? [], ...refs?.tags ?? []].some(item => item.name === ref);
  // biome-ignore lint/correctness/useExhaustiveDependencies: key já resume projeto, modo e versão; active pede a leitura de novo quando a tela volta.
  useEffect(() => {
    if (!active || !registered || !validRef || cache.current.has(key)) return;
    let live = true;
    const asRegistered = () => { if (live) setVersion({ key, manifest: registered.manifest }); };
    const wait = setTimeout(() => {
      invoke('session.options', { repositoryId: registered.id, sourceMode, ...(hasRef ? { ref } : {}) }).then(result => {
        const found = result as (VersionManifest & Omit<VersionOptions, 'key' | 'manifest'>) | null;
        if (!found?.stages) { asRegistered(); return; }
        if (!live) return;
        const next = { key, manifest: found, ...(found.contract ? { contract: found.contract } : {}), ...(found.noConfiguration ? { noConfiguration: true } : {}), ...(found.unreadable ? { unreadable: found.unreadable } : {}) };
        cache.current.set(key, next); setVersion(next);
      }, asRegistered);
    }, typedRef ? TYPING_MS : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [key, validRef, active, projectTick]);
  // The project's folder changed (checkout, pull, commit, project file): what was read from it is dropped and read again at once.
  useRunner('project.changed', payload => {
    const id = (payload as { repositoryId?: string } | undefined)?.repositoryId;
    if (!id) return;
    for (const known of cache.current.keys()) if (known.startsWith(`${id}\0`)) cache.current.delete(known);
    rereadRefs(); setProjectTick(tick => tick + 1);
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: reavalia a plataforma quando ambiente, variante ou plataforma mudam.
  useEffect(() => {
    if (!contract || cell(platform).available) return;
    const platforms = platformsForHost(ALL_PLATFORMS);
    const next = platforms.find(name => cell(name).available);
    if (next) { dispatch({ type: 'field', field: 'platform', value: next }); return; }
    // The default environment configures nothing on this computer: start on the first one that runs, unless the person chose it.
    const runnable = !stagePicked.current && firstRunnable(contract.availability, variant, platforms);
    if (runnable) { dispatch({ type: 'field', field: 'stage', value: runnable.stage }); dispatch({ type: 'field', field: 'platform', value: runnable.platform }); }
  }, [contract, stage, variant, platform]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando as opções resolvidas mudam; comparar com registered a cada render reaplicaria o projeto.
  useEffect(() => { if (selected && selected !== registered) dispatch({ type: 'options', repository: selected }); }, [resolved]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando a lista de versões ou o modo mudam; refTouched protege a escolha da pessoa.
  useEffect(() => {
    const current = refs?.current?.name;
    if (current && !refTouched.current && sourceMode === 'ref' && selection.ref !== current) dispatch({ type: 'field', field: 'ref', value: current });
  }, [refs, sourceMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!active || sourceMode !== 'ref' || !repositoryId || !ref) return;
    let live = true;
    void resolveCommit(repositoryId, ref).then(found => { if (live) setCommit(found); });
    return () => { live = false; };
  }, [repositoryId, sourceMode, selection.ref, active, refsTick]);

  return {
    selected, options: selected ? optionsFor(selected) : NO_OPTIONS, cell, loading, slow, noConfiguration, unreadable: resolved?.unreadable,
    refs, refsTick, rereadRefs, hasRef, validRef,
    change: hasRef ? commit?.ref === selection.ref ? commitChange(commit) : '' : folderChange(refs),
    stageName: (name: string) => contract?.names.environments[name] ?? stageLabel(selected?.manifest.stages, name),
    variantName: (name: string) => contract?.names.variants[name] ?? name,
  };
}
export type ProjectOptions = ReturnType<typeof useProjectOptions>;
