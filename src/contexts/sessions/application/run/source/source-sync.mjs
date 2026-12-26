import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { sessionLogStore } from '../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { dirtyPaths } from '../../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { isSecretPath } from '../../../../source/infrastructure/git/sources/git-sources.mjs';
import { startLiveSync } from '../../../../source/infrastructure/live-sync/live-sync.mjs';

/** What the log says when the folder sync cannot follow an edit: the change that needs a new start, the file it could not apply, the branch that changed. Nothing is dropped silently. */
export function liveIssueNotice({ eventCode, relative }) {
  if (eventCode === 'LIVE_SOURCE_BRANCH_CHANGED') return { code: eventCode, message: 'A pasta do projeto mudou de branch: o app continua na branch em que a sessão começou. Inicie de novo para usar a nova.' };
  const code = Object.hasOwn(errorMessages, eventCode) ? eventCode : 'LIVE_SYNC_FAILED';
  return { code, message: `${relative && !isSecretPath(relative) ? `${relative}: ` : ''}${errorMessages[code]}` };
}

/** Edits in the project's folder reach the session's copy. */
export function createSourceSync() {
  // Working-copy mode: edits in the local source reach the isolated workspace, and the dev server reloads.
  async function startSourceSync(entry, intent, { repository, source }) {
    if (intent.sourceMode !== 'local') return;
    entry.live = await startLiveSync({ sourceRoot: repository.checkoutPath, sessionRoot: entry.root,
      workspaceDir: 'workspace', excludes: ['node_modules', 'dist', '.angular', '.git'], expectedGit: source,
      onIssue: async event => {
        const notice = liveIssueNotice(event);
        const key = `${notice.code}|${event.relative ?? ''}`;
        if ((entry.liveNotified ??= new Set()).has(key)) return;
        entry.liveNotified.add(key);
        await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn', ...notice, ts: new Date().toISOString() }).catch(() => {});
      } });
    // The workspace starts from the commit: what the folder already holds beyond it (edited and new files) goes in before the project's scripts run,
    // as in CI, so what they generate from it (an environment file filled from the variables) is never overwritten by the folder's copy. Never a secret file (`isSecretPath`).
    const pending = await dirtyPaths(repository.checkoutPath, 500).catch(() => null);
    if (!pending) await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn', code: 'LIVE_SOURCE_DIRTY_UNREAD',
      message: 'O Runner não conseguiu ler as alterações sem commit que já estavam na pasta. O app começa no último commit e passa a acompanhar o que você salvar daqui em diante.', ts: new Date().toISOString() }).catch(() => {});
    for (const relative of pending ?? []) {
      if (isSecretPath(relative) || !entry.live) continue;
      await entry.live.reconcile(relative).catch(error => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn',
        ...liveIssueNotice({ eventCode: error?.code, relative }), ts: new Date().toISOString() }).catch(() => {}));
    }
  }

  return { startSourceSync };
}
