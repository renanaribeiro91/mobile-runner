import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { fixture } from '../helpers.mjs';
import { authorityPem, trustBundle } from '../../src/infrastructure/tls/corporate-ca.mjs';

async function certificates(t) {
  const dir = await fixture(t);
  const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  await writeFile(path.join(dir, 'ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n');
  await writeFile(path.join(dir, 'leaf.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ext]\nbasicConstraints=critical,CA:FALSE\n');
  for (const name of ['ca', 'leaf']) openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.pem`, '-days', '2', '-subj', `/CN=${name}`, '-config', `${name}.cnf`, '-extensions', 'ext');
  return { dir, ca: await readFile(path.join(dir, 'ca.pem'), 'utf8'), leaf: await readFile(path.join(dir, 'leaf.pem'), 'utf8') };
}
const count = async file => (await readFile(file, 'utf8')).match(/BEGIN CERTIFICATE/g).length;
const der = pem => pem.replace(/-----[^-]+-----|\s/g, '');

test('autoridades: só certificados de autoridade, sem repetir, ignorando lixo', async t => {
  const { ca, leaf } = await certificates(t);
  assert.equal(authorityPem(`${ca}\n${leaf}\n${ca}\nlixo`).trim(), ca.trim());
  assert.equal(authorityPem(leaf), '');
});

test('macOS: públicas + Keychain num arquivo 0600, sem reler o Keychain sem mudança', async t => {
  const { dir, ca } = await certificates(t);
  const keychain = path.join(dir, 'System.keychain');
  await writeFile(keychain, 'x');
  let reads = 0;
  const options = { platform: 'darwin', root: dir, keychains: [keychain, path.join(dir, 'ausente')], resolve: async name => `/usr/bin/${name}`,
    exec: async (file, args) => { reads += 1; assert.equal(file, '/usr/bin/security'); assert.deepEqual(args, ['find-certificate', '-a', '-p', keychain]); return { stdout: ca }; } };
  const file = await trustBundle(options);
  assert.equal(await count(file), rootCertificates.length + 1);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal(await trustBundle(options), file);
  assert.equal(reads, 1);
});

test('Windows: lê o repositório de certificados pelo PowerShell, sem shell, e renova uma vez por dia', async t => {
  const { dir, ca } = await certificates(t);
  const calls = [];
  const options = { platform: 'win32', root: dir, now: 0, resolve: async (name, { platform }) => { assert.equal(platform, 'win32'); return `C:\\Windows\\${name}.exe`; },
    exec: async (file, args) => { calls.push([file, args]); return { stdout: `${der(ca)}\r\nnão é certificado\r\n` }; } };
  const file = await trustBundle(options);
  assert.equal(await count(file), rootCertificates.length + 1);
  assert.equal(calls[0][0], 'C:\\Windows\\powershell.exe');
  assert.deepEqual(calls[0][1].slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  await trustBundle(options);
  await trustBundle({ ...options, now: 24 * 60 * 60 * 1000 });
  assert.equal(calls.length, 2);
});

test('Linux, arquivo escolhido e computador sem autoridade própria', async t => {
  const { dir, ca } = await certificates(t);
  const bundle = path.join(dir, 'bundle.crt');
  await writeFile(bundle, ca);
  assert.equal(await count(await trustBundle({ platform: 'linux', bundles: [bundle], root: path.join(dir, 'linux') })), rootCertificates.length + 1);
  assert.equal(await count(await trustBundle({ platform: 'win32', resolve: async () => { throw new Error('sem PowerShell'); }, chosen: path.join(dir, 'ca.pem'), root: path.join(dir, 'escolhido') })), rootCertificates.length + 1);
  assert.equal(await trustBundle({ platform: 'linux', bundles: [path.join(dir, 'ausente')], root: path.join(dir, 'nada') }), null);
});

test('duas sessões que começam juntas montam o arquivo de confiança sem pisar no arquivo temporário uma da outra', async t => {
  const { dir, ca } = await certificates(t);
  const keychain = path.join(dir, 'System.keychain');
  await writeFile(keychain, 'x');
  const options = { platform: 'darwin', root: dir, keychains: [keychain], resolve: async name => `/usr/bin/${name}`, exec: async () => { await new Promise(resolve => setImmediate(resolve)); return { stdout: ca }; } };
  const files = await Promise.all(Array.from({ length: 6 }, () => trustBundle(options)));
  assert.equal(new Set(files).size, 1);
  assert.equal(await count(files[0]), rootCertificates.length + 1);
});
