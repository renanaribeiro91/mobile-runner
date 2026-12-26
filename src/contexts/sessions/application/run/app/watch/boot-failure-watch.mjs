import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { rememberPackagedPhone } from '../../../../../installs/infrastructure/packaged-phones.mjs';
import { bootWarning, consoleCause, webCryptoFailure } from '../../../../../observation/domain/logs/failures/boot-failure.mjs';
import { failureMessage } from '../../../../domain/end/failure-message.mjs';

/** What the app's console says when it cannot boot, and the one cause the Runner fixes itself: no secure context on a physical iPhone. */
export function createBootFailureWatch({ launchLinked, root, runnerNote, stop }) {
  /** An app stuck on its splash says why in its console: a native plugin that the installed app does not have, or a failed bootstrap. Each is explained once, as a warning of the session, with the action. */
  async function explainBootFailure(entry, log) {
    if (log.severity === 'error' || log.severity === 'fatal') { entry.lastConsoleError = String(log.message).slice(0, 240); entry.lastConsoleCause = consoleCause(log); }
    const warning = bootWarning(log, (entry.bootWarned ??= new Set()), (() => { try { return new URL(entry.pageUrl).origin; } catch { return ''; } })());
    if (warning) await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: warning.code, message: warning.message, ts: new Date().toISOString() });
    if (entry.pageSecure === false && webCryptoFailure(log)) void runPackaged(entry);
  }

  // The Runner's address on a physical iPhone is plain HTTP, which is no secure context: an app that needs WebCrypto fails there. The session is made again with the app packaged (its own secure origin), and so is every later one on this phone.
  async function runPackaged(entry) {
    if (!entry.liveDevice || !entry.liveProxy || entry.packagedSwitch || entry.stopRequested || entry.install) return;
    entry.packagedSwitch = true;
    const note = (severity, code, message) => runnerNote(entry, severity, code, message);
    try {
      await rememberPackagedPhone(root, entry.state.repositoryId, entry.liveDevice);
      if (entry.stopRequested) return;
      await note('info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
      await stop(entry.id, { restarting: true });
      if (entry.stopAsked) return;
      await launchLinked(entry.state.intent);
    } catch (error) { await note('warn', 'APP_PACKAGED_RESTART_FAILED', `${errorMessages.APP_PACKAGED_RESTART_FAILED} ${failureMessage(error)}`); }
  }

  return { explainBootFailure };
}
