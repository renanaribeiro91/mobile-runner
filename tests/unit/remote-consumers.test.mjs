import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readConsumerExposes, readProducerExposes, readProducerExposesFromSource,
  compare } from '../../src/infrastructure/remote-contract.mjs';

test('descobre chamadas literais e avisa valores dinâmicos sem normalizar nomes', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-consumers-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'src'));
  await writeFile(path.join(root, 'src/a.ts'), "loadRemoteModule({ exposedModule: 'RemoteModules' });\nloadRemoteModule({ exposedModule: selected });\nloadExampleModule('HomeModule');\n");
  await writeFile(path.join(root, 'src/a.spec.ts'), "loadRemoteModule({ exposedModule: 'Ignored' });");
  const { consumers, warnings } = await readConsumerExposes(root);
  assert.deepEqual(consumers, [{ exposedModule: 'RemoteModules', file: 'src/a.ts', line: 1 }]);
  assert.deepEqual(warnings, [{ code: 'REMOTE_CONSUMER_DYNAMIC', file: 'src/a.ts', line: 2 }]);
  assert.equal(compare(consumers, ['./RemoteModules']).length, 1);
  assert.equal(compare(consumers, ['RemoteModules']).length, 0);
});

test('produtor usa precedência Angular e segue cadeia local limitada', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-producer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'angular.json'), JSON.stringify({ projects: { app: { architect: {
    serve: { configurations: { production: { extraWebpackConfig: 'serve.js' } }, options: { extraWebpackConfig: 'wrong.js' } },
    build: { configurations: { production: { extraWebpackConfig: 'wrong.js' } } },
  } } } }));
  await writeFile(path.join(root, 'serve.js'), "module.exports = require('./actual');");
  await writeFile(path.join(root, 'actual.js'), "withModuleFederationPlugin({name:'example', exposes:{'RemoteModules':'./module.ts'}});");
  assert.deepEqual(await readProducerExposes(root, 'app', 'production'), { name: 'example', exposes: { RemoteModules: './module.ts' } });
  await writeFile(path.join(root, 'actual.js'), "module.exports = require('./another');");
  await writeFile(path.join(root, 'another.js'), "withModuleFederationPlugin({name:'example', exposes:{'RemoteModules':'./module.ts'}});");
  assert.equal((await readProducerExposes(root, 'app', 'production')).name, 'example');
  await writeFile(path.join(root, 'another.js'), "module.exports = require('./serve.js');");
  await assert.rejects(readProducerExposes(root, 'app', 'production'), { code: 'CONTRACT_DRIFT' });
});

test('reexport relativo pode subir dentro do workspace, mas não sair dele', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'runner-reexport-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'workspace');
  await mkdir(path.join(root, 'config'), { recursive: true });
  await writeFile(path.join(root, 'angular.json'), JSON.stringify({ projects: { app: { architect: {
    build: { options: { extraWebpackConfig: 'config/serve.js' } },
  } } } }));
  const config = path.join(root, 'config/serve.js');
  const plugin = "withModuleFederationPlugin({name:'example', exposes:{'RemoteModules':'./module.ts'}});";
  await writeFile(path.join(root, 'actual.js'), plugin);
  await writeFile(config, "module.exports = require('../actual');");
  assert.equal((await readProducerExposes(root, 'app', 'production')).name, 'example');
  await writeFile(path.join(base, 'outside.js'), plugin);
  await writeFile(config, "module.exports = require('../../outside');");
  await assert.rejects(readProducerExposes(root, 'app', 'production'), { code: 'CONTRACT_DRIFT' });
});

test('contrato do produtor pode ser lido de uma revisão sem checkout', async () => {
  const files = {
    'angular.json': JSON.stringify({ projects: { app: { architect: { serve: { options: { extraWebpackConfig: 'config/serve.js' } } } } } }),
    'config/serve.js': "module.exports = require('../actual');",
    'actual.js': "withModuleFederationPlugin({name:'example', exposes:{'RemoteModules':'./module.ts'}});",
  };
  const read = async name => { assert(Object.hasOwn(files, name)); return files[name]; };
  assert.deepEqual(await readProducerExposesFromSource(read, 'app', 'development'), { name: 'example', exposes: { RemoteModules: './module.ts' } });
  files['config/serve.js'] = "module.exports = require('../../outside');";
  await assert.rejects(readProducerExposesFromSource(read, 'app', 'development'), { code: 'CONTRACT_DRIFT' });
});
