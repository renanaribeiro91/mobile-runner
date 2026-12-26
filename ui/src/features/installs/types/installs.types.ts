import type { InstallOperation } from '../../../../../src/contexts/installs/domain/install-operation.mjs';

export type Snapshot = { operations: InstallOperation[]; error: boolean; ready: boolean };
/** The request as the core resolves it (device, key), read once per choice: what the install in progress and the last one are derived from, in the list the screen already follows. */
export type InstallAsk = Pick<InstallOperation, 'key' | 'kind' | 'request'>;
