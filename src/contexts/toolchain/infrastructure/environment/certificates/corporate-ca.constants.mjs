// @ts-check
export const BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
export const LINUX_BUNDLES = ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt'];
export const WINDOWS_STORES = 'Cert:\\LocalMachine\\Root,Cert:\\LocalMachine\\CA,Cert:\\CurrentUser\\Root,Cert:\\CurrentUser\\CA';
export const DAY_MS = 24 * 60 * 60 * 1000;
