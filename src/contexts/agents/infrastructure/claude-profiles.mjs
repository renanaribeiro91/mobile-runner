// @ts-check
import { readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FILE, LIMIT } from './claude-profiles.constants.mjs';

const DEFAULT_DIR = () => path.join(os.homedir(), '.claude');

/**
 * The Claude configuration folders that actually use this Runner: the default one (`~/.claude`, `null` here) and every
 * `CLAUDE_CONFIG_DIR` a Claude connected to the Runner's MCP with. The Copiloto and the MCP connection are kept in each.
 * @param {string} dataDir @returns {Promise<(string | null)[]>}
 */
export async function claudeProfiles(dataDir) {
  const seen = await readFile(path.join(dataDir, FILE), 'utf8').then(text => JSON.parse(text), () => []);
  const kept = Array.isArray(seen) ? seen.filter(dir => typeof dir === 'string' && path.isAbsolute(dir) && dir !== DEFAULT_DIR()) : [];
  const alive = await Promise.all(kept.map(dir => stat(dir).then(info => info.isDirectory() ? dir : null, () => null)));
  return [null, ...alive.filter(dir => dir !== null)];
}

/** Remembers the folder a connected Claude runs with; the default folder and anything that is not an existing absolute folder are ignored. @param {string} dataDir @param {unknown} dir */
export async function recordClaudeProfile(dataDir, dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir === DEFAULT_DIR() || /[\0\r\n]/.test(dir)) return false;
  if (!await stat(dir).then(info => info.isDirectory(), () => false)) return false;
  const current = (await claudeProfiles(dataDir)).filter(item => item !== null);
  if (current.includes(dir)) return false;
  await writeFile(path.join(dataDir, FILE), `${JSON.stringify([dir, ...current].slice(0, LIMIT))}\n`, { mode: 0o600 });
  return true;
}

/** The environment that points the claude CLI at one profile: the default one runs without `CLAUDE_CONFIG_DIR`. @param {string | null} dir */
export function profileEnv(dir, base = process.env) {
  const env = { ...base };
  if (dir) env.CLAUDE_CONFIG_DIR = dir; else delete env.CLAUDE_CONFIG_DIR;
  return env;
}
