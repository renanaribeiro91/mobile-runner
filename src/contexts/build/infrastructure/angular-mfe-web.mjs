import { angularCliPath } from './angular-cli.mjs';
import { spawn } from '../../../shared/process/child.mjs';
import { access, readFile, realpath } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { expandForSpawn } from '../../../shared/domain/pipeline.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { sessionLogStore } from '../../observation/infrastructure/logs/log-store.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { processIdentity } from '../../../shared/files/runner-lock.mjs';
import { redactValues, sanitizeLogEvent } from '../../../shared/text/sanitize.mjs';
import { createOutputBlocks } from '../../../shared/process/output-blocks.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../shared/process/idle-deadline.mjs';
import { portOwnership } from '../../../shared/process/port-listeners.mjs';
import { spawnGuardian } from '../../../shared/process/spawn-guardian.mjs';
import { resolveBinary, spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { GUI_PATH_DIRS, managedBinDirs, windowsChildEnv } from '../../toolchain/infrastructure/toolchains.mjs';
import { inside, privateDirectory } from '../../../shared/files/owned-paths.mjs';

const safeName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const angularName = /^[A-Za-z0-9_.@/-]{1,120}$/;
const targetName = /^[A-Za-z0-9_-]{1,60}$/;
const configurationName = /^[A-Za-z0-9_.-]{1,60}$/;
export const protectedEnv = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'MR_MFE_GUARDIAN', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);
// No dot-segments, so the announced address is the one the server normalizes it to.
const OUTPUT_PATH = /^\/(?!\.{1,2}(?:\/|$))(?!.*\/\.{1,2}(?:\/|$))(?!.*%2[eE])[A-Za-z0-9_.~%/-]{0,255}$/;

async function killOwnedGroup(pid, startedAt) {
  if (startedAt && await processIdentity(pid) === startedAt) return killTree(pid);
  // A missing leader may have left descendants, but its PGID is no longer safe to signal.
  if (process.platform !== 'win32' && Number.isSafeInteger(pid) && pid > 1) {
    try { process.kill(-pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return; }
  }
  throw new RunnerError('PROCESS_OWNERSHIP_UNVERIFIED');
}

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

// Custom run profiles never go through a shell: known launchers use the project's
// resolved Node; anything else must be a script file inside the staged workspace.
/** Where a declared command listens: the port the Runner reserved, as the command and its scripts read it. */
export const serverVariables = port => ({ MR_PORT: String(port), MR_HOST: 'localhost', MR_PUBLIC_URL: `http://localhost:${port}` });
/** What a ${NAME} in the contract's commands expands to: the Runner's names plus PORT and HOST, which only exist as placeholders and never reach the process env. */
export const argumentVariables = port => ({ ...serverVariables(port), PORT: String(port), HOST: 'localhost' });

export async function resolveCommand(command, { work, nodePath, npmCliPath, cliPath }) {
  requireCondition(Array.isArray(command) && command.length > 0 && command.length <= 64 &&
    command.every(arg => typeof arg === 'string' && arg.length > 0 && arg.length <= 1024 && !arg.includes('\0')), 'COMMAND_INVALID');
  const [head, ...rest] = command;
  if (head === 'node') return { file: nodePath, args: rest };
  if (head === 'ng') return { file: nodePath, args: [await cliPath(), ...rest] };
  if (head === 'npm' || head === 'npx') {
    requireCondition(typeof npmCliPath === 'string' && path.isAbsolute(npmCliPath), 'NODE_RUNTIME_MISSING');
    return { file: nodePath, args: [head === 'npm' ? npmCliPath : path.join(path.dirname(npmCliPath), 'npx-cli.js'), ...rest] };
  }
  requireCondition(!path.isAbsolute(head) && !head.split(/[\\/]/).includes('..'), 'COMMAND_INVALID');
  // A bare program name (python3, bash, make, yarn...) comes from PATH, then from what the Runner installed; a path is a project file.
  if (!/[\\/]/.test(head)) return { file: await resolveBinary(head, { extraDirs: GUI_PATH_DIRS }).catch(() => resolveBinary(head, { extraDirs: managedBinDirs })), args: rest };
  const script = await realpath(path.join(work, head)).catch(() => { throw new RunnerError('COMMAND_INVALID'); });
  requireCondition(inside(work, script), 'COMMAND_INVALID');
  return { file: script, args: rest };
}

// Apps launched from Finder/Dock get a minimal PATH; package-manager tools usually live here.
export { GUI_PATH_DIRS };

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

// Only recognized build diagnostics become readable lines; any other output may hold
// unrecognizable secrets and stays a byte count. Known secret values are removed verbatim.
const DIAGNOSTICS = [
  // A shell that cannot find the tool a script calls (exit 127), a missing module or a busy port: the cause of a start that dies at once.
  [/(?:command not found|: not found|No such file or directory|Cannot find module|MODULE_NOT_FOUND|\bENOENT\b|already in use|EADDRINUSE)/, 'error'],
  // Compilers report causes as `<file>: error: ...`; without these lines a failed native build has no explanation.
  [/(?:^|: )(?:fatal )?error: |^The following build commands failed:|^> Task :\S+ FAILED$/, 'error'],
  [/^(✘ \[ERROR\]|ERROR\b|Error: |error TS\d+|(?:✖ )?Failed to compile|FAILURE: |\* What went wrong:|BUILD FAILED|\*\* BUILD FAILED \*\*|e: |\S+\.(?:swift|m|kt|java|gradle):\d+(?::\d+)?: error\b|\[!\] |\S+\.(?:ts|html|s?css|js|mjs):\d+:\d+ - error\b)/, 'error'],
  // Gradle's "What went wrong" body: without these lines a failed build has no cause in the log.
  [/^(Execution failed for task|A problem occurred|Could not (?:resolve|find|determine|get|create|open|read)|Caused by: |Failed to |> (?:Could not|Failed|A failure|A problem|Execution failed|Unable to|Compilation failed|There were failing|Received status code|Connect to |Connect timed out|Read timed out|Connection refused|No route to host|Proxy|PKIX path|Remote host terminated|No cached version|\S*Exception\b))/, 'error'],
  // Project scripts in Portuguese ("[runner] ERRO: ...") must not vanish from the log either.
  [/^(?:\[[^\]]{1,30}\] )?(?:ERRO|Erro|FALHA|Falha)\b|^❌/, 'error'],
  [/^(?:\[[^\]]{1,30}\] )?(?:AVISO|Aviso|ATENÇÃO)\b|^⚠/, 'warn'],
  [/^(▲ \[WARNING\]|WARNING\b|Warning: )/, 'warn'],
  [/^(BUILD SUCCESSFUL|\*\* BUILD SUCCEEDED \*\*|> Task :\S+(?: (?:FAILED|NO-SOURCE))?$|Pod installation complete|\[capacitor\]|✔ Copying|✔ copy |✔ |Application bundle generation (complete|failed)|Compiled successfully|Build at: |Initial (chunk files|total)|Watch mode enabled|\*\* Angular Live Development Server)/, 'info'],
];
// The builder's own verdict that the first build failed: a watching server stays up without the app, so waiting for it is pointless.
const BUILD_FAILED = /^(?:✖ )?Failed to compile|^Application bundle generation failed/;

