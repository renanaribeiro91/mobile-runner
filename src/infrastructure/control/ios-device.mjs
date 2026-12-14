// @ts-check
import { RunnerError } from '../../domain/errors.mjs';

/** What stops the agent of the phone from being signed or trusted: only these send the session to the iPhone Mirroring. A locked phone or a cable out is the same for both ways, so it is reported, not worked around. */
export const FALLBACK_CODES = new Set(['WDA_NO_SIGNING_TEAM', 'WDA_SIGNING_FAILED', 'WDA_BUILD_FAILED', 'IOS_DEVELOPER_APP_UNTRUSTED']);
/** How long a session on the Mirroring waits before asking the agent of the phone to start again (a signing or trust problem the person has fixed meanwhile). */
const RETRY_NATIVE_MS = 5 * 60 * 1000;
const NO_PAGE = 'Sem o agente do iOS a página da WebView não entra na árvore: só o texto que aparece na tela (lido da imagem).';

/**
 * A physical iPhone is driven by the agent on the phone (`native`, WebDriverAgent signed with the person's team) and, when that cannot be signed, by the iPhone Mirroring
 * window (`mirroring`). This is the one adapter pair the session holds: each op goes to the way in use, `capabilities` shows which one that is (`mode()`) and what
 * it cannot do, and the failure that moved the session is kept as the reason. The agent's failing is noticed when it has failed (`wda.failure()`) or when an op meets it.
 * `ops` is the list of operations an adapter can have (the port's `OPS`).
 * The agent on the phone listens on all its interfaces and takes commands from whoever reaches it, cable or not, so `capabilities` says it is open on the network while it runs.
 * @param {{ wda: { failure: () => any, warm?: () => void }, native: any, web?: any, mirroring: any, ops: string[], now?: () => number }} deps
 */
export function createIosDevice({ wda, native, web, mirroring, ops, now = Date.now }) {
  let fellBack = false, retried = false, fellBackAt = 0;
  /** @type {any} */
  let cause;
  const moveToMirroring = (/** @type {any} */ error) => { fellBack = true; retried = false; fellBackAt = now(); cause = error; void mirroring.probe().catch(() => {}); };
  /** The way in use now. */
  const active = () => {
    const failure = wda.failure();
    if (fellBack && retried && !failure && native.state() === 'ready') { fellBack = false; cause = undefined; }
    else if (fellBack && now() - fellBackAt >= RETRY_NATIVE_MS) { fellBackAt = now(); retried = true; wda.warm?.(); }
    if (!fellBack && failure && FALLBACK_CODES.has(failure.code)) moveToMirroring(failure);
    return fellBack ? mirroring : native;
  };
  const delegate = (/** @type {string} */ op) => async (/** @type {any[]} */ ...args) => {
    if (!fellBack) {
      try { return await native[op](...args); }
      catch (error) { if (!FALLBACK_CODES.has(/** @type {any} */ (error)?.code)) throw error; moveToMirroring(error); }
    }
    if (typeof mirroring[op] !== 'function') throw new RunnerError('OPERATION_UNSUPPORTED', { reason: mirroring.unsupported?.[op] ?? 'O iPhone Mirroring não faz esta operação.' });
    return mirroring[op](...args);
  };

  const device = {
    mode: () => active() === native ? 'wda' : 'mirroring',
    /** Why the agent of the phone is not in use, when the session fell back to the Mirroring. */
    fallback: () => fellBack ? String(cause?.details?.reason ?? cause?.code ?? '') : '',
    state: () => active().state(),
    problem: () => active().problem?.() ?? '',
    reason: () => active().reason?.() ?? '',
    fallbackCode: () => fellBack ? String(cause?.code ?? '') : '',
    openOnNetwork: () => active() === native && native.state() === 'ready',
    get observesWeb() { return !fellBack && native.observesWeb; },
    get unsupported() { return active().unsupported; },
    get degraded() { return active().degraded; },
    rotate: (/** @type {'portrait' | 'landscape'} */ orientation) => {
      if (active() !== native) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'Girar a tela precisa do agente do iOS; o iPhone Mirroring não gira o aparelho.' });
      return native.rotate(orientation);
    },
  };
  for (const op of ops) Object.defineProperty(device, op, { enumerable: true, get: () => typeof active()[op] === 'function' ? delegate(op) : undefined });

  if (!web) return { native: device, web: undefined };
  /** @type {Record<string, any>} */
  const page = { ...web };
  const pageSide = {};
  for (const name of Object.keys(page).filter(key => key !== 'unsupported')) Object.defineProperty(pageSide, name, { enumerable: true, get: () => active() === native ? page[name] : undefined });
  Object.defineProperty(pageSide, 'unsupported', { enumerable: true, get: () => active() === native ? web.unsupported : { observe: NO_PAGE } });
  return { native: device, web: pageSide };
}
