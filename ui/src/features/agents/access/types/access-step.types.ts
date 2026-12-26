import type { AccessGroup, GrantFailure } from './access.types';

export type Props = { groups: AccessGroup[]; missing: number; accessUnread: boolean; granting: string; grantFailure: GrantFailure | null; onGrant: (id: string) => void };
