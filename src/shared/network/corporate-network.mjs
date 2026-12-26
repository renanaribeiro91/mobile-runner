// @ts-check
import { exec } from '../process/execution/child/child.mjs';
import { resolveBinary } from '../process/execution/binary/resolve-binary.mjs';

/** @type {Array<[RegExp, string]>} */
const clients = [
  [/\b(?:GlobalProtect|PanGPS)\b/i, 'GlobalProtect'],
  [/\b(?:Cisco AnyConnect|Cisco Secure Client|vpnagentd|vpnagent)\b/i, 'Cisco VPN'],
  [/\bFortiClient\b/i, 'FortiClient'],
  [/\bZscaler\b/i, 'Zscaler'],
  [/\bOpenVPN\b/i, 'OpenVPN'],
  [/\bWireGuard\b/i, 'WireGuard'],
];

export async function detectVpnClient({ platform = process.platform, exec: run = exec } = {}) {
  if (platform !== 'darwin') return { client: null, running: null, tunnelDefaultRoute: null };
  const probe = async (binary, args, extraDirs) => {
    try {
      const command = await resolveBinary(binary, { extraDirs });
      return (await run(command, args, { timeout: 3000, maxBuffer: 256 * 1024, shell: false })).stdout;
    } catch { return null; }
  };
  const [processes, route] = await Promise.all([
    probe('ps', ['-axo', 'comm'], ['/bin', '/usr/bin']),
    probe('route', ['-n', 'get', 'default'], ['/sbin', '/usr/sbin']),
  ]);
  const client = processes === null ? null : clients.find(([pattern]) => pattern.test(processes))?.[1] ?? null;
  return {
    client,
    running: processes === null ? null : client !== null,
    tunnelDefaultRoute: route === null ? null : /^\s*interface:\s*utun\d+\s*$/m.test(route),
  };
}
