// @ts-check
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { OPENED_BY_MACOS, REOPENED_ARG } from './reopen-app.constants.mjs';

/** @typedef {{ platform?: string, env?: NodeJS.ProcessEnv, argv?: string[], execPath?: string, pid?: number, uid?: number, print?: (service: string) => string }} Here */

const printService = (/** @type {string} */ service) => spawnSync('/bin/launchctl', ['print', service], { encoding: 'utf8', timeout: 2000 }).stdout ?? '';

/**
 * Opens the app again once this one has ended. On macOS only a program the system opened hears the local network: one started by the Runner that is ending stays deaf to it, with the permission on
 * and no error, and never finds an Android on the Wi-Fi. So there it is the system that opens it.
 * @param {{ isPackaged: boolean, relaunch: (options?: any) => void }} app @param {Here} [here]
 */
export function reopenApp(app, { platform = process.platform, env = process.env, execPath = process.execPath } = {}) {
  if (platform !== 'darwin' || !app.isPackaged) return app.relaunch();
  const data = env.MR_DATA_DIR ? ['--env', `MR_DATA_DIR=${env.MR_DATA_DIR}`] : [];
  app.relaunch({ execPath: '/usr/bin/open', args: ['-n', ...data, path.resolve(execPath, '../../..'), '--args', REOPENED_ARG] });
}

/** Whether this Runner was started by another one (an update made by a version that did it so) instead of by macOS. @param {{ isPackaged: boolean }} app @param {Here} [here] */
export function startedByRunner(app, { platform = process.platform, env = process.env, argv = process.argv, pid = process.pid, uid = process.getuid?.(), print = printService } = {}) {
  const name = env.XPC_SERVICE_NAME ?? '';
  if (platform !== 'darwin' || !app.isPackaged || argv.includes(REOPENED_ARG) || !OPENED_BY_MACOS.test(name)) return false;
  return Number(print(`gui/${uid}/${name}`).match(/^\s*pid = (\d+)/m)?.[1]) !== pid;
}
