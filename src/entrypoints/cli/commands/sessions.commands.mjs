import { setTimeout as delay } from 'node:timers/promises';
import { createShares } from '../../../contexts/device-route/application/share.mjs';
import { createLogStore } from '../../../contexts/observation/infrastructure/logs/storage/log-store.mjs';
import { listSessions, readSession } from '../../../contexts/sessions/application/session-store.mjs';
import { reconcileOrphanSessions } from '../../../contexts/sessions/application/session-recovery.mjs';
import { stopSession } from '../../../contexts/sessions/application/session-stop.mjs';
import { createSessionCoordinator } from '../../../contexts/sessions/application/start-session.mjs';
import { getSettings } from '../../../contexts/settings/infrastructure/settings.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { planner } from '../../shared/planner.mjs';
import { sessionIntent } from '../arguments.mjs';
import { followLogs } from '../follow-logs.mjs';
import { DIGEST } from '../../../shared/domain/values/digests.constants.mjs';

/** The sessions: planned, started, followed and stopped. */
export const sessionsCommands = {
  'session.list': async () => ({ sessions: await listSessions(dataDir) }),
  'session.stop': async options => { requireCondition(typeof options.session === 'string', 'ARGUMENT_INVALID'); return stopSession(dataDir, options.session); },
  'session.plan': async options => planner(await sessionIntent(options)),
  'session.start': async (options, { signal, onEvent }) => {
    requireCondition(DIGEST.test(options['plan-digest'] ?? ''), 'ARGUMENT_INVALID');
    const intent = await sessionIntent(options);
    // Dry-run checks only CLI inputs. Real preflight can materialize temporary state and
    // Start verifies the digest; neither operation may happen in a no-write dry-run.
    if (options['dry-run']) return { status: 'NOT_RUN', reason: 'DRY_RUN', preflight: 'NOT_VERIFIED' };
    await reconcileOrphanSessions(dataDir);
    const coordinator = createSessionCoordinator({ planner });
    const { stop, ...session } = await coordinator.start(intent, { planDigest: options['plan-digest'], signal });
    await onEvent?.(session);
    // LAN exposure only on explicit --share; it ends with the session.
    const shares = createShares();
    try {
      if (options.share) {
        try { await onEvent?.({ share: await shares.start(session, () => coordinator.get(session.id)?.state === 'RUNNING') }); }
        catch (error) { await stop(); throw error; }
      }
      // Hold the session until Ctrl-C or until the dev server leaves RUNNING.
      while (!signal?.aborted && coordinator.get(session.id)?.state === 'RUNNING') {
        await delay(1000, undefined, { signal }).catch(() => {});
      }
    } finally { await shares.stopAll(); }
    return coordinator.get(session.id)?.state === 'RUNNING' ? stop() : coordinator.get(session.id);
  },
  logs: async (options, { signal, onEvent }) => {
    const session = await readSession(dataDir, options.session);
    // Sessions v1 (session.json) have no sanitized log store; never follow or read them.
    requireCondition(session.state.schemaVersion !== 1, 'LOG_QUERY_INVALID');
    requireCondition(!options.channel || ['runner', 'build', 'console', 'http', 'analytics', 'android', 'ios'].includes(options.channel), 'LOG_CHANNEL_INVALID');
    requireCondition(!options.severity || ['trace', 'debug', 'info', 'warn', 'error', 'fatal'].includes(options.severity), 'LOG_QUERY_INVALID');
    const limit = options.limit === undefined ? 1000 : Number(options.limit);
    requireCondition(Number.isSafeInteger(limit) && limit >= 1 && limit <= 1000, 'LOG_QUERY_INVALID');
    const { logMaxBytes } = await getSettings();
    if (options.follow) return followLogs({
      sessionRoot: session.root, sessionId: options.session, channel: options.channel,
      severity: options.severity, limit, maxBytes: logMaxBytes, signal,
      emit: onEvent ?? (event => process.stdout.write(JSON.stringify(event) + '\n')),
    });
    const store = createLogStore({ sessionRoot: session.root, sessionId: options.session, maxBytes: logMaxBytes });
    try { return { events: await store.query({ channel: options.channel, severity: options.severity, limit }) }; }
    finally { await store.close(); }
  },
};
