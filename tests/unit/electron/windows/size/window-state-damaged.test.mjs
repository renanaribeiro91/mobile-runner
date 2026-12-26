import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { restoreWindowState } from '../../../../../electron/windows/size/window-state.mjs';

test('posição da janela gravada pela metade ou sem sentido abre no tamanho padrão, em vez de impedir o app de abrir', async t => {
  const file = path.join(await fixture(t), 'window-state.json');
  for (const text of ['null', '', '{', '[]', '3']) {
    await writeFile(file, text);
    assert.deepEqual(restoreWindowState(file, []), { width: 1280, height: 800, maximized: false, fullScreen: false }, text);
  }
});
