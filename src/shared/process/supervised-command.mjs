import { RunnerError } from '../domain/errors.mjs';
import { createOutputBlocks } from './output-blocks.mjs';
import { spawnGuardian } from './spawn-guardian.mjs';
import { resolveBinary } from './resolve-binary.mjs';
import { dataDir } from '../files/paths.mjs';
import { createIdleDeadline, LONG_OPERATION_CEILING_MS } from './idle-deadline.mjs';
import { windowsChildEnv } from '../../contexts/toolchain/infrastructure/toolchains.mjs';
/** Reuses the existing web adapter's IPC guardian: disconnect tears down the owned process group. */
const DEFAULT_IDLE_MS = 30 * 60 * 1000;
const NPM_CODE = /^npm (?:error|ERR!) code ([A-Z][A-Z0-9_]{1,60})$/;
export async function supervisedCommand({ file, args, cwd, workspaceRoot = cwd, env, signal, idleMs = DEFAULT_IDLE_MS, ceilingMs = LONG_OPERATION_CEILING_MS, onEvent, nodePath }) {
  signal?.throwIfAborted();
  const guardian = await spawnGuardian({ nodePath: nodePath ?? await resolveBinary('node'), cwd, env: { ...windowsChildEnv(), MR_DATA_DIR: dataDir, PATH: process.env.PATH ?? '' } });
  let exit, failure, stopped = false;
  let writes = Promise.resolve();
  const stop = () => { stopped = true; if (guardian.connected) guardian.send({ type: 'stop' }); };
  // A step that keeps writing can take as long as it needs: silence for `idleMs` ends it, and so does the generous total ceiling (a process that prints forever).
  const timedOut = () => { failure = 'STEP_TIMEOUT'; stop(); };
  const idle = createIdleDeadline(idleMs, timedOut, { ceilingMs, onCeiling: timedOut });
  const blocks = createOutputBlocks({ secretValues: Object.values(env), workspace: workspaceRoot,
    emit: block => {
      // npm's error code follows the block that printed it, so a reader sees the text first.
      const codes = block.lines.flatMap(line => { const found = NPM_CODE.exec(line.trim()); return found ? [`NPM_${found[1]}`] : []; });
      writes = writes.then(async () => { await onEvent?.({ code: 'STEP_DIAGNOSTIC', ...block }); for (const code of codes) await onEvent?.({ code }); })
        .catch(() => { failure = 'STEP_LOG_FAILED'; stop(); });
    } });
  const done = new Promise((resolve, reject) => {
    guardian.on('message', message => {
      if (message.type === 'output' || message.type === 'diagnostic') idle.touch();
      if (message.type === 'exit') exit = message;
      if (message.type === 'diagnostic' && Array.isArray(message.lines)) {
        for (const line of message.lines) {
          blocks.push(message.stream, line);
        }
      }
      if (message.type === 'output' && Number.isSafeInteger(message.bytes)) {
        writes = writes.then(() => onEvent?.({ code: 'STEP_OUTPUT_REDACTED', bytes: message.bytes, stream: message.stream }))
          .catch(() => { failure = 'STEP_LOG_FAILED'; stop(); });
      }
    });
    guardian.once('error', () => { failure = 'STEP_PROCESS_FAILED'; });
    guardian.once('close', async code => {
      idle.clear(); blocks.flush(); signal?.removeEventListener('abort', stop); await writes;
      if (failure || !exit || exit.cleanupFailed || (!stopped && (code !== 0 || exit.code !== 0))) reject(new RunnerError(failure ?? 'STEP_PROCESS_FAILED', { exitCode: exit?.code, cleanupFailed: !exit || Boolean(exit.cleanupFailed) }));
      else if (signal?.aborted) reject(new RunnerError('CANCELLED'));
      else resolve({ exitCode: exit.code, cleanupVerified: true });
    });
  });
  signal?.addEventListener('abort', stop, { once: true });
  guardian.send({ type: 'start', file, args, workspace: cwd, env });
  if (signal?.aborted) stop();
  return done;
}
