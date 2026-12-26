import { recall } from '../../../../shared/memory/model/last-choice';
import type { Memory } from '../../../../shared/memory/types/last-choice.types';
import { defaultStage, orderedStages } from '../../../../shared/stages/model/stages';
import type { Action, Objective, Origin, Preflight, Repository, Selection, SourceMode, State } from '../types/session-choice.types';
import { refPattern } from '../constants/session-choice.constants.ts';

const blankSelection: Selection = {
  repositoryId: '', stage: '', platform: '', variant: '', sourceMode: 'local', ref: '', device: '', androidUser: '', links: [],
};
export const draft: Preflight = { status: 'DRAFT', items: [], planDigest: '' };
export const isRef = (text: string) => refPattern.test(text.trim());
export const isNative = (platform: string): platform is 'android' | 'ios' => platform === 'android' || platform === 'ios';
/** The objective (and, installing, its origin) decides how the code is read. */
export const sourceModeOf = (objective: Objective, origin: Origin): SourceMode => objective === 'dev' || (objective === 'install' && origin === 'file') ? 'local' : 'ref';

/** What the project lets the person choose. */
export function optionsFor(repository: Repository) {
  return {
    stages: orderedStages(repository.manifest.stages),
    platforms: Object.entries(repository.manifest.platforms ?? {})
      .filter(([, config]) => config != null).map(([name]) => name),
    variants: repository.manifest.variants ?? [],
  };
}

function selectDefaults(repository?: Repository, memory: Memory = {}): Selection {
  if (!repository) return { ...blankSelection };
  const { stages, platforms, variants } = optionsFor(repository);
  const last = memory.projects?.[repository.id];
  return {
    repositoryId: repository.id,
    stage: last?.stage && stages.includes(last.stage) ? last.stage : defaultStage(repository.manifest.stages),
    platform: last?.platform && platforms.includes(last.platform) ? last.platform : platforms.includes('web') ? 'web' : platforms[0] ?? '',
    variant: variants[0] ?? '',
    sourceMode: 'local',
    ref: repository.defaultBranch || repository.manifest.defaultBranch || '',
    device: '',
    androidUser: '',
    links: [],
  };
}

export function choose(state: State, action: Action): State {
  if (action.type === 'repository') return { selection: selectDefaults(action.repository, action.memory), preflight: draft };
  if (action.type === 'catalog') {
    const repository = action.repositories.find(item => item.id === state.selection.repositoryId);
    if (!repository) {
      const initial = action.repositories.length === 1 ? action.repositories[0] : action.repositories.find(item => item.id === action.memory.project);
      return { selection: selectDefaults(initial, action.memory), preflight: draft };
    }
    const options = optionsFor(repository);
    const previous = state.selection;
    return {
      selection: {
        ...previous,
        stage: options.stages.includes(previous.stage) ? previous.stage : defaultStage(repository.manifest.stages),
        platform: options.platforms.includes(previous.platform) ? previous.platform : options.platforms[0] ?? '',
        variant: options.variants.includes(previous.variant) ? previous.variant : options.variants[0] ?? '',
      },
      preflight: draft,
    };
  }
  if (action.type === 'options') {
    const options = optionsFor(action.repository), previous = state.selection;
    const stage = options.stages.includes(previous.stage) ? previous.stage : defaultStage(action.repository.manifest.stages);
    const platform = options.platforms.includes(previous.platform) ? previous.platform : options.platforms.includes('web') ? 'web' : options.platforms[0] ?? '';
    const variant = options.variants.includes(previous.variant) ? previous.variant : options.variants[0] ?? '';
    return stage === previous.stage && platform === previous.platform && variant === previous.variant ? state
      : { selection: { ...previous, stage, platform, variant }, preflight: draft };
  }
  if (action.type === 'field') {
    if (action.field === 'sourceMode' && !['local', 'ref'].includes(action.value)) return state;
    return { selection: { ...state.selection, [action.field]: action.value, ...(action.field === 'platform' && action.value !== state.selection.platform ? { device: '' } : {}) }, preflight: draft };
  }
  if (action.type === 'links') return { selection: { ...state.selection, links: action.value }, preflight: draft };
  if (action.type === 'checking') return { ...state, preflight: { ...draft, status: 'CHECKING' } };
  if (action.type === 'report') return { ...state, preflight: action.report };
  return { ...state, preflight: { ...draft, status: 'ERROR', message: action.message } };
}

export const firstChoice = (): State => ({ selection: { ...blankSelection }, preflight: draft });
export const projectChosen = (repository?: Repository): Action => ({ type: 'repository', ...(repository ? { repository } : {}), memory: recall() });

/** The choice as the core reads it. `links` is left out where linked projects do not apply. */
export const intentOf = (selection: Selection, { androidUser = '', links = [] }: { androidUser?: string; links?: Selection['links'] } = {}) => ({
  repositoryId: selection.repositoryId,
  stage: selection.stage,
  platform: selection.platform,
  variant: selection.variant,
  sourceMode: selection.sourceMode,
  ...(selection.sourceMode === 'local' ? {} : { ref: selection.ref.trim() }),
  ...(selection.platform !== 'web' && selection.device ? { device: selection.device } : {}),
  ...(androidUser ? { androidUser } : {}),
  ...(links.length ? { links } : {}),
});
