// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { promisify } from 'node:util';
import { dataDir } from '../../../shared/files/paths.mjs';
import { caFile } from './corporate-ca.mjs';

const run = promisify(execFile);
// The JDK's own default password for cacerts: a public constant, not a secret.
const PASSWORD = 'changeit';
const BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
const publicFingerprints = new Set(rootCertificates.map(pem => new X509Certificate(pem).fingerprint256));
const keytoolName = (/** @type {string} */ platform) => platform === 'win32' ? 'keytool.exe' : 'keytool';

/**
 * The JVM options that make the Android command-line tools trust the company's certificate authority: a PKCS12 truststore made of the JDK's
 * own cacerts plus every authority of the Runner's trust bundle the public list does not have (one alias each), cached by the bundle's hash.
 * Empty when there is no bundle (no CA in Ajustes and none in the system) or the store cannot be made.
 * @param {{ javaHome: string, platform?: string, root?: string, bundle?: string | null, exec?: (file: string, args: string[]) => Promise<unknown> }} options
 */
export async function javaTrustOptions({ javaHome, platform = process.platform, root = dataDir, bundle, exec = (file, args) => run(file, args, { timeout: 60000, windowsHide: true }) }) {
  try {
    const file = bundle === undefined ? await caFile(root) : bundle;
    if (!file) return '';
    const pem = await readFile(file, 'utf8');
    const local = (pem.match(BLOCK) ?? []).filter(block => { try { return !publicFingerprints.has(new X509Certificate(block).fingerprint256); } catch { return false; } });
    if (!local.length) return '';
    const security = path.join(javaHome, 'lib/security/cacerts');
    const cacerts = await stat(security).then(() => security, () => path.join(javaHome, 'jre/lib/security/cacerts'));
    const hash = createHash('sha256').update(JSON.stringify([local, cacerts, (await stat(cacerts)).mtimeMs])).digest('hex').slice(0, 24);
    const dir = path.join(root, 'certs'), store = path.join(dir, `java-${hash}.p12`);
    const options = `-Djavax.net.ssl.trustStore="${store}" -Djavax.net.ssl.trustStoreType=PKCS12 -Djavax.net.ssl.trustStorePassword=${PASSWORD}`;
    if (await stat(store).then(() => true, () => false)) return options;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const keytool = path.join(javaHome, 'bin', keytoolName(platform)), pending = path.join(dir, `java-${randomUUID()}.tmp`);
    try {
      await exec(keytool, ['-importkeystore', '-noprompt', '-srckeystore', cacerts, '-srcstorepass', PASSWORD, '-destkeystore', pending, '-deststoretype', 'PKCS12', '-deststorepass', PASSWORD]);
      for (const block of local) {
        const certificate = path.join(dir, `java-${randomUUID()}.pem`);
        await writeFile(certificate, `${block}\n`, { mode: 0o600 });
        try { await exec(keytool, ['-importcert', '-noprompt', '-alias', `mobile-runner-${new X509Certificate(block).fingerprint256.replaceAll(':', '').slice(0, 16).toLowerCase()}`, '-file', certificate, '-keystore', pending, '-storetype', 'PKCS12', '-storepass', PASSWORD]); }
        finally { await rm(certificate, { force: true }); }
      }
      await rename(pending, store);
    } finally { await rm(pending, { force: true }); }
    return options;
  } catch { return ''; }
}
