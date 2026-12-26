import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const configSchema = JSON.parse(await readFile(new URL('../../../../contracts/schemas/configuration-contract.schema.json', import.meta.url), 'utf8'));
const manifestSchema = JSON.parse(await readFile(new URL('../../../../contracts/schemas/repository-manifest.schema.json', import.meta.url), 'utf8'));
const validConfig = ajv.compile(configSchema);
const validManifest = ajv.compile(manifestSchema);

export async function loadRepositoryManifest(repoId, root = dataDir) {
  requireCondition(typeof repoId === 'string' && /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/.test(repoId), 'MANIFEST_INVALID');
  let file;
  try { file = await ownedPath(root, `projects/${repoId}/manifest.json`, { existing: true }); }
  catch { throw new RunnerError('MANIFEST_INVALID'); }
  try {
    const match = JSON.parse(await readFile(file, 'utf8'));
    requireCondition(match.id === repoId && match.kind === 'app' && validManifest(match), 'MANIFEST_INVALID');
    return match;
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    throw new RunnerError('MANIFEST_INVALID');
  }
}

export async function loadConfigurationContract(repoId, root = dataDir) {
  const manifest = await loadRepositoryManifest(repoId, root);
  try {
    const file = await ownedPath(root, `projects/${repoId}/${manifest.configurationContractRef}`, { existing: true });
    const contract = JSON.parse(await readFile(file, 'utf8'));
    requireCondition(validConfig(contract) && contract.repositoryId === repoId &&
      (contract.status === 'VERIFIED' || (manifest.kind === 'app' && contract.status === 'AUDIT_CANDIDATE')), 'MANIFEST_INVALID');
    return contract;
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    throw new RunnerError('MANIFEST_INVALID');
  }
}

export function requiredFields(contract, { stage, variant, platform, manifest }) {
  requireCondition(manifest?.id === contract.repositoryId && Object.hasOwn(manifest.stages, stage) && contract.stageProfiles.includes(stage), 'STAGE_UNSUPPORTED');
  requireCondition(Object.hasOwn(manifest.platforms, platform) && manifest.platforms[platform] !== null, 'PLATFORM_UNSUPPORTED');
  requireCondition(manifest.variants.length ? manifest.variants.includes(variant) : !variant, 'CONFIG_INVALID');
  return contract.fieldDefinitions
    .filter(field => (!field.stages.length || field.stages.includes(stage)) && field.platforms.includes(platform) && (!field.variants || field.variants.includes(variant)))
    .map(field => ({ key: field.name, sensitivity: field.sensitivity, destination: field.destination,
      ...((field.optional || !field.stages.length) ? { optional: true } : {}) }));
}

