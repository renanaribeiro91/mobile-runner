import { randomUUID } from 'node:crypto';
import { runFlow } from '../../contexts/devices/application/device-flow.mjs';
import { createKnownPaths } from '../../contexts/devices/application/known-paths.mjs';
import { withNotice } from '../../contexts/devices/domain/known-screens.mjs';
import { createKnownScreensStore } from '../../contexts/devices/infrastructure/known-screens-store.mjs';
import { findRepository } from '../../contexts/projects/application/catalog.mjs';
import { RunnerError } from '../../shared/domain/errors.mjs';
import { dataDir } from '../../shared/files/paths.mjs';

/** What is remembered of each project's screens: saved paths and the notices the agent may close. */
export function createKnownScreens(core) {
  const store = createKnownScreensStore(dataDir);
  const told = { read: store.read, update: async (project, change) => { const known = await store.update(project, change); core.window.emit('screens.changed', { repositoryId: project }); return known; } };
  const paths = createKnownPaths({ store: told });
  const projectOf = sessionId => core.sessions.coordinator.get(sessionId)?.repositoryId;
  const CHANGES = {
    notice_add: ({ see, tap }) => known => withNotice(known, { id: randomUUID(), see, tap }),
    notice_on: ({ id }) => known => switched(known, id, true),
    notice_off: ({ id }) => known => switched(known, id, false),
    notice_remove: ({ id }) => known => without(known, 'notices', item => item.id === id),
    path_remove: ({ name }) => known => without(known, 'paths', item => item.name === name),
  };

  return {
    forget: store.forget,
    read: async project => { await findRepository(dataDir, project); return store.read(project); },
    change: async ({ repositoryId, op, ...args }) => { await findRepository(dataDir, repositoryId); return told.update(repositoryId, CHANGES[op](args)); },
    /** The notices that are on for the project of a session. */
    noticesOf: async sessionId => { const project = projectOf(sessionId); return project ? (await store.read(project).catch(() => ({ notices: [] }))).notices.filter(notice => notice.on) : []; },
    /** A set of steps, a set of steps to keep, or a place whose path is kept. */
    flow(sessionId, control, { steps, saveAs, goTo }) {
      if (!goTo && !saveAs) return runFlow(control, steps);
      const project = projectOf(sessionId);
      if (!project) throw new RunnerError('PATH_UNKNOWN', { reason: 'Esta sessão não é de um projeto cadastrado.' });
      return goTo ? paths.goTo(project, control, goTo) : paths.learn(project, control, steps, saveAs);
    },
  };
}

const gone = () => { throw new RunnerError('KNOWN_SCREEN_GONE'); };
const switched = (known, id, on) => known.notices.some(item => item.id === id) ? { ...known, notices: known.notices.map(item => item.id === id ? { ...item, on } : item) } : gone();
const without = (known, list, chosen) => known[list].some(chosen) ? { ...known, [list]: known[list].filter(item => !chosen(item)) } : gone();
