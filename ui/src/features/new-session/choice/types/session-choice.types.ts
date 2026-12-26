import type { Memory } from '../../../../shared/memory/types/last-choice.types';
import type { DeviceState } from '../../install/types/install-file.types';

export type SourceMode = 'local' | 'ref';
export type Objective = 'dev' | 'branch' | 'install';
export type Origin = 'branch' | 'file';
export type Availability = Record<string, Record<string, Record<string, { available: boolean; reason?: string }>>>;
export type ContractOptions = { names: { environments: Record<string, string>; variants: Record<string, string> }; availability: Availability; requires?: unknown[] };
export type Manifest = {
  displayName: string;
  defaultBranch?: string;
  stages: Record<string, unknown>;
  platforms: Record<string, object | null>;
  variants: string[];
  kind?: string;
};
export type Repository = { id: string; defaultBranch?: string; manifest: Manifest };
export type Link = { repositoryId: string; sourceMode: 'local' | 'ref'; ref?: string };
export type Selection = {
  repositoryId: string;
  stage: string;
  platform: string;
  variant: string;
  sourceMode: SourceMode;
  ref: string;
  device: string;
  androidUser: string;
  links: Link[];
};
export type LinkProvider = { repositoryId: string; name: string; label: string; startable: boolean; current: { branch: string | null; changes: number };
  running: { id: string; version: { sourceMode: 'local' | 'ref'; ref?: string }; branch?: string; port?: number; since?: string; users?: string[] }[] };
export type LinkRow = { name: string; variable: string; providers: LinkProvider[] };
export type Preflight = {
  status: 'DRAFT' | 'CHECKING' | 'READY' | 'BLOCKED' | 'INCOMPLETE' | 'ERROR';
  items: unknown[];
  planDigest: string | null;
  commitSha?: string;
  appVersion?: string;
  message?: string;
};
export type State = { selection: Selection; preflight: Preflight };
export type Action =
  | { type: 'repository'; repository?: Repository; memory?: Memory }
  | { type: 'catalog'; repositories: Repository[]; memory: Memory }
  | { type: 'options'; repository: Repository }
  | { type: 'field'; field: Exclude<keyof Selection, 'links'>; value: string }
  | { type: 'links'; value: Link[] }
  | { type: 'checking' }
  | { type: 'report'; report: Preflight }
  | { type: 'error'; message?: string };
export type Device = { id: string; name: string; state: DeviceState; physical?: boolean; created?: boolean; connection?: 'usb' | 'wifi'; view?: { available: boolean; reason?: string }; profiles?: { id: number; kind: 'work' | 'personal'; label: string; running: boolean }[] };
