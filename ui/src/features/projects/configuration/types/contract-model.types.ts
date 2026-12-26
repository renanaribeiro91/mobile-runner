export type PlatformId = 'web' | 'android' | 'ios';
export type Cell = { scripts: string[]; port?: number; args?: string[]; flavor?: string; scheme?: string };
export type Platforms = Partial<Record<PlatformId, Cell>>;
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
/** What is said about the file, while the branch it was said about is shown. */
export type ContractNote = { branch: string; text: string; failed: boolean };
