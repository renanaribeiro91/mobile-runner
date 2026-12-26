import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { createAppProtocolHandler } from '../../../../electron/protocol/local-app-protocol.mjs';

test('protocolo serve somente assets locais com MIME e CSP restritos', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'index.html'), '<main>Runner</main>');
  const handle = createAppProtocolHandler(root);
  const result = await handle(new Request('runner://app/'));
  assert.equal(result.status, 200);
  assert.equal(await result.text(), '<main>Runner</main>');
  assert.match(result.headers.get('content-type'), /^text\/html/);
  assert.match(result.headers.get('content-security-policy'), /script-src 'self';/);
  assert.equal(await (await handle(new Request('runner://app/index.html', { method: 'HEAD' }))).text(), '');
});

test('protocolo bloqueia host externo, traversal codificado, symlink e arquivo fora da UI', async t => {
  const base = await fixture(t), root = path.join(base, 'dist');
  await mkdir(root);
  await writeFile(path.join(base, 'secret.js'), 'PRIVATE_CANARY');
  await writeFile(path.join(root, 'secret.json'), 'PRIVATE_CANARY');
  await symlink(path.join(base, 'secret.js'), path.join(root, 'linked.js'));
  const handle = createAppProtocolHandler(root);
  for (const url of ['runner://outside/index.html', 'runner://app/%2e%2e%2fsecret.js',
    'runner://app/linked.js', 'runner://app/secret.json', 'runner://app/missing.js']) {
    const result = await handle(new Request(url));
    assert.equal(result.status, 404, url);
    assert.equal(await result.text(), '');
  }
  assert.equal((await handle(new Request('runner://app/index.html', { method: 'POST' }))).status, 405);
});
