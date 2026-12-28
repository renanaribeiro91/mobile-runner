// @ts-check
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { rename } from '../../../shared/files/content/raw-fs.mjs';
import { ownedPath } from '../../../shared/files/paths/owned-paths.mjs';
import { CALLS_FILE, USAGE_FILE } from './usage-files.constants.mjs';

/** @typedef {{ at: number, action: string, call?: string, conversation?: string, configDir?: string }} AgentCall */

/** @param {string} root the session's folder @param {AgentCall} call */
export async function addCall(root, call) { await appendFile(await ownedPath(root, CALLS_FILE), `${JSON.stringify(call)}\n`, { mode: 0o600 }); }

/** @param {string} root @returns {Promise<AgentCall[]>} */
export async function readCalls(root) {
  const text = await readFile(await ownedPath(root, CALLS_FILE), 'utf8').catch(() => '');
  return text.split('\n').flatMap(line => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } });
}

/** What was already read stays with the session: Claude Code deletes its own record after some weeks. @param {string} root @returns {Promise<any[]>} */
export async function readKept(root) {
  const kept = await readFile(await ownedPath(root, USAGE_FILE), 'utf8').then(text => JSON.parse(text), () => []);
  return Array.isArray(kept) ? kept : [];
}

/** @param {string} root @param {any[]} requests */
export async function keep(root, requests) {
  const file = await ownedPath(root, USAGE_FILE), fresh = await ownedPath(root, `${USAGE_FILE}.new`);
  await writeFile(fresh, JSON.stringify(requests), { mode: 0o600 });
  await rename(fresh, file);
}
