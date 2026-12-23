import { killOwnedGroup } from '../../../shared/process/owned-group.mjs';
import { resolveCommand, sessionWorkspace } from '../../toolchain/infrastructure/project-command.mjs';
import { buildDiagnostics, redactableValues } from '../../../shared/text/build-diagnostics.mjs';
import { angularCliPath } from '../../toolchain/infrastructure/angular-cli.mjs';
import { access, readFile, realpath } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { expandForSpawn } from '../../../shared/domain/pipeline.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { sessionLogStore } from '../../observation/infrastructure/logs/shared-log-stores.mjs';
import { processIdentity } from '../../../shared/files/runner-lock.mjs';
import { createOutputBlocks } from '../../../shared/process/output-blocks.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../shared/process/idle-deadline.mjs';
import { portOwnership } from '../../../shared/process/port-listeners.mjs';
import { spawnGuardian } from '../../../shared/process/spawn-guardian.mjs';
import { GUI_PATH_DIRS, } from '../../toolchain/infrastructure/toolchains.mjs';
import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';
import { inside, privateDirectory } from '../../../shared/files/owned-paths.mjs';

const safeName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const angularName = /^[A-Za-z0-9_.@/-]{1,120}$/;
const targetName = /^[A-Za-z0-9_-]{1,60}$/;
const configurationName = /^[A-Za-z0-9_.-]{1,60}$/;
export const protectedEnv = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'MR_MFE_GUARDIAN', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);
// No dot-segments, so the announced address is the one the server normalizes it to.
const OUTPUT_PATH = /^\/(?!\.{1,2}(?:\/|$))(?!.*\/\.{1,2}(?:\/|$))(?!.*%2[eE])[A-Za-z0-9_.~%/-]{0,255}$/;

const PORT_OWNER_GRACE_MS = 3000;
// Readiness is asked often at first, so a quick server is seen at once, and less often while a long compile runs.
const READY_POLL_MIN_MS = 80;
const READY_POLL_MAX_MS = 400;

async function assertPortOwner(port, processGroup) {
  const ownership = await portOwnership(port, processGroup).catch(() => { throw new RunnerError('PORT_OWNER_UNVERIFIED'); });
  requireCondition(ownership.listeners.length > 0, 'PORT_OWNER_UNVERIFIED');
  requireCondition(ownership.foreign.length === 0, 'PORT_OWNER_MISMATCH');
}

async function assertPortFree(port) {
  const socket = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
  } catch (error) {
    throw new RunnerError('PORT_UNAVAILABLE', { port, reason: error.code });
  }
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
}

async function remoteResponds(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(800), redirect: 'error', cache: 'no-store' });
    if (response.status !== 200) { await response.body?.cancel(); return false; }
    if (!response.body) return false;
    const reader = response.body.getReader();
    try {
      const decoder = new TextDecoder();
      let body = '';
      while (body.length < 1024) {
        const { value, done } = await reader.read();
        if (done) break;
        body += decoder.decode(value.subarray(0, 1024 - body.length), { stream: true });
        if (body.trimStart().length >= 16) break;
      }
      body = body.trim();
      return body.length > 0 && !/^(?:<!doctype\s+html|<html\b)/i.test(body);
    } finally { await reader.cancel(); }
  } catch { return false; }
}

/** Where a declared command listens: the port the Runner reserved, as the command and its scripts read it. */
export const serverVariables = port => ({ MR_PORT: String(port), MR_HOST: 'localhost', MR_PUBLIC_URL: `http://localhost:${port}` });
/** What a ${NAME} in the contract's commands expands to: the Runner's names plus PORT and HOST, which only exist as placeholders and never reach the process env. */
export const argumentVariables = port => ({ ...serverVariables(port), PORT: String(port), HOST: 'localhost' });

// Dev servers may bind IPv4 or IPv6 loopback; any non-error HTTP answer means serving.
async function httpResponds(port, readyPath) {
  for (const host of ['127.0.0.1', '[::1]']) {
    try {
      const response = await fetch(`http://${host}:${port}${readyPath}`, { signal: AbortSignal.timeout(800), redirect: 'manual', cache: 'no-store' });
      await response.body?.cancel();
      if (response.status < 400) return true;
    } catch { /* Not serving on this address yet. */ }
  }
  return false;
}

// The builder's own verdict that the first build failed: a watching server stays up without the app, so waiting for it is pointless.
const BUILD_FAILED = /^(?:✖ )?Failed to compile|^Application bundle generation failed/;

