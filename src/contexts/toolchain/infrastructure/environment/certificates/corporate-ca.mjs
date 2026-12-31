// @ts-check
import { exec as run } from '../../../../../shared/process/execution/child/child.mjs';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import os from 'node:os';
import path from 'node:path';
import { connect, rootCertificates } from 'node:tls';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { BLOCK, LINUX_BUNDLES, WINDOWS_STORES, DAY_MS } from './corporate-ca.constants.mjs';

const MAC_KEYCHAINS = ['/Library/Keychains/System.keychain', path.join(os.homedir(), 'Library/Keychains/login.keychain-db')];
const defaultExec = (file, args) => run(file, args, { timeout: 30000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });

/** @param {string} text */
export function authorityPem(text) {
  const seen = new Set();
  const kept = (text.match(BLOCK) ?? []).filter(block => {
    try {
      const certificate = new X509Certificate(block);
      if (!certificate.ca || seen.has(certificate.fingerprint256)) return false;
      seen.add(certificate.fingerprint256);
      return true;
    } catch { return false; }
  });
  return kept.length ? `${kept.join('\n')}\n` : '';
}

const pemFromBase64 = text => text.split(/\r?\n/).map(line => line.trim()).filter(line => /^[A-Za-z0-9+/]+=*$/.test(line))
  .map(der => `-----BEGIN CERTIFICATE-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`).join('\n');

/** What the operating system trusts beyond the public authorities, and a key that changes when that changes. */
async function systemAuthorities({ platform, exec, resolve, keychains, bundles, now }) {
  if (platform === 'win32') {
    const shell = await resolve('powershell', { platform }).catch(() => null);
    const read = async () => shell ? pemFromBase64((await exec(shell, ['-NoProfile', '-NonInteractive', '-Command',
      `Get-ChildItem ${WINDOWS_STORES} | ForEach-Object { [Convert]::ToBase64String($_.RawData) }`]).catch(() => ({ stdout: '' }))).stdout) : '';
    return { key: [Math.floor(now / DAY_MS)], read };
  }
  const files = (await Promise.all((platform === 'darwin' ? keychains : platform === 'linux' ? bundles : [])
    .map(async file => ({ file, info: await stat(file).catch(() => null) })))).filter(item => item.info);
  const security = platform === 'darwin' ? await resolve('security').catch(() => null) : null;
  const read = async () => (await Promise.all(files.map(({ file }) => platform === 'darwin'
    ? (security ? exec(security, ['find-certificate', '-a', '-p', file]).then(result => result.stdout, () => '') : '')
    : readFile(file, 'utf8').catch(() => '')))).join('\n');
  return { key: files.map(({ file, info }) => [file, info?.size, info?.mtimeMs]), read };
}

/**
 * One PEM file with every authority this computer trusts: the public ones and the ones installed in the system
 * (macOS keychains, Windows certificate store, Linux bundle). Tools that replace their list (npm cafile, Ruby) stay
 * complete; nothing turns TLS verification off. What the computer trusts is the computer's: the Runner only reads it.
 * @param {{ platform?: string, exec?: (file: string, args: string[]) => Promise<{ stdout: string }>, resolve?: typeof resolveBinary, keychains?: string[], bundles?: string[], root?: string, now?: number }} [options]
 * @returns {Promise<string | null>}
 */
export async function trustBundle({ platform = process.platform, exec = defaultExec, resolve = resolveBinary, keychains = MAC_KEYCHAINS, bundles = LINUX_BUNDLES, root = dataDir, now = Date.now() } = {}) {
  const system = await systemAuthorities({ platform, exec, resolve, keychains, bundles, now });
  const key = createHash('sha256').update(JSON.stringify([process.versions.node, system.key])).digest('hex');
  const dir = path.join(root, 'certs'), file = path.join(dir, 'trust.pem'), marker = path.join(dir, 'trust.key');
  if (await readFile(marker, 'utf8').catch(() => null) === key) return await stat(file).then(() => file, () => null);
  const local = authorityPem(await system.read());
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (local) {
    // Two sessions starting together both build this file: each writes its own copy and renames it over, never the other's.
    const pending = `${file}.${randomUUID()}.tmp`;
    await writeFile(pending, authorityPem(`${rootCertificates.join('\n')}\n${local}`), { mode: 0o600 });
    await rename(pending, file);
  } else await rm(file, { force: true });
  await writeFile(marker, key, { mode: 0o600 });
  return local ? file : null;
}

