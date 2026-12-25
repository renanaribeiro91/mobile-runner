import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { proxyCredentialsIgnored } from '../../../../../shared/network/system-proxy.mjs';
import { networkFailureOf } from '../../../../../shared/process/failures/network-failure.mjs';
import { spawn } from '../../../../../shared/process/execution/child.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { spawnTarget } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { cancelledOr } from './install-archive.mjs';
import { IDLE_LIMIT_MS } from './watched-installer.constants.mjs';

const treeBytes = async (directory, keep = () => true) => {
  let total = 0;
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) total += await treeBytes(file, keep);
      else if (keep(entry.name)) total += (await lstat(file).catch(() => null))?.size ?? 0;
    }
  } catch { /* the folder is not there yet */ }
  return total;
};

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

/**
 * Runs an installer program. Progress comes from its own percent lines, from the file it says it is downloading or unzipping
 * (sdkmanager prints no percent when piped) and, with `watch`, from the bytes that appear in the folder it downloads into.
 */
/** The bytes in the folder(s) a tool downloads into: sdkmanager uses `.sdk`, `.downloadIntermediates` and `.temp` under the SDK, depending on the step and the version. @param {string | string[]} folders */
/** Only the downloaded archives of a folder (older sdkmanager downloads into `.temp`, where the unzipped copy lives too and must not count twice). */
const archiveBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder, name => /\.zip$/i.test(name))))).reduce((sum, bytes) => sum + bytes, 0);

const watchedBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder)))).reduce((sum, bytes) => sum + bytes, 0);

export async function runInstaller(binary, args, { env, signal, onProgress, step, answers, acceptPrompts, idle = false, idleMs = IDLE_LIMIT_MS, watch, activity, totalBytes, pollMs = 1000 }) {
  const baseline = watch ? await watchedBytes(watch) : 0, archiveBaseline = activity ? await archiveBytes(activity) : 0;
  return new Promise((resolve, reject) => {
    const target = spawnTarget(binary, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, env, shell: false, signal, stdio: [answers || acceptPrompts ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let tail = '', promptText = '', lastActivity = Date.now(), idled = false, detail, percent, receivedBytes = watch ? 0 : undefined;
    const report = () => { try { onProgress?.({ step, ...(detail ? { detail } : {}), ...(percent !== undefined ? { percent } : {}), ...(receivedBytes !== undefined ? { receivedBytes } : {}), ...(totalBytes ? { totalBytes } : {}) }); } catch {} };
    // The license prompts are answered as they come, however many the tool asks: no fixed number of answers written ahead.
    const accept = () => {
      const prompt = /\(y\/N\)|\[y\/N\]/gi; let consumed = 0;
      for (let found = prompt.exec(promptText); found; found = prompt.exec(promptText)) { child.stdin?.write('y\n'); consumed = prompt.lastIndex; }
      promptText = promptText.slice(consumed).slice(-32);
    };
    const read = chunk => {
      lastActivity = Date.now();
      tail = (tail + chunk).slice(-4096);
      if (acceptPrompts) { promptText += chunk; accept(); }
      const text = String(chunk), last = [...text.matchAll(/https?:\/\/\S*\/([^/\s]+\.zip)\.\.\.|Unzipping ([^\r\n]+?)\.\.\./g)].at(-1), name = last?.[1] ?? last?.[2];
      const next = [...text.matchAll(/(\d{1,3})(?:\.\d+)?%/g)].at(-1)?.[1];
      if (name !== undefined) detail = name;
      if (next !== undefined && !totalBytes) percent = Math.min(100, Number(next));
      if (name !== undefined || next !== undefined) report();
    };
    // A tick is skipped while the previous walk runs, and none lands after the process has ended.
    // A finished download leaves the folder: what it had counts as done, so the total only grows.
    let last = 0, carried = 0, walking = false, ended = false, lastLive = 0;
    const poll = watch && setInterval(async () => {
      if (walking) return;
      walking = true;
      let bytes = Math.max(0, await watchedBytes(watch) - baseline);
      // The download folder shows nothing for this package: an older sdkmanager downloads into `.temp`; only its archives count.
      if (bytes === 0 && activity) bytes = Math.max(0, await archiveBytes(activity) - archiveBaseline);
      // Folders that only show life (an unzipped copy of what was downloaded) never count toward the progress, only against the idle limit.
      const live = activity ? await watchedBytes(activity) : 0;
      walking = false;
      if (ended) return;
      if (live !== lastLive) { lastLive = live; lastActivity = Date.now(); }
      if (bytes < last) carried += last;
      last = bytes;
      const next = totalBytes ? Math.min(carried + bytes, totalBytes) : carried + bytes;
      if (next === receivedBytes) return;
      lastActivity = Date.now();
      receivedBytes = next;
      if (totalBytes) percent = Math.floor(receivedBytes / totalBytes * 100);
      report();
    }, pollMs);
    // Where progress can be seen (output or bytes arriving) there is no total time limit, only a stall of `idleMs` ends it.
    const watchdog = setInterval(() => {
      if (!idle || Date.now() - lastActivity < idleMs) return;
      idled = true;
      if (process.platform === 'win32' && child.pid) void killTree(child.pid).catch(() => {}); else child.kill();
    }, Math.max(10, Math.min(idleMs, 5000)));
    const stop = () => { ended = true; releaseKill(); clearInterval(watchdog); if (poll) clearInterval(poll); };
    const releaseKill = killTreeOnAbort(child, signal);
    child.stdout.setEncoding('utf8').on('data', read); child.stderr.setEncoding('utf8').on('data', read);
    child.stdin?.on('error', () => {});
    if (answers) child.stdin.end(answers);
    if (watch) { if (totalBytes) percent = 0; report(); }
    child.once('error', error => { stop(); reject(signal?.aborted ? cancelledOr(error, signal) : toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar ferramenta')); });
    child.once('close', code => {
      stop();
      if (code === 0) resolve();
      else if (idled) reject(new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED'));
      else {
        const network = networkFailureOf(tail);
        const reason = network === 'certificate' ? 'TOOLCHAIN_DOWNLOAD_CERTIFICATE' : !network ? 'TOOLCHAIN_INSTALL_FAILED'
          : proxyCredentialsIgnored({ ...process.env, ...env }) ? 'TOOLCHAIN_PROXY_CREDENTIALS' : 'TOOLCHAIN_DOWNLOAD_INTERRUPTED';
        reject(toolFailure(reason, { stderr: tail }, 'Instalar ferramenta'));
      }
    });
  });
}
