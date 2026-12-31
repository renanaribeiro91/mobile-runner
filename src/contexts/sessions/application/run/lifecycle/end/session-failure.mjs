import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { sessionLogStore } from '../../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { failureHints, failureMessage } from '../../../../domain/end/failure-message.mjs';
import { CODE } from './session-failure.constants.mjs';

const codeOf = error => CODE.test(error?.code ?? '') ? error.code : 'SESSION_START_FAILED';
const stopAsked = entry => entry.stopRequested || entry.controller.signal.aborted;

/** Ends a start that did not reach the app: says why, closes what it opened and leaves the session in its final state. */
export function createSessionFailure({ closeRoutes, finalizeStop, phase, release, removeInstalledApp, setState, settleDeviceBoot, stepToolCause }) {
  async function explain(entry, error) {
    // The failing tool's own error lines, so the log shows what to fix in the project, not only the Runner's sentence.
    if (Array.isArray(error?.details?.output) && error.details.output.length) {
      const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
      await store.append({ channel: 'build', severity: 'error', code: error.code, source: error.details.source, lines: error.details.output, ts: new Date().toISOString() })
        .finally(() => store.close()).catch(() => {});
    }
    // One failure, one error line: the catalog sentence (with the cause) is written when the session fails, so a code without a specific hint adds nothing here.
    if (!failureHints[error?.code] && errorMessages[error?.code]) return;
    entry.failureLogged = error?.code;
    await phase(entry, codeOf(error), failureMessage(error), 'error').catch(() => {});
  }

  async function failWithoutStopping(entry) {
    entry.cleanupUncertain = true;
    await setState(entry, 'FAILED', { reason: 'PROCESS_STOP_FAILED' });
  }

  async function stopServer(entry) {
    if (!entry.process) return;
    try { requireCondition((await entry.process.stop())?.status !== 'FAILED', 'PROCESS_STOP_FAILED'); }
    catch {
      await failWithoutStopping(entry);
      throw new RunnerError('PROCESS_STOP_FAILED');
    }
  }

  return async function endFailedStart(entry, error) {
    if (!stopAsked(entry)) await explain(entry, error);
    entry.serverAbort?.abort();
    await entry.serving?.then(launched => { entry.process ??= launched; }, () => {});
    await settleDeviceBoot(entry);
    if (entry.state.ownsProcesses && !entry.state.processOwner && !entry.process && !entry.spawned) entry.state = { ...entry.state, ownsProcesses: false };
    if (error?.code === 'PROCESS_STOP_FAILED') return failWithoutStopping(entry);
    if (stopAsked(entry)) return finalizeStop(entry);
    await closeRoutes(entry);
    await stopServer(entry);
    await removeInstalledApp(entry).catch(() => {});
    await release(entry).catch(() => { entry.cleanupUncertain = true; });
    const known = error?.details?.cause ?? error?.details?.conflict;
    const cause = typeof known === 'string' ? known : await stepToolCause(entry);
    await setState(entry, 'FAILED', { reason: codeOf(error), ...(cause ? { reasonDetail: cause } : {}) });
  };
}
