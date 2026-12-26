export type LinkView = { sessionId: string; repositoryId: string; label: string; alive: boolean; state: string; source?: 'local' | 'published'; fallbackReason?: 'stopped' | 'stopped-by-you' | 'failed' };
export type Source = 'local' | 'published';
