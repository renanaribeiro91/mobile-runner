// @ts-check
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

// What git rewrites in its folder when the checkout's commit or branch changes: checkout, commit, pull, merge, reset. The index and lock files are left out.
const GIT_SIGNALS = new Set(['HEAD', 'ORIG_HEAD', 'FETCH_HEAD', 'MERGE_HEAD', 'COMMIT_EDITMSG', 'packed-refs']);

/** The repository's own git folder and the one its branches live in (they differ in a linked worktree). */
export async function gitFolders(/** @type {string} */ checkoutPath) {
  const dotGit = path.join(checkoutPath, '.git');
  if ((await stat(dotGit)).isDirectory()) return { gitDir: dotGit, commonDir: dotGit };
  const gitDir = path.resolve(checkoutPath, /^gitdir:\s*(.+)$/m.exec(await readFile(dotGit, 'utf8'))?.[1].trim() ?? '');
  const common = await readFile(path.join(gitDir, 'commondir'), 'utf8').catch(() => '');
  return { gitDir, commonDir: common.trim() ? path.resolve(gitDir, common.trim()) : gitDir };
}

/**
 * Tells when a registered project's folder changes what the Runner reads from it: its branch or commit (checkout, pull, commit)
 * or its project file. Each project is watched from the first time it is asked for until it is removed; a burst of changes is one call.
 * @param {{ notify: (repositoryId: string) => void, watchImpl?: typeof watch, debounceMs?: number }} deps
 */
export function createProjectWatch({ notify, watchImpl = watch, debounceMs = 150 }) {
  /** @type {Map<string, { close: () => void }>} */
  const watched = new Map();
  return {
    has: (/** @type {string} */ repositoryId) => watched.has(repositoryId),
    /** @param {string} repositoryId @param {string} checkoutPath @param {string} contractFile path of the project file inside the folder */
    async add(repositoryId, checkoutPath, contractFile) {
      if (watched.has(repositoryId)) return;
      /** @type {import('node:fs').FSWatcher[]} */
      const handles = [];
      /** @type {NodeJS.Timeout | undefined} */
      let timer;
      const entry = { close: () => { clearTimeout(timer); for (const handle of handles) handle.close(); } };
      watched.set(repositoryId, entry);
      const changed = () => { clearTimeout(timer); timer = setTimeout(() => notify(repositoryId), debounceMs); };
      const open = (/** @type {string} */ target, /** @type {{ recursive?: boolean }} */ options, /** @type {(name: string) => boolean} */ accept) => {
        try {
          const handle = watchImpl(target, { ...options, persistent: false }, (_event, name) => { if (accept(String(name ?? ''))) changed(); });
          handle.on('error', () => {});
          handles.push(handle);
        } catch { /* a folder that cannot be watched is read again when the window comes back */ }
      };
      const folders = await gitFolders(checkoutPath).catch(() => null);
      if (watched.get(repositoryId) !== entry) return;
      if (folders) {
        open(folders.gitDir, {}, name => GIT_SIGNALS.has(name));
        if (folders.commonDir !== folders.gitDir) open(folders.commonDir, {}, name => name === 'packed-refs');
        open(path.join(folders.commonDir, 'refs', 'heads'), { recursive: true }, name => !name.endsWith('.lock'));
      }
      open(path.dirname(path.join(checkoutPath, contractFile)), {}, name => name === path.basename(contractFile));
    },
    /** @param {string} repositoryId */
    remove(repositoryId) { watched.get(repositoryId)?.close(); watched.delete(repositoryId); },
  };
}
