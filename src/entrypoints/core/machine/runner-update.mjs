import { listSessions } from '../../../contexts/sessions/application/store/session-store.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { LIVE_STATES } from '../../../shared/domain/sessions/states/session-states.constants.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { codeOf } from '../requests/request-failure.mjs';

/** The new version being prepared, and the one ready to be put in place. */
export function createRunnerUpdate(core) {
  let preparedUpdate = null;
  let updateState = { step: 'idle' };

  async function prepare(payload) {
    // Builds in the background; progress and the outcome arrive as update.progress events.
    const updates = await import('../../../contexts/updates/application/updates.mjs');
    const install = await updates.readInstall(), { version } = payload;
    // The same version already being prepared keeps going: asking again changes nothing and must not read as a busy failure.
    if (updates.preparingNow(updateState, version)) return { version, status: 'started' };
    updateState = { version, step: 'starting' };
    const progress = value => { updateState = { version, ...value }; core.window.emit('update.progress', { version, ...value }); };
    void updates.prepareUpdate({ install, version, onProgress: value => { if (value.step !== 'ready') progress(value); } }).then(
      prepared => { preparedUpdate = prepared; progress({ step: 'ready' }); },
      error => progress({ step: 'failed', code: codeOf(error, 'UPDATE_PREPARE_FAILED') }));
    return { version, status: 'started' };
  }

  async function apply(payload, by) {
    // Swaps in the background, like prepare: the outcome arrives as update.progress ('applied' or 'failed'), so no deadline can turn a slow disk into a false error.
    const updates = await import('../../../contexts/updates/application/updates.mjs');
    const install = await updates.readInstall();
    const running = core.sessions.starts.size > 0 || (await listSessions(dataDir)).some(session => LIVE_STATES.has(session.state));
    if (by === 'agent') {
      requireCondition(preparedUpdate, 'UPDATE_NOT_PREPARED');
      core.window.actionApprovals.require('apply_update', payload.confirm, { op: 'apply_update', version: updateState.version });
    }
    const progress = value => { updateState = { version: updateState.version, ...value }; core.window.emit('update.progress', value); };
    void updates.applyUpdate({ preparedApp: preparedUpdate?.preparedApp, install, running }).then(
      done => { preparedUpdate = null; progress({ step: 'applied', installedVersion: done.installedVersion }); },
      error => progress({ step: 'failed', code: codeOf(error, 'UPDATE_APPLY_FAILED') }));
    return { status: 'started' };
  }

  return { prepare, apply, status: () => updateState };
}
