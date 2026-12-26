// @ts-check
import { createHash } from 'node:crypto';
import { MAGIC, VERSION, TRUSTED_CERTIFICATE, DIGEST_SALT } from './java-keystore.constants.mjs';

const int = (/** @type {number} */ value) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
const text = (/** @type {string} */ value) => { const bytes = Buffer.from(value, 'ascii'), size = Buffer.alloc(2); size.writeUInt16BE(bytes.length); return Buffer.concat([size, bytes]); };

/**
 * A Java keystore (JKS, read by every JDK) with these authorities, so keytool takes all of them in one run instead of starting Java once per certificate.
 * @param {Map<string, Buffer>} certificates alias -> DER certificate; aliases are plain lower-case ASCII @param {string} password
 */
export function javaKeystore(certificates, password) {
  const entries = [...certificates].flatMap(([alias, der]) => [int(TRUSTED_CERTIFICATE), text(alias), Buffer.alloc(8), text('X.509'), int(der.length), der]);
  const body = Buffer.concat([int(MAGIC), int(VERSION), int(certificates.size), ...entries]);
  const secret = Buffer.from(password, 'utf16le').swap16();
  return Buffer.concat([body, createHash('sha1').update(secret).update(DIGEST_SALT).update(body).digest()]);
}
