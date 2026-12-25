// @ts-check
// The JDK's own default password for cacerts: a public constant, not a secret.
export const PASSWORD = 'changeit';
export const BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
