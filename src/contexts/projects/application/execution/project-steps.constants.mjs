// A step may take as long as it writes output; this much silence means it is stuck (never less than the old total limit of 30 minutes).
export const STEP_IDLE_MS = 30 * 60 * 1000;
