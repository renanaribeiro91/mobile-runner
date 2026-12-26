import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';
import { codePattern } from '../constants/runner-error.constants.ts';
import type { PlanItemAction, Notice } from '../types/runner-error.types';

export function errorOf(error: unknown): { code: string; prerequisites: string[]; problem?: string; reason?: string; cause?: string } {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const message = raw.replace(/^Error:\s*/, '').replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
  try {
    const value: unknown = JSON.parse(message);
    if (value && typeof value === 'object') {
      const data = value as { code?: unknown; prerequisites?: unknown; problem?: unknown; reason?: unknown; cause?: unknown };
      if (typeof data.code === 'string' && codePattern.test(data.code) && Array.isArray(data.prerequisites)) {
        return { code: data.code, prerequisites: data.prerequisites.filter((item): item is string => typeof item === 'string' && codePattern.test(item)), ...(typeof data.problem === 'string' ? { problem: data.problem } : {}), ...(typeof data.reason === 'string' ? { reason: data.reason } : {}), ...(typeof data.cause === 'string' ? { cause: data.cause } : {}) };
      }
    }
  } catch { /* Not an envelope: unknown failure. */ }
  return { code: 'CORE_FAILURE', prerequisites: [] };
}

/** A failure found by the window itself, read by `errorOf` like the ones the core sends. */
export const failure = (code: string) => new Error(JSON.stringify({ code, prerequisites: [] }));

export function messageFor(code: string): string {
  return errorMessages[code] ?? errorMessages.CORE_FAILURE;
}

/** What to show for a failure: the Runner's own sentence for it (or the more specific one it sent), with the tool's exact cause when there is one. */
export function explain(error: unknown): string {
  const { code, reason, cause } = errorOf(error);
  return `${reason ?? messageFor(code)}${cause ? ` Causa: ${cause}` : ''}`;
}

/** The text for a code plus the fix the core offered for it, so the screen shows one message with one button. */
export function noticeFor(code: string, action?: PlanItemAction): Notice {
  return action ? { text: messageFor(code), action } : { text: messageFor(code) };
}
