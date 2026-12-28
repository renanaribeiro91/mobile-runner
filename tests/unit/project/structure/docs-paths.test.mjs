import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const tracked = pattern => execFileSync('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...pattern], { encoding: 'utf8' }).split('\n').filter(Boolean);

test('todo arquivo de código citado na espinha, nas regras e nas referências existe', async () => {
  const files = tracked(['src', 'electron', 'ui', 'scripts', 'tests', 'vendor']).map(file => `/${file}`), dead = [];
  for (const doc of tracked(['docs/arquitetura', 'docs/regras', 'docs/referencia']).filter(file => file.endsWith('.md')))
    for (const [, cited] of (await readFile(`${root}${doc}`, 'utf8')).matchAll(/`([\w.-]+(?:\/[\w.-]+)+\.(?:mjs|mts|cjs|tsx?))`/g))
      if (!files.some(file => file.endsWith(`/${cited}`))) dead.push(`${doc}: ${cited}`);
  assert.deepEqual(dead, []);
});
