import { useEffect } from 'react';
import { platformsForHost } from '../../../../shared/platforms/model/platform-labels';
import { firstRunnable, stageLabel } from '../../../../shared/stages/model/stages';
import { isRef, optionsFor } from '../../choice/model/session-choice';
import type { Repository } from '../../choice/types/session-choice.types';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import { useVersionOptions } from '../../version/hooks/use-version-options';
import { useVersionRefs } from '../../version/hooks/use-version-refs';
import { platformIds } from '../../../projects/configuration/model/contract-model';
import { NO_OPTIONS } from '../constants/use-project-options.constants.ts';

/** What can be chosen in the version selected: it comes from that version's contract (core `session.options`), not from what registration saw. */
export function useProjectOptions({ active, choice, registered }: { active: boolean; choice: SessionChoice; registered?: Repository }) {
  const { selection, dispatch, refTouched, stagePicked } = choice;
  const { repositoryId, sourceMode, platform, stage, variant } = selection;

  const hasRef = sourceMode !== 'local';
  const ref = selection.ref.trim();
  const validRef = !hasRef || isRef(ref);
  const { refs, refsTick, rereadRefs, change } = useVersionRefs({ active, repositoryId, sourceMode, ref });
  const typed = hasRef && ![...refs?.branches ?? [], ...refs?.tags ?? []].some(item => item.name === ref);
  const { resolved, loading, slow } = useVersionOptions({ active, registered, sourceMode, ref, validRef, typed, onChanged: rereadRefs });
  const contract = resolved?.contract;
  const selected = registered && resolved
    ? { ...registered, manifest: { ...registered.manifest, ...resolved.manifest, ...(contract ? { platforms: { web: {}, android: {}, ios: {} } } : {}) } } : registered;
  const noConfiguration = resolved?.noConfiguration === true;
  const cell = (name: string): { available: boolean; reason?: string } => noConfiguration ? { available: false }
    : contract ? contract.availability[variant]?.[stage]?.[name] ?? { available: false } : { available: true };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reavalia a plataforma quando ambiente, variante ou plataforma mudam.
  useEffect(() => {
    if (!contract || cell(platform).available) return;
    const platforms = platformsForHost(platformIds);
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

  return {
    selected, options: selected ? optionsFor(selected) : NO_OPTIONS, cell, loading, slow, noConfiguration, unreadable: resolved?.unreadable,
    refs, refsTick, rereadRefs, hasRef, validRef,
    change,
    stageName: (name: string) => contract?.names.environments[name] ?? stageLabel(selected?.manifest.stages, name),
    variantName: (name: string) => contract?.names.variants[name] ?? name,
  };
}
export type ProjectOptions = ReturnType<typeof useProjectOptions>;
