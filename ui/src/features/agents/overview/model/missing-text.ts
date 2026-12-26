import type { AccessGroup, AccessItem } from '../../access/types/access.types';

/** What is missing and on which computer or phone. */
export const missingText = (entry: AccessItem, group: AccessGroup) => `${entry.title} · ${group.id === 'computer' ? entry.where.replace(/^No/, 'no') : `${entry.where.replace(/^No/, 'no')} ${group.name.split(' · ')[0]}`}`;
