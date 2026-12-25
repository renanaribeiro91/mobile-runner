import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { runtimeOptions } from '../../../../electron/app/runtime-options.mjs';

test('app empacotado ignora override de core e servidor de desenvolvimento', () => {
  const root = path.resolve('shipped/app.asar');
  const options = runtimeOptions({ packaged: true, root,
    env: { MR_CORE_ENTRY: '/external/core.mjs', VITE_DEV_SERVER_URL: 'http://127.0.0.1:9999' } });
  assert.deepEqual(options, { coreEntry: path.join(root, 'src/entrypoints/core/lifecycle/server.mjs'), devServerUrl: undefined });
});

test('build local mantém hooks explícitos para Vite e testes IPC', () => {
  const root = path.resolve('checkout');
  assert.deepEqual(runtimeOptions({ packaged: false, root, env: {} }),
    { coreEntry: path.join(root, 'src/entrypoints/core/lifecycle/server.mjs'), devServerUrl: undefined });
  assert.deepEqual(runtimeOptions({ packaged: false, root,
    env: { MR_CORE_ENTRY: '/fixture/core.mjs', VITE_DEV_SERVER_URL: 'http://127.0.0.1:9999' } }),
  { coreEntry: '/fixture/core.mjs', devServerUrl: 'http://127.0.0.1:9999' });
});
