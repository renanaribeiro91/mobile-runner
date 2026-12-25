export type PlatformId = 'web' | 'android' | 'ios';
export type Cell = { scripts: string[]; port?: number; args?: string[]; flavor?: string; scheme?: string };
type Platforms = Partial<Record<PlatformId, Cell>>;
export type Variable = { name: string; environments?: string[]; variants?: string[]; platforms?: PlatformId[]; optional?: boolean };
export type Contract = {
  schemaVersion: 3; node?: string; install?: string;
  environments: Record<string, Platforms & { name?: string }>;
  variants?: Record<string, { name?: string; environments: Record<string, Platforms> }>;
  variables?: Variable[];
  provides?: { name: string; path: string; label?: string };
  requires?: { name: string; variable: string }[];
};
export type ContractView = {
  repositoryId: string; file: string; version: { branch: string; sha: string }; folderBranch: string; editable: boolean; present: boolean;
  contract: Contract | null; text?: string; invalid?: { message: string }; scripts: string[]; draft?: { contract: Contract; notes: string[] };
  availability?: Record<string, Record<string, Record<string, { available: boolean }>>>;
};
export const platformIds: PlatformId[] = ['web', 'android', 'ios'];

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
