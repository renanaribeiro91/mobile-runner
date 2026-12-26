import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { proxyCredentialsIgnored } from '../../../../../../shared/network/system-proxy.mjs';
import { networkFailureOf } from '../../../../../../shared/process/failures/network-failure.mjs';
import { spawn } from '../../../../../../shared/process/execution/child/child.mjs';
import { killTree } from '../../../../../../shared/process/termination/kill-tree.mjs';
import { spawnTarget } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { watchDownload } from '../archive/download-watch.mjs';
import { cancelledOr } from '../archive/install-archive.mjs';
import { createInstallerOutput } from './installer-output.mjs';
import { IDLE_LIMIT_MS } from './watched-installer.constants.mjs';

/** Windows runs the Android tools through cmd.exe and Java: killing the child alone leaves them downloading, so a cancel takes the whole tree. */
export function killTreeOnAbort(child, signal, { platform = process.platform, kill = killTree } = {}) {
  if (platform !== 'win32' || !signal) return () => {};
  // The listener goes when the child ends: its pid may belong to another process by then.
  const onAbort = () => { if (child.pid && child.exitCode === null && child.signalCode === null) void kill(child.pid).catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  const release = () => signal.removeEventListener('abort', onAbort);
  child.once('exit', release);
  return release;
}

/** Why the installer ended with an error, from what it printed last. */
function failureOf(tail, env) {
  const network = networkFailureOf(tail);
  const reason = network === 'certificate' ? 'TOOLCHAIN_DOWNLOAD_CERTIFICATE' : !network ? 'TOOLCHAIN_INSTALL_FAILED'
    : proxyCredentialsIgnored({ ...process.env, ...env }) ? 'TOOLCHAIN_PROXY_CREDENTIALS' : 'TOOLCHAIN_DOWNLOAD_INTERRUPTED';
  return toolFailure(reason, { stderr: tail }, 'Instalar ferramenta');
}

/**
 * Runs an installer program. Progress comes from its own percent lines, from the file it says it is downloading or unzipping
 * (sdkmanager prints no percent when piped) and, with `watch`, from the bytes that appear in the folder it downloads into.
 */
export async function runInstaller(binary, args, { env, signal, onProgress, step, answers, acceptPrompts, idle = false, idleMs = IDLE_LIMIT_MS, watch, activity, totalBytes, pollMs = 1000 }) {
  let lastActivity = Date.now(), receivedBytes = watch ? 0 : undefined, detail, percent;
  const alive = () => { lastActivity = Date.now(); };
  const report = () => { try { onProgress?.({ step, ...(detail ? { detail } : {}), ...(percent !== undefined ? { percent } : {}), ...(receivedBytes !== undefined ? { receivedBytes } : {}), ...(totalBytes ? { totalBytes } : {}) }); } catch {} };
  const startWatching = watch ? await watchDownload({ watch, activity, totalBytes, pollMs, onAlive: alive, onBytes: bytes => {
    alive();
    receivedBytes = bytes;
    if (totalBytes) percent = Math.floor(bytes / totalBytes * 100);
    report();
  } }) : undefined;
  return new Promise((resolve, reject) => {
    const target = spawnTarget(binary, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, env, shell: false, signal, stdio: [answers || acceptPrompts ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let idled = false;
    const output = createInstallerOutput({ child, acceptPrompts, totalBytes, report, onDetail: name => { detail = name; }, onPercent: value => { percent = value; } });
    const read = chunk => { alive(); output.read(chunk); };
    const stopWatching = startWatching?.();
    // Where progress can be seen (output or bytes arriving) there is no total time limit, only a stall of `idleMs` ends it.
    const watchdog = setInterval(() => {
      if (!idle || Date.now() - lastActivity < idleMs) return;
      idled = true;
      if (process.platform === 'win32' && child.pid) void killTree(child.pid).catch(() => {}); else child.kill();
    }, Math.max(10, Math.min(idleMs, 5000)));
    const stop = () => { releaseKill(); clearInterval(watchdog); stopWatching?.(); };
    const releaseKill = killTreeOnAbort(child, signal);
    child.stdout.setEncoding('utf8').on('data', read); child.stderr.setEncoding('utf8').on('data', read);
    child.stdin?.on('error', () => {});
    if (answers) child.stdin.end(answers);
    if (watch) { if (totalBytes) percent = 0; report(); }
    child.once('error', error => { stop(); reject(signal?.aborted ? cancelledOr(error, signal) : toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar ferramenta')); });
    child.once('close', code => {
      stop();
      if (code === 0) resolve();
      else reject(idled ? new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED') : failureOf(output.tail(), env));
    });
  });
}
