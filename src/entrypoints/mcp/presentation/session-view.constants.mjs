// @ts-check
import { isLive, isEnded } from '../request/run/sessions.mjs';

/** What a session tool reads from: the sessions that run, and failing those the ones that ended (their logs, evidence and files stay). */
export const LIVE_THEN_ENDED = [isLive, isEnded];
