// @ts-check
import { waitWhileLocked } from '../../../connection/lock/device-lock.mjs';
import { AGENT_LOCK_WAIT_MS } from '../../../connection/lock/device-lock.constants.mjs';
import { GUARDED } from '../native/ios-native.constants.mjs';

/** A locked phone refuses every gesture: a failure is looked at once, the phone is unlocked when it has no passcode, and the action goes again; otherwise the person is told to unlock it and the action waits. */
export function withUnlock(/** @type {any} */ native, /** @type {{ ready: () => Promise<any> }} */ wda, /** @type {((text: string, severity?: string) => void) | undefined} */ note, /** @type {(ms: number) => Promise<any>} */ sleep) {
  const locked = (/** @type {any} */ client) => client.locked().catch(() => false);
  const guarded = (/** @type {Function} */ work) => async (/** @type {any[]} */ ...args) => {
    try { return await work(...args); }
    catch (error) {
      if (['OPERATION_UNSUPPORTED', 'ARGUMENT_INVALID', 'STALE_REF'].includes(/** @type {any} */ (error)?.code)) throw error;
      const client = await wda.ready().catch(() => undefined);
      if (!client || !await locked(client)) throw error;
      await client.unlock().catch(() => {});
      if (await locked(client)) await waitWhileLocked(() => locked(client), { onLocked: () => note?.('O aparelho está bloqueado. Desbloqueie a tela: o agente continua sozinho.', 'warn'), limitMs: AGENT_LOCK_WAIT_MS, sleep });
      else note?.('Desbloqueou o aparelho');
      return work(...args);
    }
  };
  for (const op of GUARDED) if (typeof native[op] === 'function') native[op] = guarded(native[op]);
  return native;
}