/** The certificate file every download and npm call uses, kept in the Runner's data folder. */
export async function caFile(root = dataDir) {
  return await trustBundle({ root }) ?? undefined;
}

const publicFingerprints = new Set(rootCertificates.map(pem => new X509Certificate(pem).fingerprint256));

/** The authorities this computer trusts that are not public, such as the one of a company's VPN; none when there is no bundle. @param {string | null} [bundle] @returns {Promise<string[]>} */
export async function companyAuthorities(bundle) {
  const file = bundle === undefined ? await caFile() : bundle, pem = file ? await readFile(file, 'utf8') : '';
  return (pem.match(BLOCK) ?? []).filter(block => { try { return !publicFingerprints.has(new X509Certificate(block).fingerprint256); } catch { return false; } });
}

/** The chain a server presents, read without trusting it; empty when the server is not reachable directly (a proxy in between). */
function presentedChain(host, timeoutMs = 4000) {
  return new Promise(resolve => {
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      const chain = [];
      for (let link = socket.getPeerCertificate(true); link?.raw && !chain.some(item => item.raw.equals(link.raw)); link = link.issuerCertificate) chain.push(link);
      socket.destroy();
      resolve(chain.map(link => new X509Certificate(link.raw)));
    });
    socket.once('timeout', () => { socket.destroy(); resolve([]); });
    socket.once('error', () => resolve([]));
  });
}

const commonName = name => /(?:^|\n)CN=([^\n]+)/.exec(name)?.[1] ?? name.replace(/\n/g, ', ');

/**
 * The authority this computer lacks for a server whose certificate it does not recognize: the first link of the chain that
 * neither the server sends nor the computer has valid, with the date the newest installed copy expired when only expired ones exist.
 * null when the server cannot be read directly or the chain turns out complete.
 * @param {string} host
 * @param {{ platform?: string, exec?: (file: string, args: string[]) => Promise<{ stdout: string }>, resolve?: typeof resolveBinary, keychains?: string[], bundles?: string[], presented?: (host: string) => Promise<X509Certificate[]>, now?: number }} [options]
 * @returns {Promise<{ name: string, expiredAt?: string } | null>}
 */
export async function missingAuthority(host, { platform = process.platform, exec = defaultExec, resolve = resolveBinary, keychains = MAC_KEYCHAINS, bundles = LINUX_BUNDLES, presented = presentedChain, now = Date.now() } = {}) {
  const sent = await presented(host).catch(() => []);
  if (!sent.length) return null;
  const system = await systemAuthorities({ platform, exec, resolve, keychains, bundles, now });
  // An authority the computer trusts ends the chain, root or not: tools accept a trusted intermediate as the anchor.
  const trusted = [...((await system.read()).match(BLOCK) ?? []), ...rootCertificates].flatMap(pem => { try { return [new X509Certificate(pem)]; } catch { return []; } });
  const valid = certificate => Date.parse(certificate.validFrom) <= now && now <= Date.parse(certificate.validTo);
  let current = sent[0];
  for (let depth = 0; depth < 8; depth++) {
    const copies = trusted.filter(certificate => certificate.subject === current.issuer);
    if (copies.some(valid)) return null;
    const sentNext = sent.find(certificate => certificate.subject === current.issuer && valid(certificate) && certificate !== current);
    if (!sentNext || current.issuer === current.subject) {
      const expired = copies.map(certificate => Date.parse(certificate.validTo)).filter(time => time < now).sort((a, b) => a - b).at(-1);
      return { name: commonName(current.issuer), ...(expired ? { expiredAt: new Date(expired).toISOString() } : {}) };
    }
    current = sentNext;
  }
  return null;
}
