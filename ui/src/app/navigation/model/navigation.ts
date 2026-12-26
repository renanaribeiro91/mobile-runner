import type { Request } from '../../shell/types/app.types';
import type { PageId } from '../constants/pages.constants';
import type { Navigation, NavigationAction } from '../types/navigation.types';

export const firstPage: Navigation = { page: 'new', opened: new Set<PageId>(['new']), focus: null };

/** The same thing asked twice is two requests: the screen answers both. */
const asked = (id: string, current?: Request): Request => ({ id, request: (current?.request ?? 0) + 1 });
const shown = (state: Navigation, page: PageId): Navigation => ({ ...state, page, opened: state.opened.has(page) ? state.opened : new Set(state.opened).add(page) });

/** Where the app is after what was asked: the page in front, together with what it was asked to show. */
export function navigate(state: Navigation, action: NavigationAction): Navigation {
  switch (action.type) {
    case 'page': return shown(state, action.page);
    case 'session': return shown({ ...state, openItem: asked(action.id, state.openItem) }, 'sessions');
    case 'guide': return shown({ ...state, helpGuide: asked(action.id, state.helpGuide) }, 'help');
    case 'newSession': return shown({ ...state, choose: asked(action.id, state.choose) }, 'new');
    case 'requirements': return shown({ ...state, focus: { ...action.focus } }, 'repos');
  }
}
