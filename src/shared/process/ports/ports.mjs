import net from 'node:net';
import { RunnerError, requireCondition } from '../../domain/errors/errors.mjs';

function bindable(port, host) {
  const server = net.createServer();
  return new Promise((resolve, reject) => {
    server.once('error', error => {
      if (['EADDRINUSE', 'EACCES'].includes(error.code)) resolve(false);
      else if (['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)) resolve(true);
      else reject(error);
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

// macOS lets 127.0.0.1 and :: bind beside another program's listener on a specific address (ng serve on localhost takes ::1), so every one is checked.
export async function portFree(port) {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) if (!(await bindable(port, host))) return false;
  return true;
}

// The bound socket is the reservation. Port numbers on disk are never ownership proof.
export async function reserveLoopbackPort(preferred = 0, { fixed = false } = {}) {
  requireCondition(Number.isInteger(preferred) && preferred >= 0 && preferred <= 65535, 'PORT_RESERVATION_FAILED');
  let socket;
  for (let port = preferred; port <= Math.min(65535, preferred + (preferred && !fixed ? 20 : 0)); port++) {
    if (preferred && !(await portFree(port))) continue;
    socket = net.createServer();
    try {
      await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(port, '127.0.0.1', resolve); });
      break;
    } catch (error) {
      if (!preferred || !['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
      socket = undefined;
    }
  }
  if (!socket) throw new RunnerError('PORT_IN_USE');
  const address = socket.address(); requireCondition(address && typeof address !== 'string', 'PORT_RESERVATION_FAILED');
  let released = false;
  return { port: address.port, host: '127.0.0.1', async release() {
    if (released) return;
    released = true;
    await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  } };
}
