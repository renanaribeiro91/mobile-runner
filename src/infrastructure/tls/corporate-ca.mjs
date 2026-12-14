// @ts-check
import { execFile } from '../process/child.mjs';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { promisify } from 'node:util';
import { dataDir } from '../paths.mjs';
import { resolveBinary } from '../process/resolve-binary.mjs';
import { getSettings } from '../settings.mjs';

const BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
const MAC_KEYCHAINS = ['/Library/Keychains/System.keychain', path.join(os.homedir(), 'Library/Keychains/login.keychain-db')];
const LINUX_BUNDLES = ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt'];
const WINDOWS_STORES = 'Cert:\\LocalMachine\\Root,Cert:\\LocalMachine\\CA,Cert:\\CurrentUser\\Root,Cert:\\CurrentUser\\CA';
const DAY_MS = 24 * 60 * 60 * 1000;
const run = promisify(execFile);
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
 * One PEM file with every authority this computer trusts: the public ones, the ones installed in the system
 * (macOS keychains, Windows certificate store, Linux bundle) and the file the person chose. Tools that replace
 * their list (npm cafile, Ruby) stay complete; nothing turns TLS verification off.
 * @param {{ platform?: string, exec?: (file: string, args: string[]) => Promise<{ stdout: string }>, resolve?: typeof resolveBinary, keychains?: string[], bundles?: string[], chosen?: string | null, root?: string, now?: number }} [options]
 * @returns {Promise<string | null>}
 */
export async function trustBundle({ platform = process.platform, exec = defaultExec, resolve = resolveBinary, keychains = MAC_KEYCHAINS, bundles = LINUX_BUNDLES, chosen = null, root = dataDir, now = Date.now() } = {}) {
  const system = await systemAuthorities({ platform, exec, resolve, keychains, bundles, now });
  const picked = chosen ? await stat(chosen).catch(() => null) : null;
  const key = createHash('sha256').update(JSON.stringify([process.versions.node, system.key, chosen, picked?.size, picked?.mtimeMs])).digest('hex');
  const dir = path.join(root, 'certs'), file = path.join(dir, 'trust.pem'), marker = path.join(dir, 'trust.key');
  if (await readFile(marker, 'utf8').catch(() => null) === key) return await stat(file).then(() => file, () => null);
  const local = authorityPem(`${await system.read()}\n${picked && chosen ? await readFile(chosen, 'utf8').catch(() => '') : ''}`);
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
  return await trustBundle({ chosen: (await getSettings(root)).corporateCaFile, root }) ?? undefined;
}
