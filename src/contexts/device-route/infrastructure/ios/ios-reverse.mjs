// @ts-check
import net from 'node:net';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { IDLE, RETRY_MS, MAX_RETRY_MS, OPEN_MS } from './ios-reverse.constants.mjs';

/**
 * The iPhone's `adb reverse`: the app on a physical iPhone opens 127.0.0.1:<port> of the phone and reaches 127.0.0.1:<port> of this Mac.
 * Every byte rides a connection the Mac opened to the relay inside the Runner's WebDriverAgent (`open()`: usbmux on the cable, the CoreDevice tunnel or the Wi-Fi),
 * so nothing has to reach the Mac from the network: a VPN that captures the local network, or one that comes and goes during the session, does not matter.
 * Protocol in wda-relay.m. `add(port)` answers once the phone listens on that port (its first `R`), so the app opens only when its address works.
 * A pool connection lost after that (cable out, network change, the agent restarting) is opened again on its own, waiting a little longer after each failure in a row (up to 5 s), never polling while it works.
 * @param {{ open: () => Promise<import('node:net').Socket>, token: () => string, connect?: (port: number) => import('node:net').Socket, idle?: number, retryMs?: number, maxRetryMs?: number, openMs?: number, onState?: (state: 'up' | 'down') => void }} deps
 */
export function createIosReverse({ open, token, connect = port => net.connect(port, '127.0.0.1'), idle = IDLE, retryMs = RETRY_MS, maxRetryMs = MAX_RETRY_MS, openMs = OPEN_MS, onState = () => {} }) {
  // `down` once when a route that worked loses its tunnel, `up` once when it is back: the session says both.
  let down = false;
  const report = (/** @type {'up' | 'down'} */ state) => { if ((state === 'down') === down) return; down = state === 'down'; onState(state); };
  /** @type {Map<number, { waiting: number, live: Set<import('node:net').Socket>, delay: number, timer?: NodeJS.Timeout, deadline: number, closed: boolean, ready: boolean, opened: Promise<() => Promise<void>>, settle: (error?: any) => void }>} */
  const ports = new Map();

  function fill(/** @type {number} */ port) {
    const pool = ports.get(port);
    if (!pool || pool.closed || pool.timer) return;
    while (pool.waiting < idle) { pool.waiting++; void one(port, pool); }
  }

  function failed(/** @type {number} */ port, pool, /** @type {any} */ error) {
    pool.waiting--;
    if (pool.closed) return;
    // Before the first `R` there is no route yet: the caller hears why (and takes another way).
    if (!pool.ready && Date.now() >= pool.deadline) { pool.settle(error); return; }
    if (pool.ready) report('down');
    if (pool.timer) return;
    pool.timer = setTimeout(() => { pool.timer = undefined; fill(port); }, pool.delay);
    pool.timer.unref?.();
    pool.delay = Math.min(pool.delay * 2, maxRetryMs);
  }

  async function one(/** @type {number} */ port, pool) {
    /** @type {import('node:net').Socket} */
    let socket;
    try { socket = await open(); } catch (error) { failed(port, pool, error); return; }
    if (pool.closed) { socket.destroy(); pool.waiting--; return; }
    pool.live.add(socket);
    let stage = 'hello';
    /** @type {any} */
    let refusal;
    socket.once('close', () => {
      pool.live.delete(socket);
      if (stage !== 'piped') failed(port, pool, refusal ?? new RunnerError('IOS_REVERSE_FAILED', { reason: stage === 'hello' ? 'o agente do iPhone fechou o túnel antes de aceitar a porta' : 'o túnel do iPhone caiu' }));
    });
    socket.on('error', () => socket.destroy());
    socket.setNoDelay(true);
    const onData = (/** @type {Buffer} */ chunk) => {
      let at = 0;
      if (stage === 'hello') {
        // `E`: the token is not this agent's, or the port is taken on the phone.
        if (chunk[at++] !== 0x52) { refusal = new RunnerError('IOS_REVERSE_FAILED', { reason: `o agente do iPhone recusou a porta ${port} (já usada no aparelho, ou o agente é de outra sessão)` }); socket.destroy(); return; }
        stage = 'idle'; pool.delay = retryMs;
        if (!pool.ready) { pool.ready = true; pool.settle(); }
        report('up');
      }
      if (stage === 'idle' && at < chunk.length) {
        if (chunk[at++] !== 0x43) { socket.destroy(); return; }
        stage = 'piped'; pool.waiting--;
        socket.removeListener('data', onData);
        socket.pause();
        if (at < chunk.length) socket.unshift(chunk.subarray(at));
        fill(port);
        const local = connect(port);
        pool.live.add(local);
        local.once('close', () => { pool.live.delete(local); socket.destroy(); });
        socket.once('close', () => local.destroy());
        local.on('error', () => local.destroy());
        local.once('connect', () => { local.setNoDelay(true); socket.pipe(local); local.pipe(socket); socket.resume(); });
      }
    };
    socket.on('data', onData);
    socket.write(`MRR1 ${token()} ${port}\n`);
  }

  return {
    /** Opens 127.0.0.1:<port> on the phone onto 127.0.0.1:<port> of this Mac; resolves with the undo once the phone listens. @param {number} port */
    add(port) {
      const known = ports.get(port);
      if (known) return known.opened;
      const pool = /** @type {any} */ ({});
      pool.opened = new Promise((resolve, reject) => {
        Object.assign(pool, { waiting: 0, live: new Set(), delay: retryMs, deadline: Date.now() + openMs, closed: false, ready: false,
          settle: (/** @type {any} */ error) => {
            pool.settle = () => {};
            if (!error) { resolve(() => remove(port)); return; }
            void remove(port);
            reject(error?.code === 'IOS_REVERSE_FAILED' ? error : new RunnerError('IOS_REVERSE_FAILED', { reason: `o Mac não abriu o túnel até o iPhone (${error?.message ?? 'sem motivo'})` }));
          } });
        ports.set(port, pool);
        fill(port);
      });
      return pool.opened;
    },
    /** The ports routed now. */
    ports: () => [...ports.keys()],
    /** Ends every route: the phone closes its listeners when their pool connections end. */
    close: async () => { for (const port of [...ports.keys()]) await remove(port); },
  };

  async function remove(/** @type {number} */ port) {
    const pool = ports.get(port);
    if (!pool) return;
    ports.delete(port);
    pool.closed = true;
    clearTimeout(pool.timer);
    for (const socket of pool.live) socket.destroy();
    // Stopped before the phone listened: whoever asked is still waiting for an answer.
    if (!pool.ready) pool.settle(new RunnerError('IOS_REVERSE_FAILED', { reason: 'a rota foi encerrada antes de abrir' }));
  }
}
