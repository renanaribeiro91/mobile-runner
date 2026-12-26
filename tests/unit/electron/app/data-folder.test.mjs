import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, stat, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prepareDataFolder } from '../../../../electron/app/data-folder.mjs';

test('a pasta de dados e as de dentro dela são criadas; relativa ou atalho para outro lugar é recusada', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-data-')));
  const { electronData, sessionData } = prepareDataFolder(path.join(root, 'data'));
  assert.equal(electronData, path.join(root, 'data', 'electron'));
  assert.equal((await stat(sessionData)).isDirectory(), true);
  assert.throws(() => prepareDataFolder('data'), { message: 'DATA_DIR_INVALID' });
  await symlink(path.join(root, 'data'), path.join(root, 'link'), 'junction');
  assert.throws(() => prepareDataFolder(path.join(root, 'link')), { message: 'DATA_DIR_INVALID' });
});
