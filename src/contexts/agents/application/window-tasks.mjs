// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { ANSWER_MS } from './window-tasks.constants.mjs';

/**
 * What only the window can do (compose the mirrored phones, record the picture it paints): the core asks, the window answers. The agent's request then runs the very action of the button.
 * @param {{ post: (task: { id: string, task: string, payload: any }) => void, answerMs?: number }} deps
 */
export function createWindowTasks({ post, answerMs = ANSWER_MS }) {
  /** @type {Map<string, { resolve: (value: any) => void, reject: (error: unknown) => void, timer: NodeJS.Timeout }>} */
  const waiting = new Map();
  const take = (/** @type {string} */ id) => { const call = waiting.get(id); waiting.delete(id); clearTimeout(call?.timer); return call; };
  return {
    /** @param {string} task @param {any} [payload] @returns {Promise<any>} */
    ask: (task, payload = {}) => new Promise((resolve, reject) => {
      const id = randomUUID();
      waiting.set(id, { resolve, reject, timer: setTimeout(() => take(id)?.reject(new RunnerError('WINDOW_NOT_ANSWERING')), answerMs) });
      post({ id, task, payload });
    }),
    /** @param {{ id: string, ok: boolean, result?: any, code?: string, reason?: string }} answer */
    done({ id, ok, result, code, reason }) {
      const call = take(id);
      if (!call) return;
      if (ok) call.resolve(result); else call.reject(new RunnerError(code ?? 'CORE_FAILURE', reason ? { reason } : undefined));
    },
  };
}
