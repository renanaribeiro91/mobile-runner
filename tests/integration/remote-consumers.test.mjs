import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { readConsumerExposes, compare } from '../../src/infrastructure/remote-contract.mjs';

test('identifica consumidores e compara módulos disponíveis sem depender do projeto', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'src', 'nested'), { recursive: true });
  await writeFile(path.join(root, 'src', 'nested', 'routes.ts'),
    "loadRemoteModule({ exposedModule: './Page' });\nloadRemoteModule({ exposedModule: selected });\n");
  await writeFile(path.join(root, 'src', 'other.ts'), "loadRemoteModule({ exposedModule: './Services' });\n");
  const { consumers, warnings } = await readConsumerExposes(root);
  assert.deepEqual(consumers.map(c => [c.exposedModule, c.file, c.line]), [
    ['./Page', 'src/nested/routes.ts', 1], ['./Services', 'src/other.ts', 1],
  ]);
  assert.deepEqual(warnings, [{ code: 'REMOTE_CONSUMER_DYNAMIC', file: 'src/nested/routes.ts', line: 2 }]);
  assert.deepEqual(compare(consumers, ['./Page']).map(c => c.exposedModule), ['./Services']);
  assert.deepEqual(compare(consumers, ['./Page', './Services']), []);
});
