import { useEffect, useReducer } from 'react';
import type { RequirementsFocus } from '../../../features/requirements/tools/types/prerequisites.types';
import { listenToTasks } from '../../../shared/window/model/window-tasks';
import type { PageId } from '../constants/pages.constants';
import { firstPage, navigate } from '../model/navigation';

/** Which page is in front, which were already opened and what one screen asked another to show. */
export function useNavigation() {
  const [state, dispatch] = useReducer(navigate, firstPage);
  // The agent asks for something only a screen here can do: that screen opens and answers.
  useEffect(() => listenToTasks((task, payload) => {
    if (task === 'mirror') dispatch({ type: 'page', page: 'mirror' });
    else if (typeof payload.sessionId === 'string') dispatch({ type: 'session', id: payload.sessionId });
  }), []);
  return { ...state,
    setPage: (page: PageId) => dispatch({ type: 'page', page }),
    openSession: (id: string) => dispatch({ type: 'session', id }),
    openGuide: (file: string) => dispatch({ type: 'guide', id: file }),
    openRequirements: (focus: RequirementsFocus) => dispatch({ type: 'requirements', focus }),
    newSessionFor: (id: string) => dispatch({ type: 'newSession', id }) };
}
