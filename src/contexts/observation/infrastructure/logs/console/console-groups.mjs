import { MAX_DEPTH, TITLE_CHARS } from './console-groups.constants.mjs';

/**
 * Console groups as DevTools shows them: a group line opens a level, the lines after it belong to it until the matching end, and an end is never a line.
 * Each line carries the titles of the groups it is inside (`detail.group.path`); the line that opens one also says whether it starts collapsed.
 * One per session, whatever the origin of the console.
 */
export function createConsoleGroups() {
  /** @type {string[]} */
  let open = [];
  /** Groups opened deeper than the limit: they are not shown as levels, but their ends are counted so the others close in the right place. */
  let over = 0;
  return {
    /** A page loaded again: its groups are gone. */
    reset() { open = []; over = 0; },
    /** @param {{ message: string, detail?: object }} log @param {{ group?: string }} event @returns the log with its group, or null when the event only closed one */
    take(log, event) {
      if (event.group === 'end') { if (over) over--; else open = open.slice(0, -1); return null; }
      if (event.group) {
        if (open.length >= MAX_DEPTH) { over++; return { ...log, detail: { ...log.detail, group: { path: open } } }; }
        const title = log.message.split('\n', 1)[0].trim().slice(0, TITLE_CHARS);
        open = [...open, title];
        return { ...log, detail: { ...log.detail, group: { path: open, ...(event.group === 'collapsed' ? { collapsed: true } : {}), start: true } } };
      }
      return open.length ? { ...log, detail: { ...log.detail, group: { path: open } } } : log;
    },
  };
}
