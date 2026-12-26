// @ts-check
import { exec as run } from '../../../../shared/process/execution/child/child.mjs';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { javaKeystore } from './java-keystore.mjs';
import { caFile } from '../environment/certificates/corporate-ca.mjs';
import { PASSWORD } from './java-truststore.constants.mjs';
import { BLOCK } from '../environment/certificates/corporate-ca.constants.mjs';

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
    const keytool = path.join(javaHome, 'bin', keytoolName(platform)), name = path.join(dir, `java-${randomUUID()}`), pending = `${name}.tmp`, company = `${name}.jks`;
    const into = ['-destkeystore', pending, '-deststoretype', 'PKCS12', '-deststorepass', PASSWORD];
    try {
      await exec(keytool, ['-importkeystore', '-noprompt', '-srckeystore', cacerts, '-srcstorepass', PASSWORD, ...into]);
      const authorities = new Map(local.map(block => { const { fingerprint256, raw } = new X509Certificate(block); return [`mobile-runner-${fingerprint256.replaceAll(':', '').slice(0, 16).toLowerCase()}`, raw]; }));
      await writeFile(company, javaKeystore(authorities, PASSWORD), { mode: 0o600 });
      await exec(keytool, ['-importkeystore', '-noprompt', '-srckeystore', company, '-srcstoretype', 'JKS', '-srcstorepass', PASSWORD, ...into]);
      await rename(pending, store);
    } finally { await Promise.all([pending, company].map(file => rm(file, { force: true }))); }
    return options;
  } catch { return ''; }
}
