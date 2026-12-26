import { invoke } from '../../../../../shared/runner/model/runner';

let prefetched: Promise<unknown> | null = null;
/** Reads the session list once the app is idle, so opening Sessões does not wait on the core. */
export function prefetchSessions() { prefetched ??= invoke('session.list', {}).catch(() => null); }
/** What was read ahead, once: after it, only a live read counts. */
export function takePrefetched() { const taken = prefetched; prefetched = null; return taken; }
