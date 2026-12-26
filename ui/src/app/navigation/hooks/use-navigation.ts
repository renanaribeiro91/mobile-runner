import { useEffect, useState } from 'react';
import type { RequirementsFocus } from '../../../features/requirements/tools/types/prerequisites.types';
import { listenToTasks } from '../../../shared/window/model/window-tasks';
import type { PageId } from '../constants/pages.constants';
import type { Request } from '../../shell/types/app.types';

const asked = (id: string) => (current?: Request): Request => ({ id, request: (current?.request ?? 0) + 1 });

/** Which page is in front, which were already opened and what one screen asked another to show. */
export function useNavigation() {
  const [page, setPage] = useState<PageId>('new');
  // A screen is loaded the first time it is opened, then stays mounted so its state survives navigation.
  const [opened, setOpened] = useState<ReadonlySet<PageId>>(new Set());
  useEffect(() => { setOpened(current => current.has(page) ? current : new Set(current).add(page)); }, [page]);
  const [choose, setChoose] = useState<Request>();
  const [openItem, setOpenItem] = useState<Request>();
  const [helpGuide, setHelpGuide] = useState<Request>();
  const [focus, setFocus] = useState<RequirementsFocus | null>(null);

  const openSession = (id: string) => { setOpenItem(asked(id)); setPage('sessions'); };
  const openGuide = (file: string) => { setHelpGuide(asked(file)); setPage('help'); };
  const openRequirements = (next: RequirementsFocus) => { setFocus({ ...next }); setPage('repos'); };
  const newSessionFor = (id: string) => { setChoose(asked(id)); setPage('new'); };
  // The agent asks for something only a screen here can do: that screen opens and answers.
  useEffect(() => listenToTasks((task, payload) => {
    if (task === 'mirror') setPage('mirror');
    else if (typeof payload.sessionId === 'string') { setOpenItem(asked(payload.sessionId)); setPage('sessions'); }
  }), []);
  return { page, setPage, opened, choose, openItem, helpGuide, focus, openSession, openGuide, openRequirements, newSessionFor };
}
