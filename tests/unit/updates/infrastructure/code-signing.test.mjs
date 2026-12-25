import test from 'node:test';
import assert from 'node:assert/strict';
import { findIdentity, signApp, signArguments } from '../../../../src/contexts/updates/infrastructure/code-signing.mjs';

const HASH = '9033275825AF4CB1116667261C16399CAC91DB95';
const listing = `Policy: Code Signing\n  Matching identities\n  1) ${'A'.repeat(40)} "Apple Development: Fulano (ABC)"\n  2) ${HASH} "Mobile Runner (local)" (CSSMERR_TP_NOT_TRUSTED)\n     2 identities found\n`;

test('finds our identity among the keychain ones, trusted or not', () => {
  assert.equal(findIdentity(listing), HASH);
  assert.equal(findIdentity('Policy: Code Signing\n     0 identities found\n'), undefined);
});

test('signs the whole bundle with the hardened runtime and keeps each code entitlements', () => {
  const args = signArguments('/x/App.app', HASH);
  assert.deepEqual(args.slice(0, 4), ['--force', '--deep', '--sign', HASH]);
  assert.ok(args.includes('--preserve-metadata=entitlements') && args.includes('--timestamp=none') && args.at(-1) === '/x/App.app');
  assert.ok(args.join(' ').includes('--options runtime'));
});

test('uses the existing identity without creating another one', async () => {
  const calls = [];
  const result = await signApp('/x/App.app', { run: async (file, args) => { calls.push([file, args]); return file.endsWith('security') ? listing : ''; } });
  assert.deepEqual(result, { identity: 'local' });
  assert.deepEqual(calls.map(([file]) => file.split('/').pop()), ['security', 'codesign']);
  assert.equal(calls[1][1][3], HASH);
});

test('creates the identity once, then signs with it', async () => {
  const calls = [];
  let created = false;
  const result = await signApp('/x/App.app', { run: async (file, args) => {
    const name = file.split('/').pop();
    calls.push(name === 'security' ? `security ${args[0]}` : name);
    if (name === 'security' && args[0] === 'import') created = true;
    return name === 'security' && args[0] === 'find-identity' ? (created ? listing : '') : '';
  } });
  assert.deepEqual(result, { identity: 'local' });
  assert.deepEqual(calls, ['security find-identity', 'openssl', 'security import', 'security import', 'security find-identity', 'codesign']);
});

test('falls back to the ad-hoc signature, signing again so the bundle stays consistent', async () => {
  const calls = [];
  const noKeychain = await signApp('/x/App.app', { run: async (file, args) => { calls.push(args[0]); throw new Error('sem chaveiro'); } });
  assert.equal(noKeychain.identity, 'adhoc');
  assert.match(noKeychain.reason, /identidade de assinatura/);

  const codesigns = [];
  const refused = await signApp('/x/App.app', { run: async (file, args) => {
    if (file.endsWith('security')) return listing;
    codesigns.push(args[3]);
    if (args[3] === HASH) throw Object.assign(new Error('x'), { stderr: 'errSecInternalComponent' });
    return '';
  } });
  assert.equal(refused.identity, 'adhoc');
  assert.match(refused.reason, /errSecInternalComponent/);
  assert.deepEqual(codesigns, [HASH, '-']);
});
