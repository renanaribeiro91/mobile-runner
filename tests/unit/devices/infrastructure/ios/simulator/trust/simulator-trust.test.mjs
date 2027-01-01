import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { shareTrust } from '../../../../../../../src/contexts/devices/infrastructure/ios/simulator/trust/simulator-trust.mjs';
import { TRUST_STORE } from '../../../../../../../src/contexts/devices/infrastructure/ios/simulator/trust/simulator-trust.constants.mjs';

const DEVICE = '11111111-2222-4333-8444-555555555555';

async function scene(t) {
  const dir = await fixture(t), openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  await writeFile(path.join(dir, 'ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ext]\nbasicConstraints=critical,CA:TRUE\n');
  for (const name of ['vpn', 'guardada']) openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.pem`, '-days', '2', '-subj', `/CN=${name}`, '-config', 'ca.cnf', '-extensions', 'ext');
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'meio.key', '-out', 'meio.csr', '-subj', '/CN=meio', '-config', 'ca.cnf');
  openssl('x509', '-req', '-in', 'meio.csr', '-CA', 'vpn.pem', '-CAkey', 'vpn.key', '-set_serial', '7', '-out', 'meio.pem', '-days', '2', '-extfile', 'ca.cnf', '-extensions', 'ext');
  const [vpn, stored, middle] = await Promise.all(['vpn', 'guardada', 'meio'].map(name => readFile(path.join(dir, `${name}.pem`), 'utf8')));
  const store = path.join(dir, DEVICE, TRUST_STORE), added = [];
  await mkdir(store, { recursive: true });
  const run = async (file, args) => {
    const pem = await readFile(args.at(-1) === '-L' ? args[2] : args.at(-1), 'utf8');
    if (file === '/usr/bin/security') { if (pem === stored) throw new Error('CSSMERR_TP_NOT_TRUSTED'); return ''; }
    assert.deepEqual([file, ...args.slice(0, 4)], ['xcrun', 'simctl', 'keychain', DEVICE, 'add-root-cert']);
    added.push(pem);
    await writeFile(path.join(store, 'TrustStore.sqlite3'), Buffer.from(new X509Certificate(pem).fingerprint256.replaceAll(':', ''), 'hex'));
    return '';
  };
  return { added, options: { run, devices: dir, authorities: async () => [vpn, stored, middle] }, store, vpn };
}

test('Simulador: recebe só a raiz que este Mac aceita, uma vez, e de novo depois de apagado', async t => {
  const { added, options, store, vpn } = await scene(t);
  assert.equal(await shareTrust('xcrun', DEVICE, options), 1);
  assert.deepEqual(added, [vpn], 'a intermediária e a que o Mac só guarda ficam de fora');
  assert.equal(await shareTrust('xcrun', DEVICE, options), 0);
  await writeFile(path.join(store, 'TrustStore.sqlite3'), '');
  assert.equal(await shareTrust('xcrun', DEVICE, options), 1);
});

test('Simulador: raiz vencida, computador sem certificado próprio e falha da ferramenta não param nada', async t => {
  const { added, options } = await scene(t);
  assert.equal(await shareTrust('xcrun', DEVICE, { ...options, now: Date.now() + 9 * 86400000 }), 0);
  assert.equal(await shareTrust('xcrun', DEVICE, { ...options, authorities: async () => [] }), 0);
  assert.equal(await shareTrust('xcrun', DEVICE, { ...options, run: async () => { throw new Error('sem resposta'); } }), 0);
  assert.deepEqual(added, []);
});
