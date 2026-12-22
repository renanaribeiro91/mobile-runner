// @ts-check
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import { dataDir } from '../../../shared/files/paths.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { withFileLock } from '../../../shared/files/toolchain-locks.mjs';

const defaults = { schemaVersion: 1, registryUrl: null, allowRegistryTlsRelaxation: true, remoteHostAllowlist: [], logMaxBytes: 52428800, iosSigningTeam: null, agentControlAll: false };
const keys = new Set(Object.keys(defaults));
function validate(value) {
  requireCondition(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.has(key)) && value.schemaVersion === 1, 'CONFIG_INVALID');
  if (value.registryUrl !== null) {
    let url; try { url = new URL(value.registryUrl); } catch { throw new RunnerError('CONFIG_INVALID'); }
    requireCondition(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash, 'CONFIG_INVALID');
  }
  requireCondition(typeof value.allowRegistryTlsRelaxation === 'boolean', 'CONFIG_INVALID');
  requireCondition(Array.isArray(value.remoteHostAllowlist) && value.remoteHostAllowlist.every(item => typeof item === 'string' && /^[a-z0-9.-]+$/i.test(item)), 'CONFIG_INVALID');
  requireCondition(Number.isSafeInteger(value.logMaxBytes) && value.logMaxBytes > 0, 'CONFIG_INVALID');
  requireCondition(value.iosSigningTeam === null || (typeof value.iosSigningTeam === 'string' && /^[A-Z0-9]{10}$/.test(value.iosSigningTeam)), 'CONFIG_INVALID');
  requireCondition(typeof value.agentControlAll === 'boolean', 'CONFIG_INVALID');
  return value;
}
/**
 * What was saved by this or another version of the app, made valid: a field the app no longer knows is dropped and a
 * known field with an invalid value goes back to its default. Settings never block a plan.
 */
function sanitize(raw) {
  const notes = [];
  const valid = raw && typeof raw === 'object' && !Array.isArray(raw);
  if (!valid) notes.push('arquivo inválido');
  const source = valid ? raw : {};
  const value = structuredClone(defaults);
  for (const key of Object.keys(source)) {
    if (!keys.has(key)) { notes.push(`campo "${key}" removido`); continue; }
    if (key === 'schemaVersion') continue;
    try { validate({ ...defaults, [key]: source[key] }); value[key] = source[key]; }
    catch { notes.push(`valor inválido de "${key}" voltou ao padrão`); }
  }
  return { value, notes };
}
async function persist(value, root) {
  const file = await ownedPath(root, 'settings.json');
  const temporary = await ownedPath(root, `settings-${randomUUID()}.tmp`);
  try {
    const output = await open(temporary, 'wx', 0o600);
    try { await output.writeFile(JSON.stringify(value)); await output.sync(); } finally { await output.close(); }
    await rename(temporary, file);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
export async function getSettings(root = dataDir) {
  let raw;
  try { raw = JSON.parse(await readFile(await ownedPath(root, 'settings.json', { existing: true }), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return structuredClone(defaults); if (error instanceof RunnerError) throw error; raw = null; }
  const { value, notes } = sanitize(raw);
  if (notes.length) {
    console.error(`[runner] Ajustes: ${notes.join('; ')}; arquivo regravado.`);
    await persist(value, root).catch(() => {});
  }
  return value;
}
const listeners = new Set();
/** Tells `listener(value)` after every successful write of the settings, wherever it came from (the screen, an imported configuration); returns how to stop. @param {(value: any) => void} listener */
export function onSettingsChanged(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export async function setSettings(patch, root = dataDir) {
  requireCondition(patch && typeof patch === 'object' && !Array.isArray(patch) && Object.keys(patch).every(key => key !== 'schemaVersion' && keys.has(key)), 'CONFIG_INVALID');
  await mkdir(root, { recursive: true, mode: 0o700 });
  return withFileLock(await ownedPath(root, 'settings.lock'), async () => {
    const value = validate({ ...await getSettings(root), ...patch, schemaVersion: 1 });
    await persist(value, root);
    for (const listener of listeners) try { listener(value); } catch { /* a listener never fails a save */ }
    return value;
  });
}
