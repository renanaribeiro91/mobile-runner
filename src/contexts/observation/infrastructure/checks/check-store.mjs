// @ts-check
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { CHECKS_FILE } from './check-store.constants.mjs';
// What was checked in a session, in a file of its own: the log keeps only its latest lines, and a failed check that left it would turn into an approved report.

/** @typedef {{ name: string, expected: string, got: string, ok?: boolean, ms?: number, proof?: string }} CheckRecord */

/** @param {string} sessionRoot @param {CheckRecord} record */
export const addCheck = (sessionRoot, record) => appendFile(path.join(sessionRoot, CHECKS_FILE), `${JSON.stringify(record)}\n`, { mode: 0o600 });

/** Oldest first; a session that checked nothing has none. @param {string} sessionRoot @returns {Promise<CheckRecord[]>} */
export async function readChecks(sessionRoot) {
  const text = await readFile(path.join(sessionRoot, CHECKS_FILE), 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
}
