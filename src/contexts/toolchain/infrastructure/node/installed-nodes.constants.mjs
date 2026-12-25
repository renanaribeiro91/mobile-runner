// A runtime just copied is scanned on its first run (2.4 s measured with Gatekeeper, 0.02 s after): the limit is
// only a guard against a hung binary, never the wait, so a slow scan cannot fall through to the host Node.
export const PROBE_LIMIT_MS = 30000;
export const SYSTEM_PROBE_LIMIT_MS = 5000;
