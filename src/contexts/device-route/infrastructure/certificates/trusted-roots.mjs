// @ts-check
import { X509Certificate } from 'node:crypto';
import tls from 'node:tls';

/** @type {string[] | undefined} */
let roots;
// Corporate TLS inspection roots live in the OS store, not in Node's bundle.
const ofSystem = () => typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : [];
export const trustedRoots = () => roots ??= [...tls.rootCertificates, ...ofSystem()];

/** The authorities only this computer trusts, such as the one of a company's VPN: one text, always in the same order, empty when there is none. */
export function computerRoots(system = ofSystem()) {
  const known = new Set(tls.rootCertificates.map(pem => new X509Certificate(pem).fingerprint256)), own = new Map();
  for (const pem of system) {
    try { const read = new X509Certificate(pem); if (read.ca && !known.has(read.fingerprint256)) own.set(read.fingerprint256, read.toString()); } catch { /* one this Node cannot read */ }
  }
  return [...own].sort(([left], [right]) => left < right ? -1 : 1).map(([, pem]) => pem.trim()).join('\n').concat(own.size ? '\n' : '');
}
