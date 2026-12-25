export const FLUSH_MS = 500;
export const MAX_BATCH = 200;
export const MAX_QUEUE = MAX_BATCH * 5;
// Streams are not stored: their body never ends while the page is open.
export const STREAM_TYPES = new Set(['Media', 'WebSocket', 'EventSource']);
// Console objects are read whole at the page as nodes: plain values, { $: text }, { $o, p } for objects and { $a, n, p } for arrays; a cut says so.
export const MAX_DEPTH = 8;
export const MAX_BYTES = 32 * 1024;
export const MAX_ARGS = 6;
export const RESOLVE_TIMEOUT_MS = 2000;
export const INLINE_CHARS = 80;
export const GROUPS = { startGroup: 'start', startGroupCollapsed: 'collapsed', endGroup: 'end' };
