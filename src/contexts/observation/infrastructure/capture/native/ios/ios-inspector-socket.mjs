// The transport of Apple's Web Inspector: finding the Simulator's socket and reading its messages.
import net from 'node:net';
import { decodeBinary, encodeBinary } from '../../../../../../shared/text/plain/plist.mjs';

/** The Simulator's Web Inspector socket: launchd_sim holds `com.apple.webinspectord_sim.socket` under /private/var/tmp (older macOS: /private/tmp). With a `pid`, only the one that launchd_sim process holds. */
export const simulatorSocketPaths = (listing, pid) => [...new Set(listing.split('\n').filter(line => pid === undefined || line.trim().split(/\s+/)[1] === pid)
  .flatMap(line => [...line.matchAll(/(\/private\/(?:var\/)?tmp\/com\.apple\.launchd\.[^\s]+\/com\.apple\.webinspectord_sim\.socket)/g)].map(match => match[1])))];

/** The launchd_sim process of one Simulator: every booted Simulator has its own, and its command line names the device folder. */
export const simulatorLaunchdPid = (processes, udid) => processes.split('\n').map(line => /^\s*(\d+)\s+(.*)$/.exec(line))
  .find(found => found && /\blaunchd_sim\b/.test(found[2]) && found[2].includes(`/Devices/${udid}/`))?.[1];

/** Opens the inspector socket of the Simulator `udid` (`lsof -aUc launchd_sim` names the sockets of all of them); without `udid`, the first one. Another Simulator's socket is never used. */
export async function openSimulatorSocket(run, { udid, lsof = '/usr/sbin/lsof', ps = '/bin/ps' } = {}) {
  const listing = await run(lsof, ['-aUc', 'launchd_sim']).catch(() => '');
  const pid = udid ? simulatorLaunchdPid(await run(ps, ['-axww', '-o', 'pid=,command=']).catch(() => ''), udid) : undefined;
  const [path] = udid && !pid ? [] : simulatorSocketPaths(listing, pid);
  if (!path) throw new Error('INSPECTOR_UNAVAILABLE');
  return new Promise((resolve, reject) => { const socket = net.createConnection(path); socket.once('connect', () => resolve(socket)); socket.once('error', reject); });
}

/** Web Inspector messages are a 4-byte length and a binary plist: `{ __selector, __argument }`. */
export function wirChannel(socket) {
  let chunks = [], size = 0, handler = () => {};
  socket.resume();
  // A message can arrive in hundreds of chunks: they are joined once, when the whole message is there, never chunk by chunk.
  socket.on('data', chunk => {
    chunks.push(chunk); size += chunk.length;
    while (size >= 4) {
      if (chunks[0].length < 4) chunks = [Buffer.concat(chunks)];
      const length = chunks[0].readUInt32BE(0);
      if (size < 4 + length) return;
      const all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks), body = all.subarray(4, 4 + length), rest = all.subarray(4 + length);
      chunks = rest.length ? [rest] : []; size = rest.length;
      try { const message = decodeBinary(body); handler(message.__selector, message.__argument ?? {}); } catch { /* a message this client does not read */ }
    }
  });
  return {
    send(selector, argument) { const body = encodeBinary({ __selector: selector, __argument: argument }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); socket.write(Buffer.concat([head, body])); },
    set onMessage(callback) { handler = callback; },
    closed: new Promise(resolve => { socket.once('close', resolve); socket.once('error', resolve); }),
    close() { socket.destroy(); },
  };
}
