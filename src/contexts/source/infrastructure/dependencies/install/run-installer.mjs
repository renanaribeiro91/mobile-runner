import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { freeBytesOf } from '../../../../../shared/files/disk/disk-free.mjs';
import { DISK_FULL_OUTPUT } from '../../../../../shared/files/disk/disk-free.constants.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { networkFailureOf } from '../../../../../shared/process/failures/network-failure.mjs';
import { sanitizeLogEvent } from '../../../../../shared/text/secrets/sanitize.mjs';
import { INSTALL_MIN_FREE_BYTES, DISK_CHECK_MS, INSTALLER_POINTER } from './dependency-installer.constants.mjs';
import { killOnAbort } from '../../../../../shared/process/termination/kill-on-abort.mjs';

export function npmFailureCode(stderr) {
  // A full disk breaks the install whatever else the installer printed after it.
  if (DISK_FULL_OUTPUT.test(stderr)) return 'DEPENDENCY_DISK_FULL';
  if (/\bE(?:401|403)\b|ENEEDAUTH|ERR_PNPM_FETCH_40[13]|HTTP code 40[13]|Request failed \\?"40[13]/.test(stderr)) return 'REGISTRY_AUTH_MISSING';
  // The source commit's package.json and lockfile disagree: fix the repository, not the Runner or network.
  if (/can only install packages when your package\.json and package-lock\.json|ERR_PNPM_OUTDATED_LOCKFILE|Your lockfile needs to be updated|YN0028/.test(stderr)) return 'DEPENDENCY_LOCK_OUT_OF_SYNC';
  // A cached tarball that no longer matches its recorded integrity: the Runner's own cache is at fault, not the project.
  if (/\bEINTEGRITY\b|ERR_PNPM_TARBALL_INTEGRITY|Integrity check failed for|YN0018/.test(stderr)) return 'DEPENDENCY_CACHE_CORRUPT';
  if (/\bERESOLVE\b|\bETARGET\b|\bE404\b|\bEUSAGE\b|ci can only install/.test(stderr)) return 'DEPENDENCY_INSTALL_FAILED';
  if (networkFailureOf(stderr) === 'certificate') return 'REGISTRY_CERTIFICATE_UNKNOWN';
  // Only a recognised network failure blames the network; anything else points at the session log.
  if (/\bE(?:CONNRESET|CONNREFUSED|TIMEDOUT|NOTFOUND|AI_AGAIN|NETUNREACH|HOSTUNREACH|SOCKETTIMEDOUT)\b|npm (?:error|ERR!) network/i.test(stderr)) return 'REGISTRY_UNREACHABLE';
  return 'DEPENDENCY_INSTALL_FAILED';
}

/** Keeps only the output tail: enough for the causal error, bounded in memory. */
export function runInstaller(file, args, { cwd, env, signal, freeBytes = freeBytesOf }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(file, args, { cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let failure, diskFull = false, stderr = '';
    // yarn Berry reports its errors on stdout.
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-16384); });
    const { kill, release } = killOnAbort(child, signal);
    const diskWatch = setInterval(() => {
      freeBytes(cwd).then(free => { if (free < INSTALL_MIN_FREE_BYTES && !diskFull) { diskFull = true; kill(); } }, () => {});
    }, DISK_CHECK_MS);
    diskWatch.unref();
    child.once('error', error => { failure = error; });
    child.once('close', code => {
      clearInterval(diskWatch);
      release();
      if (signal?.aborted) reject(signal.reason);
      else if (failure) reject(failure);
      else if (code === 0 && !diskFull) resolve();
      else {
        const reason = diskFull ? 'DEPENDENCY_DISK_FULL' : npmFailureCode(stderr);
        const { cause, ...output } = installerFailure(stderr);
        // The installer's line for a full disk is its internal code; the Runner's message already names the cause.
        reject(new RunnerError(reason, reason === 'DEPENDENCY_DISK_FULL' ? output : { ...output, ...(cause ? { cause } : {}) }));
      }
    });
  });
}

/** The installer's own error lines, in its words (warnings left out): they go to the session log, and the first that names the problem is the cause. */
export function installerFailure(output) {
  const lines = sanitizeLogEvent({ message: output }).message.split(/\r?\n/).map(line => line.trimEnd());
  const errors = lines.filter(line => /^(?:npm (?:error|ERR!)|\s*ERR_PNPM_|error\b|.*\bYN\d{4}:.*\berror\b)/i.test(line))
    .map(line => line.replace(/^npm (?:error|ERR!) ?/, ''))
    .filter(line => !INSTALLER_POINTER.test(line));
  const shown = (errors.length ? errors : lines.filter(Boolean).slice(-30)).join('\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  const cause = shown.find(line => line && !/^code \S+$/.test(line));
  return { source: 'Instalação das dependências', output: shown, ...(cause ? { cause: cause.trim() } : {}) };
}
