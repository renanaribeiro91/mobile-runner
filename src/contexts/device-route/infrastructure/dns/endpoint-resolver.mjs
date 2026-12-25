// @ts-check
import os from 'node:os';
import { endpointFor } from '../../../../shared/domain/network/network-endpoint.mjs';
import { ENDPOINT_AUDIENCES } from '../../../../shared/domain/network/network-endpoint.constants.mjs';
import { VIRTUAL_INTERFACE } from './endpoint-resolver.constants.mjs';

/** First private, non-internal IPv4 of this machine (the address a physical device on the LAN can reach), with its interface. */
export function lanInterface(interfaces = os.networkInterfaces()) {
  const candidates = Object.entries(interfaces).filter(([name]) => !VIRTUAL_INTERFACE.test(name))
    .sort(([a], [b]) => Number(!a.startsWith('en')) - Number(!b.startsWith('en')));
  for (const [name, list] of candidates) {
    for (const item of list ?? []) if (item.family === 'IPv4' && !item.internal && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.address)) return { name, address: item.address, netmask: item.netmask };
  }
  return null;
}

export const lanAddress = (interfaces = os.networkInterfaces()) => lanInterface(interfaces)?.address ?? null;

/** Resolves the endpoint value for an audience, reading the LAN address only when that audience needs it. */
export function resolveEndpoint({ audience, port, path, interfaces }) {
  return endpointFor({ audience, port, path, lanAddress: ENDPOINT_AUDIENCES[audience] === 'lan' ? lanAddress(interfaces) : undefined });
}

