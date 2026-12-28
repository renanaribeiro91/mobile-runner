// @ts-check
import { readFile } from 'node:fs/promises';
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { run } from '../command/device-command.mjs';
import { sameNetwork } from './device-network.mjs';
import { MOST } from './neighbors.constants.mjs';

/** The addresses in a system's table of neighbours, that are devices of this network: not this computer, not the whole network. @param {string} table @param {{ address: string, netmask: string }} lan */
export function neighborsIn(table, lan) {
  const found = table.split('\n').filter(line => !/incomplete|00:00:00:00:00:00|ff[:-]ff[:-]ff[:-]ff[:-]ff[:-]ff/i.test(line)).map(line => /\b\d+\.\d+\.\d+\.\d+\b/.exec(line)?.[0]);
  return [...new Set(found)].filter(address => address && address !== lan.address && sameNetwork(address, lan)).slice(0, MOST).map(String);
}

/** The devices of the local network this computer already knows: the system keeps them, so the network is not scanned. */
export async function neighbors(lan = lanInterface(), platform = process.platform) {
  if (!lan) return [];
  const table = platform === 'linux' ? readFile('/proc/net/arp', 'utf8') : run('arp', [platform === 'win32' ? '-a' : '-an'], 2000);
  return neighborsIn(await table.catch(() => ''), lan);
}
