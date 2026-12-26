// @ts-check
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { isStageName } from '../../../../../shared/domain/sessions/pipeline/stage.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { loadRepositoryManifest } from '../../../infrastructure/contracts/config-contracts.mjs';

/**
 * Replaces the environments of a project registered from a folder (bundled projects are read-only).
 * Flavor maps keep only environments that still exist; the result passes the same schema before it
 * replaces the saved manifest.
 */
export async function setRepositoryStages(id, stages, root = dataDir) {
  const entries = Object.entries(stages ?? {});
  requireCondition(entries.length >= 1 && entries.length <= 12 && entries.every(([name, stage]) => isStageName(name) && stage && typeof stage === 'object' &&
    Object.keys(stage).every(key => key === 'angularConfiguration') &&
    (stage.angularConfiguration === null || (typeof stage.angularConfiguration === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(stage.angularConfiguration)))), 'CONFIG_INVALID');
  const manifest = await loadRepositoryManifest(id, root);
  requireCondition(manifest.kind === 'app', 'MANIFEST_READ_ONLY');
  const next = { ...manifest, stages: Object.fromEntries(entries.map(([name, stage]) => [name, { angularConfiguration: stage.angularConfiguration }])) };
  const android = manifest.platforms.android;
  if (android?.flavorByStage) {
    const keep = map => Object.fromEntries(Object.entries(map ?? {}).filter(([name]) => Object.hasOwn(next.stages, name)));
    const { flavorByStage, ...rest } = android;
    next.platforms = { ...manifest.platforms, android: Object.keys(keep(flavorByStage)).length
      ? { ...rest, flavorByStage: keep(flavorByStage) } : rest };
  }
  const contractFile = await ownedPath(root, `projects/${id}/config.json`, { existing: true });
  const contract = { ...JSON.parse(await readFile(contractFile, 'utf8')), stageProfiles: Object.keys(next.stages) };
  const manifestFile = await ownedPath(root, `projects/${id}/manifest.json`, { existing: true });
  const previous = await readFile(manifestFile, 'utf8');
  const replace = async (file, text) => { const temporary = `${file}.${randomUUID()}.tmp`; await writeFile(temporary, text, { mode: 0o600, flag: 'wx' }); await rename(temporary, file); };
  await replace(manifestFile, JSON.stringify(next));
  try { await loadRepositoryManifest(id, root); }
  catch (error) { await replace(manifestFile, previous); throw error; }
  await replace(contractFile, JSON.stringify(contract));
  return { id, stages: next.stages };
}
