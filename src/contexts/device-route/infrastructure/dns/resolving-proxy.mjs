import dns from 'node:dns/promises';
import net from 'node:net';
import { publicAddress } from './dns-failure.mjs';
import { IDLE_MS, CONNECT_MS } from './resolving-proxy.constants.mjs';

/** The address the system DNS gives; a public resolver answers only when the system one says the name does not exist. */
export async function resolveHost(host, { system = name => dns.lookup(name).then(item => item.address), publicLookup = publicAddress } = {}) {
  try { return await system(host); }
  catch (error) { if (error?.code !== 'ENOTFOUND') throw error; const address = await publicLookup(host); if (!address) throw error; return address; }
}

/** Loopback HTTPS (CONNECT) proxy for a Runner browser window: tunnels bytes untouched, only resolves the name with the rule above. */
export async function startResolvingProxy(options = {}) {
  const sockets = new Set();
  const track = socket => { sockets.add(socket); socket.setTimeout(IDLE_MS, () => socket.destroy()); socket.once('close', () => sockets.delete(socket)); return socket; };
  const server = net.createServer(client => {
    track(client);
    client.on('error', () => {});
    client.once('data', async head => {
      const match = /^CONNECT ([^\s:]+):(\d+) HTTP\/1\.[01]\r\n/.exec(head.toString('latin1'));
      if (!match) { client.end('HTTP/1.1 405 Method Not Allowed\r\n\r\n'); return; }
      try {
        const address = await resolveHost(match[1], options);
        if (client.destroyed) return;
        const upstream = track(net.connect(Number(match[2]), address));
        let connected = false;
        // The browser is answered while the tunnel never opened; once it did, cutting it is the only honest signal.
        upstream.on('error', () => { if (connected) client.destroy(); else client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); });
        const timer = setTimeout(() => upstream.destroy(new Error('connect timeout')), options.connectMs ?? CONNECT_MS);
        client.once('close', () => { clearTimeout(timer); upstream.destroy(); });
        upstream.once('close', () => { clearTimeout(timer); if (connected) client.destroy(); });
        upstream.once('connect', () => { connected = true; clearTimeout(timer); client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); upstream.pipe(client); client.pipe(upstream); });
      } catch { client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, stop: () => new Promise(resolve => { server.close(resolve); for (const socket of sockets) socket.destroy(); }) };
}
