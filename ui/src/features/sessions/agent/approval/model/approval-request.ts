import type { Request } from '../types/agent-approval.types';

export const isRequest = (value: unknown): value is Request => {
  const item = value as Request | undefined;
  return !!item && (item.sessionId === undefined || typeof item.sessionId === 'string') && typeof item.id === 'string' && typeof item.op === 'string'
    && (item.app === undefined || typeof item.app === 'string') && (item.device === undefined || typeof item.device === 'string') && (item.groups === undefined || Array.isArray(item.groups)) && (item.sessions === undefined || Array.isArray(item.sessions));
};
