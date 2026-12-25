export const PORT_OWNER_GRACE_MS = 3000;
export const PORT_OWNER_PAUSE_MS = 100;
export const OWNER_ERRORS = ['PORT_OWNER_MISMATCH', 'PORT_OWNER_UNVERIFIED'];
// Readiness is asked often at first, so a quick server is seen at once, and less often while a long compile runs.
export const READY_POLL_MIN_MS = 80;
export const READY_POLL_MAX_MS = 400;
