import dgram from 'node:dgram';
import { readFile } from 'node:fs/promises';
import dns from 'node:dns';
import https from 'node:https';
import tls from 'node:tls';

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

export const PUBLIC_DOH = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'];
let roots;
// Corporate TLS inspection roots live in the OS store, not in Node's bundle.
const trustedRoots = () => roots ??= [...tls.rootCertificates, ...(typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : [])];

/** One question over HTTPS (RFC 8484): a VPN that drops public DNS on UDP 53 still lets HTTPS through. */
function askOverHttps(url, query, timeoutMs) {
  return new Promise(resolve => {
    const request = https.request(url, { method: 'POST', ca: trustedRoots(), timeout: timeoutMs, headers: { 'content-type': 'application/dns-message', accept: 'application/dns-message' } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', () => resolve(null));
      response.on('end', () => {
        const answer = Buffer.concat(chunks);
        if (response.statusCode !== 200 || answer.length < 12 || answer.length > 65535) return resolve(null);
        answer[0] = query[0]; answer[1] = query[1];
        resolve(answer);
      });
    });
    request.on('error', () => resolve(null));
    request.on('timeout', () => request.destroy());
    request.end(query);
  });
}

/** The public internet's answer, over HTTPS first and plain UDP second; only NOERROR with records counts. */
export async function askPublic(query, { dohServers = PUBLIC_DOH, publicServers = ['1.1.1.1', '8.8.8.8'], timeoutMs = 3000, upstreamPort = 53 } = {}) {
  const good = answer => answer && rcodeOf(answer) === 0 && answer.readUInt16BE(6) > 0;
  for (const url of dohServers) { const answer = await askOverHttps(url, query, timeoutMs); if (good(answer)) return answer; }
  for (const server of publicServers) { const answer = await ask(server, query, timeoutMs, upstreamPort); if (good(answer)) return answer; }
  return null;
}

/** A recursive A question for one name. */
export const questionFor = host => Buffer.concat([Buffer.from([Math.random() * 256, Math.random() * 256, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
  ...host.split('.').filter(Boolean).map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])), Buffer.from([0, 0, 1, 0, 1])]);

/** First IPv4 among the answers (CNAMEs before it are skipped); undefined when there is none. */
export function firstAddress(packet) {
  if (!packet || packet.length < 12) return undefined;
  const skipName = at => { while (at < packet.length) { const length = packet[at]; if (length === 0) return at + 1; if ((length & 0xc0) === 0xc0) return at + 2; at += length + 1; } return packet.length; };
  let at = 12;
  for (let count = packet.readUInt16BE(4); count > 0; count -= 1) at = skipName(at) + 4;
  for (let count = packet.readUInt16BE(6); count > 0 && at + 10 <= packet.length; count -= 1) {
    at = skipName(at);
    const type = packet.readUInt16BE(at), length = packet.readUInt16BE(at + 8);
    at += 10;
    if (type === 1 && length === 4 && at + 4 <= packet.length) return [...packet.subarray(at, at + 4)].join('.');
    at += length;
  }
  return undefined;
}

/**
 * The DNS servers the system uses now, read on each question: a VPN that comes up or goes away mid-session changes them (`/etc/resolv.conf` follows the
 * primary service on macOS and Linux), and Node's own list is the one of the moment the process started. Without the file (Windows), Node's list.
 */
export async function currentDnsServers({ read = () => readFile('/etc/resolv.conf', 'utf8'), fallback = () => dns.getServers() } = {}) {
  const listed = await read().then(text => [...text.matchAll(/^\s*nameserver\s+(\S+)/gm)].map(match => match[1]), () => []);
  return listed.length ? listed : fallback();
}

/**
 * Local DNS for an emulator: answers what the system DNS answers, and only on NXDOMAIN asks a public resolver.
 * A split-horizon DNS (VPN) denies public names of its own zone; timeouts and SERVFAIL are never second-guessed.
 * Plain UDP, loopback sources only (macOS lets a user bind port 53 on the wildcard address but not on 127.0.0.1, so the filter is on the source).
 */
export async function startDnsFallback({ system = currentDnsServers, dohServers = PUBLIC_DOH, publicServers = ['1.1.1.1', '8.8.8.8'], port = 53, address = '0.0.0.0', timeoutMs = 3000, upstreamPort = 53 } = {}) {
  const socket = dgram.createSocket('udp4');
  let stopped = false;
  socket.on('message', async (query, remote) => {
    if (remote.address !== '127.0.0.1' || query.length < 12) return;
    try {
      let answer = null;
      for (const server of typeof system === 'function' ? await system() : system) { answer = await ask(server, query, timeoutMs, upstreamPort); if (answer) break; }
      if (!answer) return;
      if (rcodeOf(answer) === NXDOMAIN) answer = await askPublic(query, { dohServers, publicServers, timeoutMs, upstreamPort }) ?? answer;
      if (!stopped) socket.send(answer, remote.port, remote.address);
    } catch { /* one bad question never takes the resolver down */ }
  });
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.bind(port, address, resolve); });
  socket.on('error', () => {});
  return { port: socket.address().port, stop: () => new Promise(resolve => { if (stopped) return resolve(); stopped = true; socket.close(resolve); }) };
}
