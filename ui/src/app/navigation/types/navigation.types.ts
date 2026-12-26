import type { RequirementsFocus } from '../../../features/requirements/tools/types/prerequisites.types';
import type { Request } from '../../shell/types/app.types';
import type { PageId } from '../constants/pages.constants';

export type Navigation = {
  page: PageId;
  /** A screen is loaded the first time it is opened, then stays mounted so its state survives navigation. */
  opened: ReadonlySet<PageId>;
  /** What one screen asked another to show: the project of a new session, a session, a guide, and the requirement to look at. */
  choose?: Request; openItem?: Request; helpGuide?: Request; focus: RequirementsFocus | null;
};
export type NavigationAction = { type: 'page'; page: PageId } | { type: 'session' | 'guide' | 'newSession'; id: string } | { type: 'requirements'; focus: RequirementsFocus };
