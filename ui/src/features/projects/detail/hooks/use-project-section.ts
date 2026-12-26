import { useState } from 'react';
import type { ConfigureTarget } from '../../../requirements/project/types/project-requirements.types';
import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';
import type { Place } from '../types/project-detail.types';

/** The section in front, the environment chosen in it and the variable to look at. Another screen may ask for one of this project's items: it is answered once, then the choice is the person's. */
export function useProjectSection(id: string, focus: RequirementsFocus | null) {
  const [place, setPlace] = useState<Place>({ section: 'overview', stage: '' });
  const [answered, setAnswered] = useState<RequirementsFocus | null>(null);
  const configure = ({ tab, stage, key }: ConfigureTarget) => setPlace(current => ({ section: tab === 'values' ? 'variables' : tab, stage: stage || current.stage, key }));
  if (focus !== answered) {
    setAnswered(focus);
    if (focus?.kind === 'project' && focus.repositoryId === id && focus.tab) configure({ tab: focus.tab, stage: focus.stage, key: focus.key });
  }
  return { ...place, configure, show: (section: Place['section']) => setPlace(current => ({ ...current, section })), pickStage: (stage: string) => setPlace(current => ({ ...current, stage, key: undefined })) };
}
