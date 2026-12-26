import { declaredPlatforms, variableCells } from '../../../domain/run/project-run.mjs';
import { PROJECT_CONTRACT_FILE } from './project-contract.constants.mjs';
import { PLATFORMS } from '../../../../../shared/domain/devices/platforms.constants.mjs';

/** One rule for the Node version, shared by Plan and Start: the contract's "node" wins, then .nvmrc/.node-version, then engines.node. */
export function withContractNode(manifest, document) {
  return document?.node ? { ...manifest, nodeVersionSource: { kind: 'fixed', version: document.node } } : manifest;
}

/** The environments and variants the contract declares at the selected commit replace the ones seen at registration. */
export function withContractEnvironments(manifest, document) {
  if (!document?.environments) return manifest;
  const stages = Object.fromEntries(Object.keys(document.environments).map(name =>
    [name, { angularConfiguration: null, ...manifest.stages?.[name] }]));
  return { ...manifest, stages, variants: Object.keys(document.variants ?? {}) };
}

export function withContractPlatforms(manifest, document) {
  const generated = declaredPlatforms(document).filter(platform => platform !== 'web' && manifest.platforms?.[platform] == null);
  return generated.length ? { ...manifest, platforms: { ...manifest.platforms, ...Object.fromEntries(generated.map(platform => [platform, {}])) } } : manifest;
}

/**
 * Declared variables as configuration-contract fields delivered as process env. Names the configuration
 * contract already defines keep their existing definition. `owns`: the contract configures this platform, so
 * its variables list is complete and the built-in profile's fields do not apply there.
 */
export function withProjectFields(configurationContract, document, { owns = false } = {}) {
  if (!document) return configurationContract;
  const environments = Object.keys(document.environments);
  const stageProfiles = [...new Set([...configurationContract.stageProfiles, ...environments])];
  if (!document.variables?.length) return { ...configurationContract, stageProfiles };
  const kept = owns ? [] : configurationContract.fieldDefinitions;
  const known = new Set(kept.map(field => field.name));
  const added = document.variables.filter(variable => !known.has(variable.name)).map(variable => ({
    name: variable.name,
    sensitivity: 'secret',
    ...(variable.optional ? { optional: true } : {}),
    // An optional field with no restriction applies everywhere (stages []); one limited to some environments keeps the limit.
    // With variants or platforms the stages are the environments that have a configured cell inside the scope.
    stages: variable.variants || variable.platforms ? [...new Set(variableCells(document, variable).map(cell => cell.environment))] : variable.environments ?? (variable.optional ? [] : environments),
    platforms: variable.platforms ?? PLATFORMS,
    ...(variable.variants ? { variants: variable.variants } : {}),
    destination: { kind: 'process-env' },
    consumers: [PROJECT_CONTRACT_FILE],
    status: 'VERIFIED',
  }));
  return { ...configurationContract, stageProfiles, fieldDefinitions: [...kept, ...added] };
}

/** The project's own install script as a command, or undefined when it keeps the default. */
export const projectInstallCommand = document => document?.install ? ['npm', 'run', document.install] : undefined;

/** Projects this one can use running locally, each with the variable that receives its address. */
export const requirements = document => document?.requires ?? [];

/** The name the project offers to others while running, with its path; null when it offers none. */
export function providedOutput(document) {
  return document?.provides ? { label: document.provides.name, path: document.provides.path } : null;
}
