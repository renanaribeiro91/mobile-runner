// An open log view reads again when told its session wrote something, never on a clock: a burst of lines is one notice per window, a quiet session sends none.
export const LOGS_NOTICE_MS = 500;
