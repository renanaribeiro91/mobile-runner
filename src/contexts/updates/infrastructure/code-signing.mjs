// @ts-check
// The app is rebuilt on this Mac at every install and update, so an ad-hoc signature (its identity is the hash of each build) makes macOS forget
// the permissions already granted (Screen Recording, Local Network). A certificate of our own, created once in the login keychain, keeps the
// designated requirement the same across builds. No Apple account, no notarization, no trust prompt: codesign signs with an untrusted self-signed key.
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from '../../../shared/process/execution/child.mjs';
import { removeTree } from '../../../shared/files/raw-fs.mjs';

export const IDENTITY_NAME = 'Mobile Runner (local)';
const SECURITY = '/usr/bin/security', OPENSSL = '/usr/bin/openssl', CODESIGN = '/usr/bin/codesign';
const LISTED = /^\s*\d+\)\s+([0-9A-F]{40})\s+"Mobile Runner \(local\)"/m;
const CERTIFICATE_CONFIG = `[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=${IDENTITY_NAME}
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
`;

/** @type {(file: string, args: string[]) => Promise<string>} */
const runPlain = (file, args) => new Promise((resolve, reject) =>
  execFile(file, args, { timeout: 120000, maxBuffer: 1 << 20 }, (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr })) : resolve(stdout)));

/** The codesign arguments that sign the whole bundle, hardened runtime and each nested code's entitlements kept as the build made them. @param {string} app @param {string} identity a certificate hash, or `-` for ad-hoc */
export const signArguments = (app, identity) =>
  ['--force', '--deep', '--sign', identity, '--options', 'runtime', '--preserve-metadata=entitlements', '--timestamp=none', app];

/** The hash of our identity in the keychain (certificate and private key together), or undefined. @param {string} listing the output of `security find-identity -p codesigning` */
export const findIdentity = listing => LISTED.exec(listing)?.[1];

const loginKeychain = () => path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');

/** Creates the self-signed code-signing identity in the login keychain (key and certificate, readable by codesign without a prompt). @param {typeof runPlain} run */
async function createIdentity(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mr-signing-'));
  try {
    const [config, key, certificate] = ['openssl.cnf', 'key.pem', 'certificate.pem'].map(name => path.join(directory, name));
    await writeFile(config, CERTIFICATE_CONFIG, { mode: 0o600 });
    await run(OPENSSL, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', certificate, '-days', '36500', '-config', config]);
    for (const file of [key, certificate]) await run(SECURITY, ['import', file, '-k', loginKeychain(), '-T', CODESIGN]);
  } finally { await removeTree(directory); }
}

/** The identity to sign with: ours, created on first use; undefined when this Mac cannot have one. @param {typeof runPlain} run */
export async function ensureIdentity(run = runPlain) {
  const listed = () => run(SECURITY, ['find-identity', '-p', 'codesigning', loginKeychain()]).then(findIdentity, () => undefined);
  return await listed() ?? (await createIdentity(run).then(() => true, () => false) ? await listed() : undefined);
}

/**
 * Signs the app with the local identity; without one (no keychain, CI) it falls back to the ad-hoc signature the build already carries.
 * @param {string} app
 * @param {{ run?: typeof runPlain }} [deps]
 * @returns {Promise<{ identity: 'local' | 'adhoc', reason?: string }>}
 */
export async function signApp(app, { run = runPlain } = {}) {
  const hash = await ensureIdentity(run);
  if (!hash) return { identity: 'adhoc', reason: 'não foi possível criar a identidade de assinatura no chaveiro deste Mac' };
  try { await run(CODESIGN, signArguments(app, hash)); return { identity: 'local' }; }
  catch (error) {
    await run(CODESIGN, signArguments(app, '-')).catch(() => {});
    return { identity: 'adhoc', reason: `a assinatura com a identidade local falhou (${String(error.stderr || error.message).trim().split('\n').pop()})` };
  }
}
