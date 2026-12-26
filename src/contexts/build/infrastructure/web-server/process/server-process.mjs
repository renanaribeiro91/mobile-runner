import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { processIdentity } from '../../../../../shared/files/locks/process-identity.mjs';
import { killOwnedGroup } from '../../../../../shared/process/termination/owned-group.mjs';
import { spawnGuardian } from '../../../../../shared/process/termination/spawn-guardian.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { createServerLog } from '../log/server-log.mjs';

/**
 * The project's server under its guardian: starts, reports what it writes and never outlives the session.
 * Its output can hold secrets even without a recognizable key name: only the guardian's own messages cross to the Runner.
 */
export async function createServerProcess({ root, nodePath, env, port, onEvent, onStarted }) {
  const guardian = await spawnGuardian({ nodePath, cwd: root, env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
  const started = Promise.withResolvers(), buildFailed = Promise.withResolvers(), completed = Promise.withResolvers();
  // Observed even when a failure at the start races the process's exit.
  for (const { promise } of [buildFailed, completed]) promise.catch(() => {});
  let exit, failure, pid, identity, stopRequested = false, finished = false, lastActivity = Date.now();

  const askStop = () => { if (guardian.connected) guardian.send({ type: 'stop' }); };
  const log = createServerLog({ root, env, onBuildFailed: () => buildFailed.reject(new RunnerError('MFE_BUILD_FAILED', { port })),
    onWriteFailed: () => { failure = 'MFE_LOG_WRITE_FAILED'; askStop(); } });

  async function identified(message) {
    pid = message.pid;
    identity = processIdentity(pid).catch(() => null);
    if (!await identity) {
      // Not a stop the person asked for: a server that died before it could be identified still gets its exit logged.
      askStop();
      const outcome = await completed.promise;
      if (outcome.cleanupFailed) throw new RunnerError('PROCESS_STOP_FAILED');
      if (exit?.code != null && exit.code !== 0) throw new RunnerError('MFE_START_FAILED', { port });
      throw new RunnerError('PROCESS_OWNERSHIP_UNVERIFIED');
    }
    await onStarted?.({ pid, guardianPid: guardian.pid });
  }

  function wrote({ type, stream, bytes, lines }) {
    lastActivity = Date.now();
    if (!['stdout', 'stderr'].includes(stream)) return;
    if (type === 'diagnostic') { log.write(stream, lines); return; }
    if (!Number.isSafeInteger(bytes) || bytes <= 0) return;
    try { void Promise.resolve(onEvent?.({ type: 'output', stream, bytes })).catch(() => {}); }
    catch { /* Never emit process text or credentials. */ }
  }

  function outcomeOf(code) {
    const failed = failure || exit?.cleanupFailed || !exit || code !== 0 || (!stopRequested && exit.code !== 0);
    return { code: exit?.code ?? code, signal: exit?.signal ?? null, status: failed ? 'FAILED' : stopRequested ? 'STOPPED' : 'EXITED',
      cleanupFailed: Boolean(exit?.cleanupFailed || failure === 'PROCESS_STOP_FAILED' || (!exit && !pid)), ...(failure ? { reason: failure } : {}) };
  }

  guardian.on('message', message => {
    if (message?.type === 'started') identified(message).then(started.resolve, started.reject);
    else if (message?.type === 'exit') exit = message;
    else if (message?.type === 'output' || message?.type === 'diagnostic') wrote(message);
  });
  guardian.once('error', error => { failure = error.code ?? 'GUARDIAN_ERROR'; });
  guardian.once('close', async code => {
    finished = true;
    await log.flush();
    if (exit && !stopRequested) await log.exited(exit);
    try { await log.close(); } catch { failure = 'MFE_LOG_WRITE_FAILED'; }
    if (pid && !exit) {
      try { await killOwnedGroup(pid, await identity); }
      catch { failure = 'PROCESS_STOP_FAILED'; }
    }
    completed.resolve(outcomeOf(code));
  });

  const ended = completed.promise.then(({ code, signal }) => { throw new RunnerError('MFE_START_FAILED', { port, exitCode: code, exitSignal: signal, explained: log.explained() }); });
  const failed = Promise.race([buildFailed.promise, ended]);
  failed.catch(() => {});

  return {
    guardianPid: guardian.pid,
    pid: () => pid,
    lastActivity: () => lastActivity,
    broken: () => Boolean(failure || finished),
    completed: completed.promise,
    /** Rejects as soon as the server can no longer become ready: its build failed or it ended. */
    failed,
    async start(command) {
      guardian.send({ type: 'start', ...command });
      await Promise.race([started.promise, failed]);
      lastActivity = Date.now();
    },
    stop() {
      if (!finished && !stopRequested) { stopRequested = true; askStop(); }
      return completed.promise;
    },
  };
}
