import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const root = new URL('../../../../', import.meta.url);
const tracked = () => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'ui/src', 'electron', 'docs', 'README.md', 'AGENTS.md'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(file => /\.(mjs|cjs|ts|tsx|md|json)$/.test(file));

test('o registro npm tem um nome só em todo o produto: "Download das dependências (npm)", nunca "servidor de pacotes"', async () => {
  const offenders = [];
  for (const file of tracked()) if (/servidor(es)? de pacotes/i.test(await readFile(new URL(file, root), 'utf8').catch(() => ''))) offenders.push(file);
  assert.deepEqual(offenders, []);
});
