// @ts-check
import tls from 'node:tls';

/** @type {string[] | undefined} */
let roots;
// Corporate TLS inspection roots live in the OS store, not in Node's bundle.
export const trustedRoots = () => roots ??= [...tls.rootCertificates, ...(typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : [])];
