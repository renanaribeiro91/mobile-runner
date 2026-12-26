import type { AccessGroup, AccessItem } from '../../access/types/access.types';

export type Props = { connected: boolean; missing: { group: AccessGroup; entry: AccessItem }[]; accessUnread: boolean; failure: string };
