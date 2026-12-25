import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../../shared/process/execution/idle-deadline.mjs';
import { artifactResponds, assertPortFree, assertPortOwner, httpResponds } from './probes.mjs';
import { createServerProcess } from './server-process.mjs';
import { checkServerRequest, serverCommand, serverEnvironment, serverFolders } from './server-request.mjs';

const PORT_OWNER_GRACE_MS = 3000;
const PORT_OWNER_PAUSE_MS = 100;
const OWNER_ERRORS = ['PORT_OWNER_MISMATCH', 'PORT_OWNER_UNVERIFIED'];
// Readiness is asked often at first, so a quick server is seen at once, and less often while a long compile runs.
const READY_POLL_MIN_MS = 80;
const READY_POLL_MAX_MS = 400;

async function releaseReservation(reservation, port) {
  if (!reservation) return;
  requireCondition(reservation.port === port && reservation.host === '127.0.0.1' && typeof reservation.release === 'function', 'PORT_RESERVATION_INVALID');
  await reservation.release();
}

/**
 * Waits until the address answers and belongs to this server. A cold compile that keeps writing can take minutes:
 * `idleMs` without a line ends the wait, and so does the generous total ceiling.
 */
async function untilReady(server, { port, responds, checkPortOwner, idleMs, ceilingMs, signal }) {
  const begun = Date.now();
  let foreignSince, ownerError, pause = READY_POLL_MIN_MS;
  while (Date.now() - server.lastActivity() < idleMs && Date.now() - begun < ceilingMs) {
    signal?.throwIfAborted();
    if (!await Promise.race([responds(), server.failed])) {
      await Promise.race([delay(pause), server.failed]);
      pause = Math.min(READY_POLL_MAX_MS, Math.round(pause * 1.5));
      continue;
    }
    try {
      await Promise.race([checkPortOwner(port, server.pid()), server.failed]);
      signal?.throwIfAborted();
      return;
    } catch (error) {
      signal?.throwIfAborted();
      if (server.broken()) throw new RunnerError('MFE_START_FAILED', { port });
      // The previous owner of this port may still be closing its listener while it answers: wait for it to
      // leave instead of failing on the first check, but only for a bounded grace period.
      if (!OWNER_ERRORS.includes(error.code) || (foreignSince ??= Date.now()) + PORT_OWNER_GRACE_MS < Date.now()) throw error;
      ownerError = error.code;
      await Promise.race([delay(PORT_OWNER_PAUSE_MS), server.failed]);
    }
  }
  throw new RunnerError(ownerError ?? 'MFE_HTTP_TIMEOUT', { port });
}

/**
 * Starts the project's web server in the session's copy: the command the project declared, or the Angular target found in it.
 * The copy, the dependencies and the configuration are already there. What it answers proves only the server; the app itself is proved by whoever opens it.
 *
 * @returns {Promise<{ port: number, serverUrl: string, remoteUrl?: string, readiness: 'HTTP_READY' | 'REMOTE_HTTP_READY',
 *   appReady: 'UNVERIFIED', completed: Promise<object>, stop: () => Promise<object> }>}
 */
export async function startWebServer({ manifest, sessionRoot, workspace, nodePath, npmCliPath, stage, port = manifest?.devServer?.port,
  portReservation, env = {}, signal, idleMs = 30000, ceilingMs = LONG_OPERATION_CEILING_MS, onEvent, onSpawned, onStarted, command, readyPath = '/', outputPath, checkPortOwner = assertPortOwner }) {
  signal?.throwIfAborted();
  const request = { manifest, stage, command, port, env, readyPath, outputPath, idleMs, nodePath, npmCliPath };
  checkServerRequest(request);
  const folders = await serverFolders({ sessionRoot, workspace, nodePath, command });
  signal?.throwIfAborted();
  await releaseReservation(portReservation, port);
  await assertPortFree(port);
  const childEnv = await serverEnvironment(request, folders.root);
  const { file, args, serverUrl, remoteUrl } = await serverCommand(request, folders);
  signal?.throwIfAborted();

  const server = await createServerProcess({ root: folders.root, nodePath, env, port, onEvent, onStarted });
  const abort = () => { void server.stop(); };
  signal?.addEventListener('abort', abort, { once: true });
  void server.completed.then(() => signal?.removeEventListener('abort', abort));
  // A declared output is only announced once its address answers with the artifact, not with the app's fallback page.
  const responds = async () => command ? await httpResponds(port, readyPath) && (!outputPath || await artifactResponds(remoteUrl)) : artifactResponds(remoteUrl);
  try {
    await onSpawned?.({ guardianPid: server.guardianPid });
    signal?.throwIfAborted();
    await server.start({ file, args, workspace: folders.work, env: childEnv });
    await untilReady(server, { port, responds, checkPortOwner, idleMs, ceilingMs, signal });
    // A remote has no page to render.
    return { port, serverUrl, ...(remoteUrl ? { remoteUrl } : {}), readiness: command && !outputPath ? 'HTTP_READY' : 'REMOTE_HTTP_READY',
      appReady: 'UNVERIFIED', completed: server.completed, stop: server.stop };
  } catch (error) {
    const result = await server.stop();
    if (result.cleanupFailed) throw new RunnerError('PROCESS_STOP_FAILED');
    signal?.throwIfAborted();
    throw error;
  }
}
