/** A slow clock only covers a notice that never arrived (the core restarted); what keeps the view current is the core's notice. */
export const COVER_MS = 30000;
/** A read that failed is tried again soon (it is a call to the core on this machine), waiting a little longer each time. */
export const RETRY_FIRST_MS = 2000;
export const RETRY_MAX_MS = 4000;