// The public facts the Runner itself sets (runnerVariables in start-session); any other CI_*/MR_* may be a team secret.
const LOOPBACK_URL = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[A-Za-z0-9_.~%/-]*)?$/;
const NETWORK_ADDRESS = /^(?:\d{1,5}|localhost|\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?)$/;
const RUNNER_PUBLIC_VARIABLES = new Set(['MR_ENVIRONMENT', 'MR_PLATFORM', 'MR_VARIANT', 'MR_SESSION_ID', 'MR_GIT_SHA', 'MR_GIT_REF',
  'CI_PLATFORM', 'CI_GIT_COMMIT_SHA', 'CI_GIT_REF', 'CI_GIT_REF_TYPE', 'CI_BUILD_ID', 'CI_AUTOMATED_BUILD']);
/** Values hidden from logs: everything from the user's environment except the Runner's own public facts. Longest first, so a value never leaks around a shorter one it contains. */
export function redactableValues(env) {
  // A loopback address (a linked session's output) or a bare host or port carries no secret; hiding it would only blur diagnostics.
  return Object.entries(env).filter(([key, value]) => !RUNNER_PUBLIC_VARIABLES.has(key) && typeof value === 'string' && value.length >= 4 && !LOOPBACK_URL.test(value) && !NETWORK_ADDRESS.test(value))
    .map(([, value]) => value)
    // A value that spans lines (a certificate, a key) is also hidden line by line: its lines reach the output in separate reads.
    .flatMap(value => value.includes('\n') ? [value, ...value.split(/\r?\n/).filter(piece => piece.trim().length >= 4)] : [value])
    .sort((a, b) => b.length - a.length);
}
/** The folder every session path is shortened against, so a log reads the same wherever the package manager linked a file. */
export const sessionWorkspace = sessionRoot => path.join(sessionRoot, 'workspace');
/** Every line is kept, in order; `fallback` is the severity of lines no rule recognizes (the body of a block already known to be the cause). */
export function buildDiagnostics(text, secretValues = [], workspace = '', fallback = 'info') {
  let clean = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '\n');
  clean = redactValues(clean, secretValues);
  if (workspace) clean = clean.split(workspace + path.sep).join('<workspace>/');
  const lines = []; let dropped = 0;
  for (const raw of clean.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const severity = DIAGNOSTICS.find(([pattern]) => pattern.test(line.trim()))?.[1] ?? fallback;
    if (lines.length >= 100) { dropped++; continue; }
    lines.push({ severity, message: sanitizeLogEvent({ message: line.slice(0, 2000) }).message });
  }
  return { lines, dropped };
}

