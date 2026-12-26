import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { npmRuntime } from '../../../../../src/contexts/prerequisites/application/network/check-project-network.mjs';

test('sem npm no PATH (app aberto pelo Dock), a verificação de rede usa o Node mais novo que o Runner instalou; sem nenhum, não inventa aviso', async t => {
  const runtimeDir = await fixture(t);
  const missing = async () => { throw Object.assign(new Error(), { code: 'BINARY_NOT_FOUND' }); };
  assert.equal(await npmRuntime({ runtimeDir, platform: 'darwin', find: missing }), null);
  for (const version of ['v20.11.0', 'v22.9.0', 'v22.23.4']) {
    await mkdir(path.join(runtimeDir, version, 'bin'), { recursive: true });
    await mkdir(path.join(runtimeDir, version, 'lib/node_modules/npm/bin'), { recursive: true });
    await writeFile(path.join(runtimeDir, version, 'bin/node'), '');
    await writeFile(path.join(runtimeDir, version, 'lib/node_modules/npm/bin/npm-cli.js'), '');
  }
  assert.deepEqual(await npmRuntime({ runtimeDir, platform: 'darwin', find: missing }), {
    nodePath: path.join(runtimeDir, 'v22.23.4', 'bin/node'), npmCliPath: path.join(runtimeDir, 'v22.23.4', 'lib/node_modules/npm/bin/npm-cli.js') });
});
