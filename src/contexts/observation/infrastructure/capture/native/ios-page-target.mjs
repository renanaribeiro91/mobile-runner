// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

/**
 * The page behind one inspector connection. From iOS 13 the page is a "target": commands travel wrapped and replies come back wrapped; older builds send no target and are driven directly.
 * @param {{ write: (message: object) => void, dead: () => void, commandTimeoutMs: number, onTarget: () => void, onTargetGone: () => void, onEvent: (method: string, params: any) => void }} deps
 *   `dead` is told when nothing at all came from the phone while a command waited: the link dropped (Wi-Fi), and closing it now reconnects instead of waiting minutes for TCP to notice.
 */
export function createPageTarget({ write, dead, commandTimeoutMs, onTarget, onTargetGone, onEvent }) {
  /** @type {string | undefined} */
  let targetId;
  let nextId = 0, heard = Date.now();
  /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const waiting = new Map();
  const use = (/** @type {string} */ id) => { targetId = id; onTarget(); };

  /** A reply that never comes (the page swapped during a navigation) fails the one command, as on Android, instead of holding every reading behind it. */
  const send = (/** @type {string} */ method, /** @type {object} */ params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      waiting.delete(id); reject(new RunnerError('CDP_TIMEOUT'));
      if (Date.now() - heard >= commandTimeoutMs) dead();
    }, commandTimeoutMs);
    waiting.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    if (targetId) write({ id: ++nextId, method: 'Target.sendMessageToTarget', params: { targetId, message: JSON.stringify({ id, method, params }) } });
    else write({ id, method, params });
  });

  function answer(/** @type {any} */ message) {
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) call?.reject(new Error(message.error.message)); else call?.resolve(message.result);
  }
  function read(/** @type {any} */ message) {
    if (message.id !== undefined) return answer(message);
    const { method, params } = message;
    // A page reports its frames as targets too: only the page itself is driven.
    if (method === 'Target.targetCreated') { const info = params.targetInfo; if (info && !info.isProvisional && (info.type ?? 'page') === 'page') use(info.targetId); return; }
    if (method === 'Target.didCommitProvisionalTarget') return use(params.newTargetId);
    // The page's own process ended (the WebContent crashed): a navigation commits its new target first, so only the target in use going away is a lost page.
    if (method === 'Target.targetDestroyed' && params.targetId === targetId) return onTargetGone();
    if (method === 'Target.dispatchMessageFromTarget') return receive(params.message);
    onEvent(method, params);
  }
  /** One message of the phone, as text; what cannot be read never ends the connection. */
  function receive(/** @type {string} */ text) {
    try { read(JSON.parse(text)); } catch { /* not for us */ }
  }

  return {
    send, receive,
    alive() { heard = Date.now(); },
    direct: () => !targetId,
    close() { for (const call of waiting.values()) call.reject(new RunnerError('CDP_DISCONNECTED')); waiting.clear(); },
  };
}
