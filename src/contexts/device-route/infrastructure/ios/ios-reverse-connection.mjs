// @ts-check
// One connection of the pool, from the moment the Mac opened it to the iPhone's relay: hello, the port listening, an app taking it, bytes both ways.
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

/**
 * @param {import('node:net').Socket} socket
 * @param {{ port: number, token: string, connect: (port: number) => import('node:net').Socket, live: Set<import('node:net').Socket>, listening: () => void, taken: () => void, lost: (error: Error) => void }} pool
 *   `listening`: the phone accepted the port; `taken`: an app is using this connection; `lost`: it ended before any app did. `live` holds every socket to destroy when the route ends.
 */
export function ridePoolConnection(socket, { port, token, connect, live, listening, taken, lost }) {
  live.add(socket);
  let stage = 'hello';
  /** @type {Error | undefined} */
  let refusal;
  socket.once('close', () => {
    live.delete(socket);
    if (stage !== 'piped') lost(refusal ?? new RunnerError('IOS_REVERSE_FAILED', { reason: stage === 'hello' ? 'o agente do iPhone fechou o túnel antes de aceitar a porta' : 'o túnel do iPhone caiu' }));
  });
  socket.on('error', () => socket.destroy());
  socket.setNoDelay(true);
  const onData = (/** @type {Buffer} */ chunk) => {
    let at = 0;
    if (stage === 'hello') {
      // `E`: the token is not this agent's, or the port is taken on the phone.
      if (chunk[at++] !== 0x52) { refusal = new RunnerError('IOS_REVERSE_FAILED', { reason: `o agente do iPhone recusou a porta ${port} (já usada no aparelho, ou o agente é de outra sessão)` }); socket.destroy(); return; }
      stage = 'idle';
      listening();
    }
    if (stage === 'idle' && at < chunk.length) {
      if (chunk[at++] !== 0x43) { socket.destroy(); return; }
      stage = 'piped';
      socket.removeListener('data', onData);
      socket.pause();
      if (at < chunk.length) socket.unshift(chunk.subarray(at));
      taken();
      const local = connect(port);
      live.add(local);
      local.once('close', () => { live.delete(local); socket.destroy(); });
      socket.once('close', () => local.destroy());
      local.on('error', () => local.destroy());
      local.once('connect', () => { local.setNoDelay(true); socket.pipe(local); local.pipe(socket); socket.resume(); });
    }
  };
  socket.on('data', onData);
  socket.write(`MRR1 ${token} ${port}\n`);
}
