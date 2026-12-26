import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, copyFile, chmod, realpath } from 'node:fs/promises';
import path from 'node:path';
import { selectNodeVersion } from '../../../../src/contexts/toolchain/domain/node-version.mjs';
import { resolveNode } from '../../../../src/contexts/toolchain/infrastructure/node/resolve/resolve-node.mjs';
import { fixture } from '../../../support/core/helpers.mjs';

test('resolve versão exata e maior patch parcial, rejeitando aliases', async t => {
  assert.equal(selectNodeVersion('20.19', [{ version: 'v20.19.1' }, { version: 'v20.19.6' }, { version: 'v20.20.0' }]), '20.19.6');
  assert.throws(() => selectNodeVersion('lts/*', []), { code: 'NODE_VERSION_UNRESOLVED' });
  const root = await fixture(t);
  const workspace = path.join(root, 'workspace'), version = process.versions.node, runtime = path.join(root, 'runtimes', `v${version}`);
  await mkdir(workspace); await writeFile(path.join(workspace, '.nvmrc'), version);
  const binDir = process.platform === 'win32' ? runtime : path.join(runtime, 'bin');
  const npmDir = process.platform === 'win32' ? path.join(runtime, 'node_modules/npm/bin') : path.join(runtime, 'lib/node_modules/npm/bin');
  await mkdir(binDir, { recursive: true }); await mkdir(npmDir, { recursive: true });
  await copyFile(process.execPath, path.join(binDir, process.platform === 'win32' ? 'node.exe' : 'node'));
  if (process.platform !== 'win32') await chmod(path.join(binDir, 'node'), 0o755);
  await writeFile(path.join(npmDir, 'npm-cli.js'), '');
  const found = await resolveNode(workspace, {}, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root } });
  assert.equal(found.version, version); assert.equal(found.nodePath, path.join(binDir, process.platform === 'win32' ? 'node.exe' : 'node'));
  const engineWorkspace = path.join(root, 'engine');
  await mkdir(engineWorkspace);
  const major = Number(version.split('.')[0]);
  await writeFile(path.join(engineWorkspace, 'package.json'), JSON.stringify({ engines: { node: `>=${major - 1}` } }));
  await writeFile(path.join(engineWorkspace, '.nvmrc'), 'lts/*');
  const engineNode = await resolveNode(engineWorkspace, { nodeVersionSource: { kind: 'engine' } }, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root } });
  assert.equal(engineNode.version, version);
  for (const range of [`^${major}`, `~${version}`]) {
    await writeFile(path.join(engineWorkspace, 'package.json'), JSON.stringify({ engines: { node: range } }));
    assert.equal((await resolveNode(engineWorkspace, { nodeVersionSource: { kind: 'engine' } }, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root } })).version, version);
  }
  await writeFile(path.join(engineWorkspace, 'package.json'), JSON.stringify({ engines: { node: `^${major - 1}` } }));
  // Nothing installed satisfies the range: the error names the newest published LTS that does, so the Runner installs it.
  const published = [{ version: 'v99.1.0', lts: false }, { version: `v${major - 1}.9.9`, lts: 'Old' }, { version: `v${major - 1}.8.0`, lts: 'Old' }, { version: `v${major - 1}.99.0`, lts: false }];
  await assert.rejects(resolveNode(engineWorkspace, { nodeVersionSource: { kind: 'engine' } }, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root }, indexProvider: async () => published }),
    { code: 'NODE_RUNTIME_MISSING', details: { version: `${major - 1}.9.9` } });
  await writeFile(path.join(workspace, '.nvmrc'), 'lts/*');
  await writeFile(path.join(workspace, '.node-version'), version);
  const foundNodeVersion = await resolveNode(workspace, { nodeVersionSource: { kind: 'node-version' } }, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root } });
  assert.equal(foundNodeVersion.version, version);
  await assert.rejects(resolveNode(workspace, {}, { runtimeDir: root, env: {} }), { code: 'NODE_VERSION_UNRESOLVED' });
  await writeFile(path.join(workspace, '.nvmrc'), '20.19');
  await assert.rejects(resolveNode(workspace, {}, { runtimeDir: root, env: { HOME: root }, indexProvider: async () => [{ version: 'v20.19.1' }, { version: 'v20.19.6' }] }), { code: 'NODE_RUNTIME_MISSING', details: { version: '20.19.6' } });
});

test('usa o Node do sistema (instalado pela TI, no PATH) sem exigir download', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), version = process.versions.node;
  const prefix = path.join(root, 'it-node'), workspace = path.join(root, 'workspace');
  await mkdir(path.join(prefix, 'bin'), { recursive: true }); await mkdir(path.join(prefix, 'lib/node_modules/npm/bin'), { recursive: true }); await mkdir(workspace);
  await copyFile(process.execPath, path.join(prefix, 'bin/node')); await chmod(path.join(prefix, 'bin/node'), 0o755);
  await writeFile(path.join(prefix, 'lib/node_modules/npm/bin/npm-cli.js'), '');
  await writeFile(path.join(workspace, '.nvmrc'), version);
  const found = await resolveNode(workspace, {}, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: path.join(prefix, 'bin'), HOME: root } });
  assert.equal(found.version, version);
  assert.equal(found.nodePath, path.join(await realpath(prefix), 'bin/node'));
});
