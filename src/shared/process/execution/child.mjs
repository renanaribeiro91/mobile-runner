// @ts-check
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { promisify } from 'node:util';

/** Windows opens a console window for every child unless told to hide it. */
const hidden = (/** @type {object | undefined} */ options) => ({ windowsHide: true, ...options });

export const spawn = (/** @type {string} */ file, /** @type {readonly string[]} */ args, /** @type {import('node:child_process').SpawnOptions} */ options) => nodeSpawn(file, args, hidden(options));

/** @type {typeof nodeExecFile} */
export const execFile = /** @type {any} */ ((/** @type {string} */ file, /** @type {readonly string[]} */ args, /** @type {object | undefined} */ options, /** @type {any} */ callback) =>
  nodeExecFile(file, args, hidden(options), callback));
/** @type {any} */ (execFile)[promisify.custom] = (/** @type {string} */ file, /** @type {readonly string[]} */ args, /** @type {object | undefined} */ options) => promisify(nodeExecFile)(file, args, hidden(options));

/** Runs a program and resolves with what it printed: the one way the Runner waits for a short command. */
export const exec = promisify(execFile);
