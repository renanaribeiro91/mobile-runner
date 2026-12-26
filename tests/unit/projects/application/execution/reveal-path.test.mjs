import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink, writeFile, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { revealablePath } from '../../../../../src/contexts/projects/application/execution/reveal-path.mjs';

test('files.reveal abre o que o Runner gerou na pasta de dados e recusa o resto', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'exports'));
  const file = path.join(root, 'exports', 'mobile-runner-configuracao.json');
  await writeFile(file, '{}');
  assert.equal(await revealablePath(file, { root }), file);
  assert.equal(await revealablePath(path.join(root, 'exports'), { root }), path.join(root, 'exports'));
  const outside = await realpath(await mkdtemp(path.join(tmpdir(), 'reveal-')));
  await writeFile(path.join(outside, 'x.txt'), 'x');
  for (const target of [outside, path.join(outside, 'x.txt'), 'exports/x.json', path.join(root, 'missing.json'), '', '/', 42, undefined])
    await assert.rejects(revealablePath(target, { root }), { code: 'REVEAL_NOT_ALLOWED' }, String(target));
  await symlink(outside, path.join(root, 'escape'));
  await assert.rejects(revealablePath(path.join(root, 'escape', 'x.txt'), { root }), { code: 'REVEAL_NOT_ALLOWED' });
});
