import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { KEYCHAIN } from './secrets.constants.mjs';

/**
 * The vault key on macOS: a generic Keychain item created and read by Apple's own /usr/bin/security, whose signature never
 * changes, so reinstalling or updating the app (a new signing identity) keeps reading what was stored. Electron's
 * safeStorage ties its key to the app's signature and loses it at every reinstall.
 */
export function createSecurityKeychain({ run = exec } = {}) {
  async function get() {
    try { return (await run('/usr/bin/security', ['find-generic-password', '-s', KEYCHAIN.service, '-a', KEYCHAIN.account, '-w'], { timeout: 20000 })).stdout.trim() || null; }
    catch (error) { if (error.code === 44) return null; throw new RunnerError('SECRET_STORAGE_UNAVAILABLE'); }
  }
  /** The command goes by standard input: as an argument, the key would show to any program that lists the processes. */
  async function set(/** @type {string} */ value) {
    requireCondition(/^[A-Za-z0-9+/=]+$/.test(value), 'SECRET_STORAGE_UNAVAILABLE');
    const running = run('/usr/bin/security', ['-i'], { timeout: 20000 });
    running.child?.stdin?.on('error', () => {});
    running.child?.stdin?.end(`add-generic-password -s ${KEYCHAIN.service} -a ${KEYCHAIN.account} -w ${value} -U\n`);
    await running.catch(() => {});
    // `security -i` ends well even when the command fails: only reading the key back proves it was kept.
    if (await get() !== value) throw new RunnerError('SECRET_STORAGE_UNAVAILABLE');
  }
  return { get, set };
}

export const securityKeychain = createSecurityKeychain();
