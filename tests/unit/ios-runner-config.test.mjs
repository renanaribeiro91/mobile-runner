import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { reconcileIosRunnerConfig } from '../../src/infrastructure/native/ios-runner-config.mjs';

test('reconciles an arbitrary project and rejects unsafe identifiers', async t => {
  const sessionRoot = await fixture(t);
  const work = path.join(sessionRoot, 'workspaces/example.app');
  const native = path.join(work, 'ios/App/App');
  const output = path.join(sessionRoot, 'artifacts/ios/Build/Products/Debug-iphonesimulator/App.app');
  await mkdir(native, { recursive: true }); await mkdir(output, { recursive: true });
  const config = { appId: 'example.app', packageClassList: ['Plugin'], server: { url: 'http://127.0.0.1:4200', cleartext: true } };
  for (const file of [path.join(work, 'capacitor.config.json'), path.join(native, 'capacitor.config.json'), path.join(output, 'capacitor.config.json')]) {
    await writeFile(file, JSON.stringify(config));
  }
  assert.equal((await reconcileIosRunnerConfig({ sessionRoot, host: 'example.app' })).status, 'PASS');
  assert.equal(JSON.parse(await readFile(path.join(output, 'capacitor.config.json'), 'utf8')).server.url, config.server.url);
  await assert.rejects(reconcileIosRunnerConfig({ sessionRoot, host: '../escape' }), { code: 'UNSUPPORTED_PROFILE' });
});
