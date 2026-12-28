// @ts-check
import { CALL_ID, STARTS } from './call-trace.constants.mjs';

/**
 * Follows one tool call to the session it was about, and tells the Runner, so the session can show what the agent spent on it. Only ids are told, never what was asked or answered.
 * @param {any} params of `tools/call` @param {{ annotations: any, name: string }} tool @param {import('../../tools/catalog/tool.d.mts').Call} call @param {string} [client] who is connected, when it said so @param {NodeJS.ProcessEnv} [env]
 */
export function traceCall(params, tool, call, client, env = process.env) {
  /** @type {string | undefined} */
  let session;
  /** @type {string | undefined} */
  let started;
  return {
    /** @type {import('../../tools/catalog/tool.d.mts').Call} */
    call: Object.defineProperty(async (/** @type {string} */ channel, /** @type {object} */ payload) => {
      session ??= /** @type {any} */ (payload)?.sessionId;
      const result = await call(channel, payload);
      if (STARTS.has(channel)) started = (result?.started ?? result)?.id ?? started;
      return result;
    }, 'opened', { get: () => /** @type {any} */ (call).opened }),
    tell: () => {
      const sessionId = started ?? session, id = params?._meta?.[CALL_ID], conversation = env.CLAUDE_CODE_SESSION_ID;
      const traced = typeof id === 'string' && conversation;
      if (!sessionId || !(traced || client)) return;
      void call('agents.call', { sessionId, action: tool.annotations?.title ?? tool.name, ...(traced ? { call: id, conversation, configDir: env.CLAUDE_CONFIG_DIR ?? '' } : {}) }).catch(() => {});
    },
  };
}
