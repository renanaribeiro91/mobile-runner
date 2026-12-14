import dgram from 'node:dgram';
import dns from 'node:dns';

const NXDOMAIN = 3;
const rcodeOf = packet => packet.length > 3 ? packet[3] & 0x0f : -1;

/** A system server comes as `ip`, `ip:port`, `[ipv6]:port` or a bare IPv6 address. */
export function splitServer(server, defaultPort) {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(server);
  if (bracketed) return { host: bracketed[1], port: Number(bracketed[2] ?? defaultPort) };
  const withPort = /^([^:]+):(\d+)$/.exec(server);
  return withPort ? { host: withPort[1], port: Number(withPort[2]) } : { host: server, port: defaultPort };
}

function ask(server, query, timeoutMs, upstreamPort) {
  const { host, port } = splitServer(server, upstreamPort);
  return new Promise(resolve => {
    const socket = dgram.createSocket(host.includes(':') ? 'udp6' : 'udp4');
    const done = value => { clearTimeout(timer); try { socket.close(); } catch { /* already closed */ } resolve(value); };
    const timer = setTimeout(() => done(null), timeoutMs);
    // Only the upstream's answer to this very question counts: same transaction id.
    socket.on('message', answer => { if (answer.length >= 12 && answer[0] === query[0] && answer[1] === query[1]) done(answer); });
    socket.once('error', () => done(null));
    socket.send(query, port, host, error => { if (error) done(null); });
  });
}

/**
 * Local DNS for an emulator: answers what the system DNS answers, and only on NXDOMAIN asks a public resolver.
 * A split-horizon DNS (VPN) denies public names of its own zone; timeouts and SERVFAIL are never second-guessed.
 * Plain UDP, loopback sources only (macOS lets a user bind port 53 on the wildcard address but not on 127.0.0.1, so the filter is on the source).
 */
export async function startDnsFallback({ system = dns.getServers(), publicServers = ['1.1.1.1', '8.8.8.8'], port = 53, address = '0.0.0.0', timeoutMs = 3000, upstreamPort = 53 } = {}) {
  const socket = dgram.createSocket('udp4');
  let stopped = false;
  socket.on('message', async (query, remote) => {
    if (remote.address !== '127.0.0.1' || query.length < 12) return;
    try {
      let answer = null;
      for (const server of system) { answer = await ask(server, query, timeoutMs, upstreamPort); if (answer) break; }
      if (!answer) return;
      if (rcodeOf(answer) === NXDOMAIN) {
        for (const server of publicServers) {
          const fallback = await ask(server, query, timeoutMs, upstreamPort);
          if (fallback && rcodeOf(fallback) === 0 && fallback.readUInt16BE(6) > 0) { answer = fallback; break; }
        }
      }
      if (!stopped) socket.send(answer, remote.port, remote.address);
    } catch { /* one bad question never takes the resolver down */ }
  });
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.bind(port, address, resolve); });
  socket.on('error', () => {});
  return { port: socket.address().port, stop: () => new Promise(resolve => { if (stopped) return resolve(); stopped = true; socket.close(resolve); }) };
}
