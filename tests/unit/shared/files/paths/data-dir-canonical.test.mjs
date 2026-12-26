import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, symlink, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canonicalPath } from '../../../../../src/shared/files/paths/paths.mjs';

test('pasta de dados sob link simbólico vira caminho canônico, mesmo antes de existir', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'mr-canon-'));
  try {
    const real = await realpath(base);
    await symlink(real, path.join(real, 'link'));
    assert.equal(canonicalPath(path.join(real, 'link', 'nao-existe', 'dados')), path.join(real, 'nao-existe', 'dados'));
    assert.equal(canonicalPath(path.join(base, 'dados')), path.join(real, 'dados'));
    assert.equal(canonicalPath(real), real);
  } finally { await rm(base, { recursive: true, force: true }); }
});