// IPC diagnostics are framed by complete lines so secrets split across OS reads
// are redacted before any text reaches the persistent log store.
export function createDiagnosticLineReader(maxBytes = 16384) {
  let pending = Buffer.alloc(0);
  let oversized = false;
  return {
    push(chunk) {
      const lines = [];
      let start = 0;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] !== 10 && chunk[i] !== 13) continue;
        const part = chunk.subarray(start, i);
        if (!oversized && pending.length + part.length <= maxBytes) {
          lines.push(Buffer.concat([pending, part]).toString('utf8'));
        }
        pending = Buffer.alloc(0);
        oversized = false;
        start = i + 1;
      }
      const rest = chunk.subarray(start);
      if (!oversized && pending.length + rest.length <= maxBytes) pending = Buffer.concat([pending, rest]);
      else { pending = Buffer.alloc(0); oversized = true; }
      return lines;
    },
    finish() {
      const line = !oversized && pending.length ? pending.toString('utf8') : null;
      pending = Buffer.alloc(0);
      oversized = false;
      return line;
    },
  };
}

// This module is its own IPC guardian, so an unexpected supervisor disconnect
// also terminates the detached Angular process group (including grandchildren).
if (process.env.MR_MFE_GUARDIAN === '1' && typeof process.send === 'function') {
  let child;
  let stopping;
  let cleanupFailed = false;
  let closed = false;
  let childIdentity;
  const stop = () => {
    if (stopping) return stopping;
    stopping = child?.pid ? childIdentity.then(startedAt => killOwnedGroup(child.pid, startedAt))
      .catch(() => { cleanupFailed = true; }) : Promise.resolve();
    return stopping;
  };
  process.on('disconnect', () => { void stop(); });
  process.on('SIGTERM', () => { void stop(); });
  process.on('SIGINT', () => { void stop(); });
  process.on('message', message => {
    if (message?.type === 'stop') {
      void stop().then(() => { if (!child && process.connected) process.disconnect(); });
      return;
    }
    if (message?.type !== 'start' || child || stopping) return;
    try {
      const target = spawnTarget(message.file, message.args, { env: message.env });
      child = spawn(target.file, target.args, {
        ...target.options, cwd: message.workspace, env: message.env, shell: false,
        detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
      });
      childIdentity = new Promise(resolve => {
        child.once('spawn', () => resolve(processIdentity(child.pid).catch(() => null)));
        child.once('error', () => resolve(null));
      });
      const readers = Object.fromEntries(['stdout', 'stderr'].map(stream => [stream, createDiagnosticLineReader()]));
      for (const stream of ['stdout', 'stderr']) child[stream].on('data', chunk => {
        if (!process.connected) return;
        process.send({ type: 'output', stream, bytes: chunk.length });
        const lines = readers[stream].push(chunk);
        if (lines.length) process.send({ type: 'diagnostic', stream, lines });
      });
      child.once('spawn', () => { if (process.connected) process.send({ type: 'started', pid: child.pid }); });
      child.once('error', () => { process.exitCode = 1; });
      child.once('close', async (code, signal) => {
        if (closed) return;
        closed = true;
        for (const stream of ['stdout', 'stderr']) {
          const line = readers[stream].finish();
          if (line !== null && process.connected) process.send({ type: 'diagnostic', stream, lines: [line] });
        }
        if (stopping) await stopping;
        // A terminated Angular parent may have left workers in its process group.
        else if (process.platform !== 'win32' && child.pid) {
          try { await killOwnedGroup(child.pid, await childIdentity); } catch { cleanupFailed = true; }
        }
        if (process.connected) process.send({ type: 'exit', code, signal, cleanupFailed }, () => process.disconnect());
        process.exitCode = !cleanupFailed && (stopping || code === 0) ? 0 : 1;
      });
    } catch {
      process.exitCode = 1;
      if (process.connected) process.disconnect();
    }
  });
}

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
