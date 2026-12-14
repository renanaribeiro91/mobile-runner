import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { readProducerExposes, readConsumerExposes, compare } from '../../src/infrastructure/remote-contract.mjs';

test('compara os módulos lidos de produtor e consumidor independentes', async t => {
  const root = await fixture(t);
  const producer = path.join(root, 'producer'), consumer = path.join(root, 'consumer');
  await mkdir(producer); await mkdir(path.join(consumer, 'src'), { recursive: true });
  await writeFile(path.join(producer, 'angular.json'), JSON.stringify({ projects: { sample: { architect: {
    serve: { options: { extraWebpackConfig: 'federation.js' } },
  } } } }));
  await writeFile(path.join(producer, 'federation.js'),
    "withModuleFederationPlugin({ name: 'example', exposes: { './Page': './page.ts', './Services': './services.ts' } });");
  await writeFile(path.join(consumer, 'src', 'routes.ts'),
    "loadRemoteModule({ exposedModule: './Page' });\nloadRemoteModule({ exposedModule: './Services' });\n");
  const provided = await readProducerExposes(producer, 'sample', 'development');
  const { consumers } = await readConsumerExposes(consumer);
  assert.deepEqual(Object.keys(provided.exposes).sort(), ['./Page', './Services']);
  assert.deepEqual(compare(consumers, Object.keys(provided.exposes)), []);
  assert.deepEqual(compare(consumers, ['./Page']).map(c => c.exposedModule), ['./Services']);
});