/**
 * Start a staged Angular MFE. Staging, dependency installation and config
 * materialization belong to the caller. The returned readiness only verifies
 * the remote's HTTP artifact; the Host/Electron must establish APP_READY.
 *
 * @returns {Promise<{port:number, serverUrl:string, remoteUrl:string,
 *   readiness:'REMOTE_HTTP_READY', appReady:'UNVERIFIED', completed:Promise<object>,
 *   stop:()=>Promise<object>} >}
 */
export async function startAngularMfeWeb({
  manifest, sessionRoot, workspace, nodePath, npmCliPath, stage, port = manifest?.devServer?.port,
  portReservation, env = {}, signal, idleMs = 30000, ceilingMs = LONG_OPERATION_CEILING_MS, onEvent, onSpawned, onStarted, command, readyPath = '/', outputPath, checkPortOwner = assertPortOwner,
}) {
  signal?.throwIfAborted();
  // A user run profile replaces the discovered Angular target; readiness is then plain HTTP.
  requireCondition(command ? manifest?.id && /^[a-z][a-z0-9._-]{0,79}$/.test(stage) && /^\/[\w.~%/-]*$/.test(readyPath)
    : manifest?.kind === 'mfe' && manifest.adapterId === 'angular-mfe-web' &&
    angularName.test(manifest.angularProject) && !manifest.angularProject.includes('..') &&
    targetName.test(manifest.serveTarget) && Object.hasOwn(manifest.stages ?? {}, stage), 'MANIFEST_INVALID');
  requireCondition(!command || outputPath === undefined || (typeof outputPath === 'string' && OUTPUT_PATH.test(outputPath)), 'COMMAND_INVALID');
  const configuration = manifest.stages?.[stage]?.angularConfiguration;
  requireCondition(command || configuration === null || (typeof configuration === 'string' && configurationName.test(configuration)), 'MANIFEST_INVALID');
  requireCondition(command || (['remoteEntry.js', 'remoteEntry.mjs'].includes(manifest.provides?.entryArtifact) &&
    /^[A-Za-z][A-Za-z0-9_-]*$/.test(manifest.provides?.remoteName)), 'MANIFEST_INVALID');
  requireCondition(Number.isInteger(port) && port >= 1024 && port <= 65535 &&
    Number.isInteger(idleMs) && idleMs >= 100 && idleMs <= 600000, 'COMMAND_INVALID');
  requireCondition(typeof nodePath === 'string' && path.isAbsolute(nodePath), 'NODE_RUNTIME_MISSING');
  requireCondition(env && typeof env === 'object' && !Array.isArray(env) &&
    Object.entries(env).every(([key, value]) => safeName.test(key) && !protectedEnv.has(key.toUpperCase()) &&
      typeof value === 'string' && !value.includes('\0')), 'CONFIG_INVALID');

  const root = await realpath(sessionRoot);
  const work = await realpath(workspace);
  const ownedData = await realpath(dataDir);
  requireCondition(root === path.resolve(sessionRoot) && inside(ownedData, root) &&
    work === path.resolve(workspace) && inside(root, work), 'RUNNER_OWNERSHIP_REQUIRED');
  const ownedCli = () => angularCliPath(work, root);
  await access(nodePath);
  const pkg = JSON.parse(await readFile(path.join(work, 'package.json'), 'utf8'));
  requireCondition(command || (typeof pkg.version === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(pkg.version)), 'CONTRACT_DRIFT');
  signal?.throwIfAborted();
  if (portReservation) {
    requireCondition(portReservation.port === port && portReservation.host === '127.0.0.1' &&
      typeof portReservation.release === 'function', 'PORT_RESERVATION_INVALID');
    await portReservation.release();
  }
  await assertPortFree(port);
  const home = await privateDirectory(root, 'tool-home');
  const tmp = await privateDirectory(root, 'tmp');
  // User commands may bind only [::1] (Angular dev server default); localhost reaches either family.
  const serverUrl = command ? `http://localhost:${port}` : `http://127.0.0.1:${port}`;
  const serverEnv = serverVariables(port);
  let file = nodePath, args, remoteUrl;
  if (command) {
    ({ file, args } = await resolveCommand(expandForSpawn(command, { ...env, ...argumentVariables(port) }), { work, nodePath, npmCliPath, cliPath: ownedCli }));
    remoteUrl = outputPath ? `${serverUrl}${outputPath}` : undefined;
  } else {
    remoteUrl = `${serverUrl}/${encodeURIComponent(pkg.version)}/${manifest.provides.entryArtifact}`;
    const target = `${manifest.angularProject}:${manifest.serveTarget}${configuration === null ? '' : `:${configuration}`}`;
    args = [await ownedCli(), 'run', target, '--host', '127.0.0.1', '--port', String(port),
      '--public-host', `http://localhost:${port}`, '--serve-path', `/${pkg.version}/`,
      '--headers', 'Cache-Control=no-store'];
  }
  const childEnv = {
    ...windowsChildEnv(), USERPROFILE: home,
    PATH: [path.dirname(nodePath), process.env.PATH ?? '', ...GUI_PATH_DIRS].join(path.delimiter),
    HOME: home, TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CACHE_HOME: home,
    CI: 'true', NG_CLI_ANALYTICS: 'false', WATCHPACK_POLLING: '1000', ...env,
    // A declared command learns where to listen; the Runner reserved this port (AD-15).
    ...(command ? serverEnv : {}),
  };
  signal?.throwIfAborted();

  // Process output can contain secrets even without recognizable key names.
  // Only guardian-produced metadata crosses IPC or reaches the log store.
  const logStore = sessionLogStore({ sessionRoot: root, sessionId: path.basename(root) });
  // Materialized config values are redacted verbatim, before the generic token patterns.
  const secretValues = redactableValues(env);

  const guardian = await spawnGuardian({ nodePath, cwd: root, env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
  let exitMessage;
  const lastLines = [];
  let guardianFailure;
  let startedResolve;
  let startedReject;
  let startedPid;
  let startedIdentity;
  let stopRequested = false;
  let finished = false;
  let logWrites = Promise.resolve();
  let lastActivity = Date.now();
  const writeBlock = block => {
    logWrites = logWrites.then(async () => {
      const appended = await logStore.append({ channel: 'build', code: 'MFE_BUILD_DIAGNOSTIC', source: 'Servidor do projeto', ts: new Date().toISOString(), ...block });
      if (!appended) throw new Error('MFE_LOG_WRITE_FAILED');
    }).catch(() => {
      guardianFailure = 'MFE_LOG_WRITE_FAILED';
      if (guardian.connected) guardian.send({ type: 'stop' });
    });
  };
  const blocks = createOutputBlocks({ emit: writeBlock, secretValues, workspace: sessionWorkspace(root) });
  const started = new Promise((resolve, reject) => { startedResolve = resolve; startedReject = reject; });
  let buildFailedReject;
  const buildFailed = new Promise((_, reject) => { buildFailedReject = reject; });
  buildFailed.catch(() => {});
  const completed = new Promise(resolve => {
    guardian.on('message', message => {
      if (message?.type === 'started') {
        startedPid = message.pid;
        startedIdentity = processIdentity(startedPid).catch(() => null);
        void (async () => {
          if (!await startedIdentity) {
            // Not a stop the person asked for: a server that died before it could be identified still gets its exit logged.
            if (guardian.connected) guardian.send({ type: 'stop' });
            const outcome = await completed;
            if (outcome.cleanupFailed) throw new RunnerError('PROCESS_STOP_FAILED');
            if (exitMessage?.code != null && exitMessage.code !== 0) throw new RunnerError('MFE_START_FAILED', { port });
            throw new RunnerError('PROCESS_OWNERSHIP_UNVERIFIED');
          }
          await onStarted?.({ pid: startedPid, guardianPid: guardian.pid });
          startedResolve();
        })().catch(startedReject);
      }
      else if (message?.type === 'exit') exitMessage = message;
      else if (message?.type === 'output' || message?.type === 'diagnostic') {
        lastActivity = Date.now();
        const { stream, bytes } = message;
        if (!['stdout', 'stderr'].includes(stream)) return;
        if (message.type === 'diagnostic') {
          if (!Array.isArray(message.lines) || message.lines.length > 1000) return;
          for (const line of message.lines) {
            if (typeof line !== 'string' || Buffer.byteLength(line) > 16384) continue;
            blocks.push(stream, line);
            const { lines } = buildDiagnostics(line, secretValues, sessionWorkspace(root));
            for (const item of lines) {
              lastLines.push(item.message.trim());
              if (BUILD_FAILED.test(item.message.trim())) buildFailedReject(new RunnerError('MFE_BUILD_FAILED', { port }));
            }
            lastLines.splice(0, lastLines.length - 5);
          }
        } else if (!Number.isSafeInteger(bytes) || bytes <= 0) return;
        if (message.type === 'output') {
          try { void Promise.resolve(onEvent?.({ type: 'output', stream, bytes })).catch(() => {}); }
          catch { /* Never emit process text or credentials. */ }
        }
      }
    });
    guardian.once('error', error => { guardianFailure = error.code ?? 'GUARDIAN_ERROR'; });
    guardian.once('close', async code => {
      finished = true;
      blocks.flush();
      signal?.removeEventListener('abort', onAbort);
      await logWrites;
      if (exitMessage && !stopRequested) {
        const how = exitMessage.signal ? `sinal ${exitMessage.signal}` : `código ${exitMessage.code}`;
        await logStore.append({ channel: 'build', severity: 'error', code: 'MFE_PROCESS_EXIT', ts: new Date().toISOString(),
          message: `O servidor do projeto encerrou (${how}).${lastLines.length ? ` Últimas linhas: ${lastLines.join(' | ')}` : ''}` }).catch(() => {});
      }
      try { await logStore.close(); } catch { guardianFailure = 'MFE_LOG_WRITE_FAILED'; }
      if (startedPid && !exitMessage) {
        try { await killOwnedGroup(startedPid, await startedIdentity); }
        catch { guardianFailure = 'PROCESS_STOP_FAILED'; }
      }
      resolve({ code: exitMessage?.code ?? code, signal: exitMessage?.signal ?? null,
        status: guardianFailure || exitMessage?.cleanupFailed || !exitMessage || (code !== 0) ||
          (!stopRequested && exitMessage.code !== 0) ? 'FAILED' : stopRequested ? 'STOPPED' : 'EXITED',
        cleanupFailed: Boolean(exitMessage?.cleanupFailed || guardianFailure === 'PROCESS_STOP_FAILED' ||
          (!exitMessage && !startedPid)),
        ...(guardianFailure ? { reason: guardianFailure } : {}) });
    });
  });
  // Observed even when a startup failure races the process exit.
  completed.catch(() => {});
  const stop = () => {
    if (!finished && !stopRequested) {
      stopRequested = true;
      if (guardian.connected) guardian.send({ type: 'stop' });
    }
    return completed;
  };
  const onAbort = () => { void stop(); };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await onSpawned?.({ guardianPid: guardian.pid });
    signal?.throwIfAborted();
    guardian.send({ type: 'start', file, args, workspace: work, env: childEnv });
    const failed = Promise.race([buildFailed, completed.then(({ code, signal: exitSignal }) => { throw new RunnerError('MFE_START_FAILED', { port, exitCode: code, exitSignal, explained: lastLines.length > 0 }); })]);
    failed.catch(() => {});
    await Promise.race([started, failed]);
    // A cold compile that keeps writing output can take minutes: `idleMs` without a line ends the wait, and so does the generous total ceiling.
    lastActivity = Date.now();
    const waitStarted = lastActivity;
    let ownerMismatch, lastOwnerError, pause = READY_POLL_MIN_MS;
    while (Date.now() - lastActivity < idleMs && Date.now() - waitStarted < ceilingMs) {
      signal?.throwIfAborted();
      // A declared output is only announced once its address answers with the artifact, not with the app's fallback page.
      const ready = command ? httpResponds(port, readyPath).then(up => up && (!outputPath || remoteResponds(remoteUrl))) : remoteResponds(remoteUrl);
      if (await Promise.race([ready, failed])) {
        try { await Promise.race([checkPortOwner(port, startedPid), failed]); }
        catch (error) {
          if (guardianFailure || finished) throw new RunnerError('MFE_START_FAILED', { port });
          // The previous owner of this port may still be closing its listener while it answers: wait for it to
          // leave instead of failing on the first check, but only for a bounded grace period.
          if (!['PORT_OWNER_MISMATCH', 'PORT_OWNER_UNVERIFIED'].includes(error.code) || (ownerMismatch ??= Date.now()) + PORT_OWNER_GRACE_MS < Date.now()) throw error;
          lastOwnerError = error.code;
          await Promise.race([delay(100), failed]);
          continue;
        }
        signal?.throwIfAborted();
        return { port, serverUrl, ...(remoteUrl ? { remoteUrl } : {}), readiness: command && !outputPath ? 'HTTP_READY' : 'REMOTE_HTTP_READY', // a remote has no page to render
          appReady: 'UNVERIFIED', completed, stop };
      }
      await Promise.race([delay(pause), failed]);
      pause = Math.min(READY_POLL_MAX_MS, Math.round(pause * 1.5));
    }
    throw new RunnerError(ownerMismatch ? lastOwnerError : 'MFE_HTTP_TIMEOUT', { port });
  } catch (error) {
    const result = await stop();
    if (result.cleanupFailed) throw new RunnerError('PROCESS_STOP_FAILED');
    signal?.throwIfAborted();
    throw error;
  }
}
