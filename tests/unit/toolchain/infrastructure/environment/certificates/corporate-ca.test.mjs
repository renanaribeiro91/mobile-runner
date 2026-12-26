import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { authorityPem, trustBundle } from '../../../../../../src/contexts/toolchain/infrastructure/environment/certificates/corporate-ca.mjs';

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

test('Linux e computador sem autoridade própria', async t => {
  const { dir, ca } = await certificates(t);
  const bundle = path.join(dir, 'bundle.crt');
  await writeFile(bundle, ca);
  assert.equal(await count(await trustBundle({ platform: 'linux', bundles: [bundle], root: path.join(dir, 'linux') })), rootCertificates.length + 1);
  assert.equal(await trustBundle({ platform: 'win32', resolve: async () => { throw new Error('sem PowerShell'); }, root: path.join(dir, 'sem-powershell') }), null);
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

test('certificado que falta: aponta a autoridade que nem o servidor envia nem o computador tem válida, e quando a cópia instalada venceu', async t => {
  const dir = await fixture(t);
  const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  await writeFile(path.join(dir, 'ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n');
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'root.key', '-out', 'root.pem', '-days', '30', '-subj', '/CN=Empresa Raiz', '-config', 'ca.cnf', '-extensions', 'ext');
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'mid.key', '-out', 'mid.csr', '-subj', '/CN=Empresa Certificadora');
  openssl('x509', '-req', '-in', 'mid.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-set_serial', '2', '-days', '30', '-extfile', 'ca.cnf', '-extensions', 'ext', '-out', 'mid.pem');
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=registry.example.test');
  openssl('x509', '-req', '-in', 'leaf.csr', '-CA', 'mid.pem', '-CAkey', 'mid.key', '-set_serial', '3', '-days', '30', '-out', 'leaf.pem');
  const pem = async name => readFile(path.join(dir, `${name}.pem`), 'utf8');
  const { X509Certificate } = await import('node:crypto');
  const { missingAuthority } = await import('../../../../../../src/contexts/toolchain/infrastructure/environment/certificates/corporate-ca.mjs');
  const leaf = new X509Certificate(await pem('leaf'));
  const installed = text => ({ platform: 'linux', bundles: [path.join(dir, 'bundle.crt')], presented: async () => [leaf], before: writeFile(path.join(dir, 'bundle.crt'), text) });
  const check = async (text, now = Date.now()) => { const options = installed(text); await options.before; return missingAuthority('registry.example.test', { ...options, now }); };
  assert.deepEqual(await check(''), { name: 'Empresa Certificadora' }, 'servidor sem a cadeia e computador sem a intermediária');
  assert.equal(await check(await pem('mid')), null, 'intermediária instalada basta, mesmo sem a raiz');
  assert.deepEqual(await check(await pem('root')), { name: 'Empresa Certificadora' }, 'servidor que não envia a intermediária, mas o computador tem a raiz: ainda falta a intermediária');
  const later = Date.now() + 40 * 24 * 60 * 60 * 1000;
  const expired = await check(await pem('mid'), later);
  assert.equal(expired.name, 'Empresa Certificadora');
  assert.ok(Date.parse(expired.expiredAt) < later, 'só a cópia vencida está instalada');
  assert.equal(await missingAuthority('registry.example.test', { platform: 'linux', bundles: [], presented: async () => [] }), null, 'servidor que não se lê direto não vira diagnóstico');
});
