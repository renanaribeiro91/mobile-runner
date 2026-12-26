import type { PlatformId, Platforms, Variable, Contract } from '../types/contract-model.types';
import { PLATFORMS } from '../../../../../../src/shared/domain/devices/platforms.constants.mjs';

export const platformIds = PLATFORMS as PlatformId[];

const tables = (contract: Contract) => contract.variants ? Object.values(contract.variants).map(variant => variant.environments) : [contract.environments];

/** The platforms the contract configures anywhere. */
export const declaredPlatforms = (contract: Contract): PlatformId[] =>
  platformIds.filter(platform => tables(contract).some(table => Object.values(table).some(entry => entry[platform])));

/** The variables that apply in an environment: its scope reaches a cell the contract configures there (same rule as the Runner). */
export function variablesIn(contract: Contract, stage: string): Variable[] {
  const tablesByVariant: [string, Record<string, Platforms>][] = contract.variants ? Object.entries(contract.variants).map(([id, body]) => [id, body.environments]) : [['', contract.environments]];
  return (contract.variables ?? []).filter(variable => (!variable.environments || variable.environments.includes(stage))
    && (!variable.variants && !variable.platforms || tablesByVariant.some(([variant, table]) => (!variable.variants || variable.variants.includes(variant))
      && platformIds.some(platform => (!variable.platforms || variable.platforms.includes(platform)) && table[stage]?.[platform]))));
}

/** The project as the chosen version's contract describes it: its environments, variants and platforms, never the registration's. */
export function fromContract<P extends { manifest: object }>(project: P, contract: Contract): P {
  return { ...project, manifest: { ...project.manifest,
    stages: Object.fromEntries(Object.entries(contract.environments).map(([id, entry]) => [id, { angularConfiguration: null, ...(entry.name ? { name: entry.name } : {}) }])),
    platforms: Object.fromEntries(declaredPlatforms(contract).map(platform => [platform, {}])), variants: Object.keys(contract.variants ?? {}) } };
}
