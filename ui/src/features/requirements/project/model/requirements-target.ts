import { hostPlatforms } from '../../../../shared/platforms/model/platform-labels';
import { lastChoice } from '../../../../shared/memory/model/last-choice';
import { firstRunnable, orderedStages } from '../../../../shared/stages/model/stages';
import type { Cells } from '../../../../shared/stages/types/stages.types';
import type { RequirementsFocus } from '../../tools/types/prerequisites.types';
import type { Repository } from '../types/project-requirements.types';

/** The environment, platform and variant the verification is about. `nothingRuns`: the file configures no combination at all on this computer. */
export function requirementsTarget(repository: Repository, chosen: RequirementsFocus | null, availability: Cells | undefined) {
  const { stages, platforms, variants } = repository.manifest;
  const remembered = lastChoice(repository.id);
  const variant = chosen?.variant ?? variants[0] ?? '';
  const available = hostPlatforms(platforms);
  const runs = (stage?: string, platform?: string) => Boolean(stage && platform && stage in stages && available.includes(platform) && (!availability || availability[variant]?.[stage]?.[platform]?.available));
  // What the person asked to see wins; otherwise the last choice if it still runs, else the first combination the contract configures.
  const runnable = firstRunnable(availability, variant, available.includes('web') ? ['web', ...available.filter(name => name !== 'web')] : available);
  // Nothing in the file runs anywhere yet: that is the one true fact to show, not a list of every combination left out.
  const nothingRuns = Boolean(availability) && !runnable && !chosen?.stage;
  const pick = chosen?.stage ? { stage: chosen.stage, platform: chosen.platform } : runs(remembered.stage, remembered.platform) ? remembered : runnable;
  const stage = pick?.stage && pick.stage in stages ? pick.stage : orderedStages(stages)[0] || '';
  const platform = pick?.platform && available.includes(pick.platform) ? pick.platform : (available.includes('web') ? 'web' : available[0]) || 'web';
  return { stage, platform, variant, nothingRuns };
}
