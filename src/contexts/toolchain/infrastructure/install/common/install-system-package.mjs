import { exec } from '../../../../../shared/process/execution/child.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/windows-env.mjs';
import { cancelledOr, done } from './install-archive.mjs';

const LIMIT_MS = 2 * 60 * 60 * 1000;
const WINGET = { git: 'Git.Git', 'android-studio': 'Google.AndroidStudio' };
// apt's lists are empty on a new computer, and a broken extra repository must not stop what the main one has.
const MANAGERS = [['apt-get', ['install', '-y'], ['update']], ['dnf', ['install', '-y']], ['zypper', ['--non-interactive', 'install']], ['pacman', ['-S', '--noconfirm']]];

/** A system without its own installer program cannot be served from here; the link of the item stays as the way. */
const found = (resolve, name, extraDirs) => resolve(name, { extraDirs }).catch(() => null);

async function commandFor(name, platform, resolve) {
  if (platform === 'win32') {
    const winget = WINGET[name] && await found(resolve, 'winget', [`${process.env.LOCALAPPDATA ?? ''}\\Microsoft\\WindowsApps`]);
    return winget ? [winget, ['install', '--id', WINGET[name], '--exact', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements']] : null;
  }
  const pkexec = await found(resolve, 'pkexec', ['/usr/bin']);
  if (!pkexec) return null;
  for (const [manager, args, before] of MANAGERS) {
    const file = await found(resolve, manager, ['/usr/bin']);
    if (file) return [pkexec, before ? ['/bin/sh', '-c', `${[file, ...before].join(' ')}; exec ${[file, ...args, name].join(' ')}`] : [file, ...args, name]];
  }
  return null;
}

/** Installs a package with the system's own installer (winget, or the distribution's behind the system's password window): the Runner never sees a password. */
export async function installSystemPackage(name, { platform = process.platform, resolve = resolveBinary, run = exec, ...options } = {}) {
  requireCondition(platform === 'win32' || platform === 'linux', 'TOOLCHAIN_UNSUPPORTED');
  const command = await commandFor(name, platform, resolve);
  if (!command) throw new RunnerError('SYSTEM_INSTALLER_MISSING');
  try { options.onProgress?.({ step: 'install' }); } catch {}
  try { await run(command[0], command[1], { timeout: LIMIT_MS, signal: options.signal, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...windowsChildEnv(platform) } }); }
  catch (error) { throw options.signal?.aborted ? cancelledOr(error, options.signal) : toolFailure('TOOLCHAIN_INSTALL_FAILED', error, name); }
  done(options);
  return { id: name };
}
